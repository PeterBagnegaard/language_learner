import type {
  AudioVerificationResult,
  EvaluationAudioSource,
  EvaluationProposal,
  EvaluationProposalGenerationResult,
  EvaluationStrategyResult,
  EvaluationTranscript,
  SessionEvaluationInput,
  SessionEvaluationStrategy,
} from './evaluation.js';
import {
  audioVerificationResultSchema,
  evaluationProposalGenerationResultSchema,
  evaluationProposalSchema,
  evaluationTranscriptSchema,
} from './evaluation.js';
import {
  evaluationPolicy,
  evaluationRunOptionsSchema,
  evaluationStageTraceSchema,
  type EvaluationRunOptions,
  type EvaluationTraceSink,
} from './evaluation-policy.js';

export type AudioEvidence = {
  sourceId: string;
  mediaType: string;
  bytes: Uint8Array;
  startMs: number;
  endMs: number | null;
};

export interface EvaluationAudioEvidenceProvider {
  readComplete(source: EvaluationAudioSource): Promise<AudioEvidence>;
  readSpan(
    source: EvaluationAudioSource,
    startMs: number,
    endMs: number,
  ): Promise<AudioEvidence | null>;
}

export interface EvaluationTranscriptionProvider {
  readonly key: string;
  describe?(): Readonly<Record<string, unknown>>;
  transcribe(input: {
    audio: AudioEvidence;
    primaryLanguage: string;
    targetLanguage: string;
    turns: SessionEvaluationInput['turns'];
    window?: { id: string; turnIds: readonly string[] };
  }): Promise<EvaluationTranscript>;
}

export interface EvaluationProposalProvider {
  readonly key: string;
  describe?(options: EvaluationRunOptions): Readonly<Record<string, unknown>>;
  propose(input: {
    session: SessionEvaluationInput;
    transcript: EvaluationTranscript;
    options: EvaluationRunOptions;
  }): Promise<EvaluationProposalGenerationResult>;
  reassess?(input: {
    session: SessionEvaluationInput;
    transcript: EvaluationTranscript;
    proposal: EvaluationProposal;
    verification: AudioVerificationResult;
    options: EvaluationRunOptions;
  }): Promise<{
    assessment: EvaluationProposal['assessment'];
    confidence: number;
    uncertaintyReasons: EvaluationProposal['uncertaintyReasons'];
    annotationDecisions: Array<{
      annotationId: string;
      assessment: 'confirmed_issue' | 'not_issue' | 'uncertain';
      confidence: number;
      reason: string;
    }>;
    diagnostics?: Readonly<Record<string, unknown>>;
  }>;
}

/**
 * Implementations must perform evidence extraction before showing the proposed
 * correction to an adjudicator. This keeps the audio pass from merely agreeing
 * with the original text-model hypothesis.
 */
export interface EvaluationAudioVerificationProvider {
  readonly key: string;
  describe?(): Readonly<Record<string, unknown>>;
  verify(input: {
    audio: AudioEvidence;
    proposal: EvaluationProposal;
    primaryLanguage: string;
    targetLanguage: string;
    precedingContext: string;
  }): Promise<AudioVerificationResult>;
}

export class TranscriptFirstEvaluationStrategy
  implements SessionEvaluationStrategy
{
  readonly key = 'transcript_first_v1';

  constructor(
    private readonly audioEvidence: EvaluationAudioEvidenceProvider,
    private readonly transcription: EvaluationTranscriptionProvider,
    private readonly proposals: EvaluationProposalProvider,
    private readonly audioVerification: EvaluationAudioVerificationProvider,
  ) {}

  describe(options: EvaluationRunOptions): Readonly<Record<string, unknown>> {
    return {
      strategyKey: this.key,
      transcription: {
        provider: this.transcription.key,
        ...(this.transcription.describe?.() ?? {}),
      },
      proposalGeneration: {
        provider: this.proposals.key,
        ...(this.proposals.describe?.(options) ?? {}),
      },
      audioVerification: {
        provider: this.audioVerification.key,
        ...(this.audioVerification.describe?.() ?? {}),
      },
    };
  }

  async evaluate(
    input: SessionEvaluationInput,
    rawOptions: EvaluationRunOptions = evaluationRunOptionsSchema.parse({}),
    traceSink?: EvaluationTraceSink,
  ): Promise<EvaluationStrategyResult> {
    const options = evaluationRunOptionsSchema.parse(rawOptions);
    const policy = evaluationPolicy(options.policyKey);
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
        : liveFallbackTranscript(input);
    } catch (error) {
      await recordTrace(
        traceSink,
        failedTrace('transcription', transcriptionConfiguration, error),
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
    const proposalConfiguration = {
      provider: this.proposals.key,
      policy,
      promptOverlay: options.promptOverlay,
      ...(this.proposals.describe?.(options) ?? {}),
    };
    let proposals: EvaluationProposal[];
    let proposalDiagnostics: Readonly<Record<string, unknown>>;
    const proposalStartedAt = Date.now();
    try {
      const generation = evaluationProposalGenerationResultSchema.parse(
        await this.proposals.propose({ session: input, transcript, options }),
      );
      proposals = generation.proposals.map((proposal) =>
        evaluationProposalSchema.parse(proposal),
      );
      proposalDiagnostics = generation.diagnostics;
    } catch (error) {
      await recordTrace(
        traceSink,
        failedTrace('proposal_generation', proposalConfiguration, error),
      );
      throw error;
    }
    await recordTrace(traceSink, {
      stage: 'proposal_generation',
      status: 'completed',
      configuration: proposalConfiguration,
      output: {
        proposals,
        diagnostics: proposalDiagnostics,
        stageMetrics: { processingMs: Date.now() - proposalStartedAt },
      },
    });
    const verificationStartedAt = Date.now();
    const verificationResults = await mapWithConcurrency(
      proposals.filter(({ requiresAudioVerification }) =>
        Boolean(requiresAudioVerification),
      ),
      3,
      async (proposal) => {
        if (!learnerAudio) {
          const verification = missingAudioVerification(proposal);
          return {
            verification,
            span: {
              proposalId: proposal.id,
              startMs: null,
              endMs: null,
              verification,
            },
          };
        }
        const startMs = Math.max(
          0,
          Math.min(...proposal.evidence.map(({ startMs }) => startMs)) - 750,
        );
        const endMs =
          Math.max(...proposal.evidence.map(({ endMs }) => endMs)) + 750;
        const audio = await this.audioEvidence.readSpan(
          learnerAudio,
          startMs,
          endMs,
        );
        if (!audio) {
          const verification = missingAudioVerification(proposal);
          return {
            verification,
            span: { proposalId: proposal.id, startMs, endMs, verification },
          };
        }
        const precedingContext = transcript.segments
          .filter(
            (segment) =>
              segment.speaker === 'tutor' && segment.endMs <= startMs,
          )
          .slice(-2)
          .map(({ speaker, text }) => `${speaker}: ${text}`)
          .join('\n');
        const verification = audioVerificationResultSchema.parse(
          await this.audioVerification.verify({
            audio,
            proposal,
            primaryLanguage: input.learner.primaryLanguage,
            targetLanguage: input.learner.targetLanguage,
            precedingContext,
          }),
        );
        return {
          verification,
          span: {
            proposalId: proposal.id,
            sourceId: audio.sourceId,
            mediaType: audio.mediaType,
            startMs: audio.startMs,
            endMs: audio.endMs,
            verification,
          },
        };
      },
    );
    const audioVerifications = verificationResults.map(
      ({ verification }) => verification,
    );
    const verificationSpans = verificationResults.map(({ span }) => span);
    const verificationByProposal = new Map(
      audioVerifications.map((verification) => [
        verification.proposalId,
        verification,
      ]),
    );
    const reassessmentResults = this.proposals.reassess
      ? await mapWithConcurrency(
          proposals.filter((proposal) =>
            shouldReassess(proposal, verificationByProposal.get(proposal.id)),
          ),
          3,
          async (proposal) => ({
            proposal,
            result: await this.proposals.reassess!({
              session: input,
              transcript,
              proposal,
              verification: verificationByProposal.get(proposal.id)!,
              options,
            }),
          }),
        )
      : [];
    const reassessmentByProposal = new Map(
      reassessmentResults.map(({ proposal, result }) => [proposal.id, result]),
    );
    proposals = proposals.map((proposal) =>
      applyReassessment(proposal, reassessmentByProposal.get(proposal.id)),
    );
    await recordTrace(traceSink, {
      stage: 'audio_verification',
      status: proposals.some(({ requiresAudioVerification }) =>
        Boolean(requiresAudioVerification),
      )
        ? 'completed'
        : 'skipped',
      configuration: {
        provider: this.audioVerification.key,
        excerptPaddingMs: 750,
        maximumConcurrency: 3,
        blindEvidenceContext: 'preceding_tutor_only',
        ...(this.audioVerification.describe?.() ?? {}),
      },
      output: {
        verifications: verificationSpans,
        linguisticReassessments: reassessmentResults.map(
          ({ proposal, result }) => ({ proposalId: proposal.id, ...result }),
        ),
        stageMetrics: { processingMs: Date.now() - verificationStartedAt },
      },
    });

    return {
      transcript,
      proposals,
      audioVerifications,
      providerMetadata: {
        strategy: this.key,
        transcriptionProvider: this.transcription.key,
        proposalProvider: this.proposals.key,
        audioVerificationProvider: this.audioVerification.key,
        policyKey: policy.key,
      },
    };
  }
}

export function shouldReassess(
  proposal: EvaluationProposal,
  verification: AudioVerificationResult | undefined,
): boolean {
  if (!verification || proposal.assessment !== 'uncertain') return false;
  const acousticReasons = new Set([
    'live_evaluation_disagreement',
    'low_transcription_confidence',
    'overlapping_speech',
    'self_correction',
    'truncated_audio',
    'acoustic_distinction',
    'missing_audio',
  ]);
  if (
    proposal.uncertaintyReasons.length === 0 ||
    proposal.uncertaintyReasons.some((reason) => !acousticReasons.has(reason))
  ) {
    return false;
  }
  return verification.annotationSupport.some(
    ({ acousticSupport, confidence }) =>
      acousticSupport !== 'unresolved' && confidence >= 0.8,
  );
}

export function applyReassessment(
  proposal: EvaluationProposal,
  reassessment:
    | Awaited<ReturnType<NonNullable<EvaluationProposalProvider['reassess']>>>
    | undefined,
): EvaluationProposal {
  if (!reassessment) return proposal;
  const decisions = new Map(
    reassessment.annotationDecisions.map((decision) => [
      decision.annotationId,
      decision,
    ]),
  );
  const annotations = proposal.annotations.filter(
    (annotation) => decisions.get(annotation.id)?.assessment !== 'not_issue',
  );
  if (annotations.length === 0) {
    return {
      ...proposal,
      assessment: 'acceptable_variant',
      confidence: reassessment.confidence,
      uncertaintyReasons: reassessment.uncertaintyReasons,
    };
  }
  const primary = annotations[0]!;
  return {
    ...proposal,
    assessment: reassessment.assessment,
    confidence: reassessment.confidence,
    uncertaintyReasons: reassessment.uncertaintyReasons,
    annotations,
    type: primary.type,
    classification: primary.classification,
    observedForm: primary.classification.repair.observedForm,
    expectedForm: primary.classification.repair.expectedForms[0] ?? null,
    explanation: primary.explanation,
  };
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= values.length) return;
        results[index] = await operation(values[index]!);
      }
    }),
  );
  return results;
}

async function recordTrace(
  sink: EvaluationTraceSink | undefined,
  trace: Parameters<EvaluationTraceSink['record']>[0],
): Promise<void> {
  if (!sink) return;
  await sink.record(evaluationStageTraceSchema.parse(trace));
}

function failedTrace(
  stage: 'transcription' | 'proposal_generation' | 'audio_verification',
  configuration: Record<string, unknown>,
  error: unknown,
) {
  return {
    stage,
    status: 'failed' as const,
    configuration,
    output: {
      errorType: error instanceof Error ? error.name : 'unknown',
      message:
        error instanceof Error
          ? error.message.slice(0, 2_000)
          : 'Unknown stage failure',
    },
  };
}

function liveFallbackTranscript(
  input: SessionEvaluationInput,
): EvaluationTranscript {
  return {
    segments: input.turns.map((turn) => ({
      id: `live:${turn.id}`,
      turnId: turn.id,
      speaker: turn.speaker,
      startMs: turn.startedAtMs,
      endMs: turn.endedAtMs,
      text: turn.liveTranscript,
      confidence: null,
      source: 'live_fallback',
      providerMetadata: {},
    })),
    providerMetadata: { fallbackReason: 'learner_audio_unavailable' },
  };
}

function missingAudioVerification(
  proposal: EvaluationProposal,
): AudioVerificationResult {
  return {
    proposalId: proposal.id,
    outcome: 'uncertain',
    sourceStatus: 'unavailable',
    acousticSupport: 'unresolved',
    annotationSupport: proposal.annotations.map((annotation) => ({
      annotationId: annotation.id,
      acousticSupport: 'unresolved' as const,
      confidence: 0,
      reason: 'Targeted learner audio is unavailable',
      resolvedUncertaintyReasons: [],
      remainingUncertaintyReasons: ['missing_audio' as const],
    })),
    verbatimText: null,
    alternatives: [],
    confidence: 0,
    reason: 'Targeted learner audio is unavailable',
    providerMetadata: {},
  };
}
