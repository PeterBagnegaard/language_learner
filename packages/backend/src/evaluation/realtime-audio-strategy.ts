import { z } from 'zod';
import {
  type AudioEvidence,
  type EvaluationAudioEvidenceProvider,
  type EvaluationTranscriptionProvider,
} from './transcript-first-strategy.js';
import {
  evaluationTranscriptSchema,
  type EvaluationStrategyResult,
  type EvaluationTranscript,
  type EvaluationTurn,
  type SessionEvaluationInput,
  type SessionEvaluationStrategy,
} from './evaluation.js';
import {
  evaluationPolicy,
  evaluationRunOptionsSchema,
  evaluationStageTraceSchema,
  type EvaluationRunOptions,
  type EvaluationTraceSink,
} from './evaluation-policy.js';
import {
  learnerEvidenceWindows,
  type LearnerEvidenceWindow,
} from './evidence-window.js';

export const realtimeOpportunitySchema = z.strictObject({
  id: z.string().uuid(),
  turnId: z.string().uuid(),
  description: z.string().min(1).max(2_000),
  evidenceDescription: z.string().min(1).max(2_000),
  transcriptExcerpt: z.string().min(1).max(2_000).nullable(),
  confidence: z.number().min(0).max(1),
  signals: z
    .array(
      z.enum([
        'wording',
        'pronunciation',
        'fluency',
        'self_correction',
        'comprehension',
        'code_switching',
      ]),
    )
    .max(6),
  providerCallId: z.string().min(1).max(200),
});
export type RealtimeOpportunity = z.infer<typeof realtimeOpportunitySchema>;

export const realtimeDiscoveryResultSchema = z.strictObject({
  opportunities: z.array(realtimeOpportunitySchema).max(100),
  completed: z.boolean(),
  completionSummary: z.string().max(2_000).nullable(),
  diagnostics: z.record(z.string(), z.unknown()).default({}),
});
export type RealtimeDiscoveryResult = z.infer<
  typeof realtimeDiscoveryResultSchema
>;

export type RealtimeLearnerStep = {
  window: LearnerEvidenceWindow;
  /** First source turn retained for compatibility with diagnostic consumers. */
  turn: EvaluationTurn;
  evaluationText: string;
  audio: AudioEvidence | null;
};

export interface RealtimeOpportunityDiscoveryProvider {
  readonly key: string;
  describe?(): Readonly<Record<string, unknown>>;
  discover(input: {
    session: SessionEvaluationInput;
    transcript: EvaluationTranscript;
    learnerSteps: readonly RealtimeLearnerStep[];
    options: EvaluationRunOptions;
  }): Promise<RealtimeDiscoveryResult>;
}

/**
 * Experimental audio-first discovery strategy. It intentionally persists only
 * diagnostic opportunity calls; a later enrichment stage will turn reviewed
 * opportunities into schema-complete proposals and observations.
 */
export class RealtimeAudioEvaluationStrategy
  implements SessionEvaluationStrategy
{
  readonly key = 'realtime_audio_v1';

  constructor(
    private readonly audioEvidence: EvaluationAudioEvidenceProvider,
    private readonly transcription: EvaluationTranscriptionProvider,
    private readonly discovery: RealtimeOpportunityDiscoveryProvider,
    private readonly excerptPaddingMs = 350,
  ) {}

  describe(options: EvaluationRunOptions): Readonly<Record<string, unknown>> {
    return {
      strategyKey: this.key,
      transcription: {
        provider: this.transcription.key,
        ...(this.transcription.describe?.() ?? {}),
      },
      discovery: {
        provider: this.discovery.key,
        policy: evaluationPolicy(options.policyKey),
        ...(this.discovery.describe?.() ?? {}),
      },
      excerptPaddingMs: this.excerptPaddingMs,
    };
  }

  async evaluate(
    input: SessionEvaluationInput,
    rawOptions: EvaluationRunOptions = evaluationRunOptionsSchema.parse({}),
    traceSink?: EvaluationTraceSink,
  ): Promise<EvaluationStrategyResult> {
    const options = evaluationRunOptionsSchema.parse(rawOptions);
    const learnerAudio = input.audioSources.find(
      ({ trackKind }) => trackKind === 'learner_audio',
    );
    const transcriptionConfiguration = {
      provider: this.transcription.key,
      ...(this.transcription.describe?.() ?? {}),
    };
    const transcriptionStartedAt = Date.now();

    let transcript: EvaluationTranscript;
    try {
      transcript = learnerAudio
        ? evaluationTranscriptSchema.parse(
            await this.transcription.transcribe({
              audio: await this.audioEvidence.readComplete(learnerAudio),
              primaryLanguage: input.learner.primaryLanguage,
              targetLanguage: input.learner.targetLanguage,
              turns: input.turns,
            }),
          )
        : fallbackTranscript(input);
    } catch (error) {
      await recordFailure(
        traceSink,
        'transcription',
        transcriptionConfiguration,
        error,
      );
      throw error;
    }

    await recordTrace(traceSink, {
      stage: 'transcription',
      status: 'completed',
      configuration: transcriptionConfiguration,
      output: {
        ...transcript,
        stageMetrics: { processingMs: Date.now() - transcriptionStartedAt },
      },
    });

    const segmentsByTurn = new Map<string, typeof transcript.segments>();
    for (const segment of transcript.segments) {
      if (!segment.turnId) continue;
      segmentsByTurn.set(segment.turnId, [
        ...(segmentsByTurn.get(segment.turnId) ?? []),
        segment,
      ]);
    }
    const windows = learnerEvidenceWindows(input.turns);
    const learnerSteps: RealtimeLearnerStep[] = [];
    for (const window of windows) {
      const turn = window.turns[0]!;
      const paddedStartMs = Math.max(0, window.startMs - this.excerptPaddingMs);
      const paddedEndMs = window.endMs + this.excerptPaddingMs;
      const evaluationText =
        window.turnIds
          .flatMap((turnId) => segmentsByTurn.get(turnId) ?? [])
          .sort((left, right) => left.startMs - right.startMs)
          .map(({ text }) => text.trim())
          .filter(Boolean)
          .join(' ') ||
        window.turns
          .map(({ liveTranscript }) => liveTranscript.trim())
          .filter(Boolean)
          .join(' ');
      learnerSteps.push({
        window,
        turn,
        evaluationText,
        audio:
          learnerAudio === undefined
            ? null
            : await this.audioEvidence.readSpan(
                learnerAudio,
                paddedStartMs,
                paddedEndMs,
              ),
      });
    }

    const discoveryConfiguration = {
      provider: this.discovery.key,
      mode: 'diagnostic_only',
      futureContext: false,
      excerptPaddingMs: this.excerptPaddingMs,
      policy: evaluationPolicy(options.policyKey),
      promptOverlay: options.promptOverlay,
      ...(this.discovery.describe?.() ?? {}),
    };
    let discovery: RealtimeDiscoveryResult;
    const discoveryStartedAt = Date.now();
    try {
      discovery = realtimeDiscoveryResultSchema.parse(
        await this.discovery.discover({
          session: input,
          transcript,
          learnerSteps,
          options,
        }),
      );
      if (!discovery.completed) {
        throw new Error(
          'Realtime evaluator ended without finish_evaluation confirmation',
        );
      }
    } catch (error) {
      await recordFailure(
        traceSink,
        'proposal_generation',
        discoveryConfiguration,
        error,
      );
      throw error;
    }

    await recordTrace(traceSink, {
      stage: 'proposal_generation',
      status: 'completed',
      configuration: discoveryConfiguration,
      output: {
        experimental: true,
        persistedAsProposals: false,
        opportunities: discovery.opportunities,
        completionSummary: discovery.completionSummary,
        diagnostics: discovery.diagnostics,
        stageMetrics: { processingMs: Date.now() - discoveryStartedAt },
      },
    });
    await recordTrace(traceSink, {
      stage: 'audio_verification',
      status: 'skipped',
      configuration: {
        reason: 'realtime_discovery_directly_inspected_learner_audio',
      },
      output: { verifications: [] },
    });

    return {
      transcript,
      proposals: [],
      audioVerifications: [],
      providerMetadata: {
        strategy: this.key,
        transcriptionProvider: this.transcription.key,
        discoveryProvider: this.discovery.key,
        experimental: true,
        opportunityCount: discovery.opportunities.length,
        opportunitiesPersistedAsProposals: false,
      },
    };
  }
}

function fallbackTranscript(
  input: SessionEvaluationInput,
): EvaluationTranscript {
  return evaluationTranscriptSchema.parse({
    segments: input.turns.map((turn) => ({
      id: `live:${turn.id}`,
      turnId: turn.id,
      speaker: turn.speaker,
      startMs: turn.startedAtMs,
      endMs: turn.endedAtMs,
      text: turn.liveTranscript,
      confidence: null,
      source: 'live_fallback',
      providerMetadata: { reason: 'learner_audio_unavailable' },
    })),
    providerMetadata: { source: 'live_fallback' },
  });
}

async function recordTrace(
  sink: EvaluationTraceSink | undefined,
  trace: Parameters<EvaluationTraceSink['record']>[0],
): Promise<void> {
  if (!sink) return;
  await sink.record(evaluationStageTraceSchema.parse(trace));
}

async function recordFailure(
  sink: EvaluationTraceSink | undefined,
  stage: 'transcription' | 'proposal_generation',
  configuration: Readonly<Record<string, unknown>>,
  error: unknown,
): Promise<void> {
  await recordTrace(sink, {
    stage,
    status: 'failed',
    configuration,
    output: {
      errorType: error instanceof Error ? error.name : 'unknown',
      message: error instanceof Error ? error.message.slice(0, 2_000) : null,
    },
  });
}
