import { z } from 'zod';
import type {
  EvaluationStrategyResult,
  SessionEvaluationInput,
  SessionEvaluationStrategy,
} from './evaluation.js';
import { evaluationTranscriptSchema } from './evaluation.js';
import {
  evaluationRunOptionsSchema,
  type EvaluationRunOptions,
  type EvaluationTraceSink,
  type EvaluationStageKey,
} from './evaluation-policy.js';
import type {
  AudioEvidence,
  EvaluationAudioEvidenceProvider,
  EvaluationTranscriptionProvider,
} from './transcript-first-strategy.js';
import { contributionEvidenceWindows } from './evidence-window.js';
import {
  simpleDetectionSchema,
  simpleAudioDetectionSchema,
  simpleAdjudicationSchema,
  type SimpleCandidate,
  type SimpleFinding,
} from './simple-evaluation.js';

export type SimpleContext = {
  learner: {
    primaryLanguage: string;
    targetLanguage: string;
    approximateLevel: string;
  };
  task: {
    title: string;
    scenario: string;
    objective: string;
    learnerRole: string;
    tutorRole: string;
  };
  precedingTurns: Array<{
    speaker: 'learner' | 'tutor';
    text: string;
    timingUncertain: boolean;
  }>;
};
export interface SimpleEvaluationProvider {
  describe(): Readonly<Record<string, unknown>>;
  detectText(
    context: SimpleContext & { transcript: string },
    record: SimpleRequestRecorder,
  ): Promise<unknown>;
  detectAudio(
    context: SimpleContext,
    audio: AudioEvidence,
    record: SimpleRequestRecorder,
  ): Promise<unknown>;
  adjudicate(
    context: SimpleContext & {
      transcript: string;
      audioReading: string;
      candidates: Omit<SimpleCandidate, 'id'>[];
    },
    record: SimpleRequestRecorder,
  ): Promise<unknown>;
}
export type SimpleRequestRecorder = (
  request: Record<string, unknown>,
) => Promise<void>;

// Read historical detector artifacts without changing the immutable stored traces.
const savedDetectionSchema = z.object({
  errors: z
    .array(
      z.object({
        evidence: z.string().min(1).max(4000),
        description: z.string().min(1).max(4000),
        uncertainty: z.string().min(1).max(2000).nullable().optional(),
        suggested_correction: z.string().max(500).optional(),
      }),
    )
    .max(100),
});

function mergeConsecutiveTurns(
  turns: SimpleContext['precedingTurns'],
): SimpleContext['precedingTurns'] {
  const merged: SimpleContext['precedingTurns'] = [];
  for (const turn of turns) {
    const previous = merged.at(-1);
    if (previous?.speaker === turn.speaker) {
      previous.text = [previous.text, turn.text].filter(Boolean).join(' ');
      previous.timingUncertain ||= turn.timingUncertain;
    } else {
      merged.push({ ...turn });
    }
  }
  return merged;
}

const replaySchema = z.object({
  sessionId: z.string().uuid(),
  inputHash: z.string(),
  transcript: evaluationTranscriptSchema,
  windows: z.array(
    z.strictObject({
      windowId: z.string(),
      text: savedDetectionSchema,
      audio: savedDetectionSchema.extend({ heardText: z.string().max(20000) }),
    }),
  ),
});

function canonicalInput(input: SessionEvaluationInput): string {
  const canonical = (value: unknown): string =>
    Array.isArray(value)
      ? `[${value.map(canonical).join(',')}]`
      : value !== null && typeof value === 'object'
        ? `{${Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
            .join(',')}}`
        : (JSON.stringify(value) ?? 'null');
  return canonical(input);
}

export class SimpleAudioTextEvaluationStrategy
  implements SessionEvaluationStrategy
{
  readonly key = 'simple_audio_text_v1';
  constructor(
    private readonly audio: EvaluationAudioEvidenceProvider,
    private readonly transcription: EvaluationTranscriptionProvider,
    private readonly provider: SimpleEvaluationProvider,
    private readonly identity: { newId(): string; hash(value: string): string },
  ) {}
  describe() {
    return {
      strategyKey: this.key,
      revision: 7,
      targetLanguageSource: 'task_snapshot',
      measurementEligible: false,
      corrections: true,
      taxonomy: false,
      windowing: 'consecutive_learner_contributions_v1',
      concurrency: 2,
      transcription: {
        ...this.transcription.describe?.(),
        key: this.transcription.key,
        inputScope: 'learner_windows',
        segmentAlignment: 'window_owned',
        timestampGranularity: 'none',
        concurrency: 2,
        causalLimitation:
          'Each transcription request contains only its learner window audio.',
      },
      ...this.provider.describe(),
    };
  }
  async evaluate(
    input: SessionEvaluationInput,
    rawOptions?: EvaluationRunOptions,
    sink?: EvaluationTraceSink,
  ): Promise<EvaluationStrategyResult> {
    const options = evaluationRunOptionsSchema.parse(rawOptions ?? {});
    if (
      options.transcriptOverride ||
      options.hybridReplayArtifact ||
      options.promptOverlay
    ) {
      throw new Error(
        'Simple evaluation does not accept legacy hybrid overrides or prompt overlays',
      );
    }
    let writes = Promise.resolve();
    const replay = options.simpleReplayArtifact
      ? replaySchema.parse(options.simpleReplayArtifact)
      : null;
    if (
      replay &&
      (replay.sessionId !== input.sessionId ||
        replay.inputHash !== this.identity.hash(canonicalInput(input)))
    )
      throw new Error('Replay evidence or context changed');
    const discovery: z.infer<typeof replaySchema>['windows'] = [];
    const records = new Map<EvaluationStageKey, Record<string, unknown>[]>();
    const record =
      (stage: EvaluationStageKey, windowId?: string): SimpleRequestRecorder =>
      async (entry) => {
        const entries = records.get(stage) ?? [];
        const sourceWindow = input.turns.filter((t) =>
          windowId?.includes(t.id),
        );
        entries.push({
          windowId,
          startMs: sourceWindow.length
            ? Math.min(...sourceWindow.map((t) => t.startedAtMs))
            : null,
          ...entry,
        });
        records.set(stage, entries);
        const latest = new Map(entries.map((e) => [e.windowId, e.status]));
        const snapshot = {
          stage,
          status: ([...latest.values()].includes('failed')
            ? 'failed'
            : 'completed') as 'failed' | 'completed',
          configuration: this.describe(),
          output: { windows: [...entries] },
        };
        writes = writes.then(async () => {
          await sink?.record(snapshot);
        });
        await writes;
      };
    const source = input.audioSources.find(
      ({ trackKind }) => trackKind === 'learner_audio',
    );
    if (!source)
      throw new Error('Simple evaluation requires retained learner audio');
    const windows = contributionEvidenceWindows(input.turns);
    const audioByWindow = new Map<string, AudioEvidence>();
    let transcript: z.infer<typeof evaluationTranscriptSchema>;
    try {
      if (replay) {
        transcript = replay.transcript;
      } else {
        const transcribed = new Array<
          z.infer<typeof evaluationTranscriptSchema>
        >(windows.length);
        let nextTranscription = 0;
        const failures: unknown[] = [];
        const transcribeWorker = async () => {
          while (nextTranscription < windows.length && failures.length === 0) {
            const index = nextTranscription++;
            const window = windows[index]!;
            try {
              const audio = await this.audio.readSpan(
                source,
                window.startMs,
                window.endMs,
              );
              if (
                !audio ||
                audio.startMs !== window.startMs ||
                audio.endMs !== window.endMs
              )
                throw new Error(
                  `Complete learner audio unavailable for ${window.id}`,
                );
              audioByWindow.set(window.id, audio);
              const result = evaluationTranscriptSchema.parse(
                await this.transcription.transcribe({
                  audio,
                  primaryLanguage: input.learner.primaryLanguage,
                  targetLanguage: input.task.targetLanguage,
                  turns: window.turns,
                  window: { id: window.id, turnIds: window.turnIds },
                }),
              );
              if (
                result.segments.length !== 1 ||
                result.segments[0]?.speaker !== 'learner' ||
                result.segments[0]?.turnId !== window.turnIds[0] ||
                result.segments[0]?.startMs !== window.startMs ||
                result.segments[0]?.endMs !== window.endMs
              )
                throw new Error(
                  'Transcription must return exactly one segment owned by its learner window',
                );
              result.segments[0]!.providerMetadata = {
                ...result.segments[0]!.providerMetadata,
                alignment: 'window_owned',
                windowId: window.id,
                sourceTurnIds: [...window.turnIds],
              };
              transcribed[index] = result;
              await record(
                'transcription',
                window.id,
              )({
                status: 'completed',
                ...result.providerMetadata,
                segments: result.segments,
              });
            } catch (error) {
              failures.push(error);
              await record(
                'transcription',
                window.id,
              )({
                status: 'failed',
                error:
                  error instanceof Error
                    ? error.message
                    : 'Transcription failed',
              });
            }
          }
        };
        await Promise.all([transcribeWorker(), transcribeWorker()]);
        if (failures.length)
          throw new AggregateError(
            failures,
            'Window transcription failed; partial results were not published',
          );
        transcript = {
          segments: [
            ...transcribed.flatMap((t) => t.segments),
            ...input.turns
              .filter((t) => t.speaker === 'tutor')
              .map((t) => ({
                id: `live:${t.id}`,
                turnId: t.id,
                speaker: 'tutor' as const,
                startMs: t.startedAtMs,
                endMs: t.endedAtMs,
                text: t.liveTranscript,
                confidence: null,
                source: 'live_fallback' as const,
                providerMetadata: { reason: 'tutor_audio_not_required' },
              })),
          ].sort((a, b) => a.startMs - b.startMs),
          providerMetadata: {
            sourceId: source.id,
            inputScope: 'learner_windows',
            segmentAlignment: 'window_owned',
            wordTimestamps: false,
            concurrency: 2,
            windows: transcribed.map((t) => t.providerMetadata),
          },
        };
      }
      await sink?.record({
        stage: 'transcription',
        status: 'completed',
        configuration: this.describe(),
        output: {
          ...transcript,
          windows: records.get('transcription') ?? [],
          transcriptSource: replay ? 'persisted_machine_replay' : 'machine',
        },
      });
    } catch (error) {
      await record('transcription')({
        status: 'failed',
        error: error instanceof Error ? error.message : 'Transcription failed',
      });
      throw error;
    }
    await sink?.record({
      stage: 'evidence_preparation',
      status: 'completed',
      configuration: this.describe(),
      output: {
        windows: windows.map(({ turns: _turns, ...window }) => window),
      },
    });
    if (
      replay &&
      (replay.windows.length !== windows.length ||
        new Set(replay.windows.map((w) => w.windowId)).size !==
          windows.length ||
        windows.some((w) => !replay.windows.some((r) => r.windowId === w.id)))
    )
      throw new Error('Replay windows do not match session');
    const findings: SimpleFinding[][] = new Array(windows.length);
    let next = 0;
    const errors: unknown[] = [];
    const worker = async () => {
      while (next < windows.length && errors.length === 0) {
        const index = next++;
        const window = windows[index]!;
        let activeStage: EvaluationStageKey = 'evidence_preparation';
        try {
          const segments = transcript.segments.filter(
            (s) =>
              s.speaker === 'learner' &&
              s.turnId !== null &&
              window.turnIds.includes(s.turnId),
          );
          const covered = new Set(
            segments.flatMap((s) =>
              Array.isArray(s.providerMetadata.sourceTurnIds)
                ? s.providerMetadata.sourceTurnIds
                : [s.turnId],
            ),
          );
          if (!segments.length || window.turnIds.some((id) => !covered.has(id)))
            throw new Error(`Missing evaluation transcript for ${window.id}`);
          const activeText = segments
            .sort((a, b) => a.startMs - b.startMs)
            .map((s) => s.text)
            .join(' ');
          const audio = replay ? null : audioByWindow.get(window.id)!;
          const context: SimpleContext = {
            learner: {
              primaryLanguage: input.learner.primaryLanguage,
              targetLanguage: input.task.targetLanguage,
              approximateLevel: input.learner.approximateLevel,
            },
            task: {
              title: input.task.title,
              scenario: input.task.scenario,
              objective: input.task.objective,
              learnerRole: input.task.learnerRole,
              tutorRole: input.task.tutorRole,
            },
            precedingTurns: mergeConsecutiveTurns(
              [...input.turns]
                .sort((a, b) => a.startedAtMs - b.startedAtMs)
                .filter(
                  (t) =>
                    (t.endedAtMs <= window.startMs ||
                      (t.speaker === 'tutor' &&
                        t.startedAtMs < window.startMs)) &&
                    !window.turnIds.includes(t.id),
                )
                .filter(
                  (t) =>
                    t.speaker === 'tutor' ||
                    !transcript.segments.some(
                      (s) =>
                        s.speaker === 'learner' &&
                        s.turnId !== t.id &&
                        Array.isArray(s.providerMetadata.sourceTurnIds) &&
                        s.providerMetadata.sourceTurnIds.includes(t.id),
                    ),
                )
                .map((t) => ({
                  speaker: t.speaker,
                  text:
                    t.speaker === 'learner'
                      ? transcript.segments.some((s) => s.turnId === t.id)
                        ? transcript.segments
                            .filter((s) => s.turnId === t.id)
                            .map((s) => s.text)
                            .join(' ')
                        : t.liveTranscript
                      : t.liveTranscript,
                  timingUncertain:
                    t.speaker === 'tutor' &&
                    (t.metadata.tutorTimingSource !==
                      'openai_output_audio_buffer' ||
                      t.metadata.tutorPlaybackEndReason === 'cleared' ||
                      t.endedAtMs > window.startMs),
                })),
            ),
          };
          const saved = replay?.windows.find((w) => w.windowId === window.id);
          activeStage = 'linguistic_adjudication'; // branch adapters retain their own request failures
          if (!saved && !activeText.trim()) {
            await record(
              'text_discovery',
              window.id,
            )({
              status: 'completed',
              skipped: true,
              reason: 'empty_transcript',
              parsed: { errors: [] },
            });
          }
          const branches = await Promise.allSettled([
            saved
              ? Promise.resolve(saved.text)
              : !activeText.trim()
                ? Promise.resolve({ errors: [] })
                : this.provider
                    .detectText(
                      { ...context, transcript: activeText },
                      record('text_discovery', window.id),
                    )
                    .then((r) => simpleDetectionSchema.parse(r)),
            saved
              ? Promise.resolve(saved.audio)
              : this.provider
                  .detectAudio(
                    context,
                    audio!,
                    record('audio_discovery', window.id),
                  )
                  .then((r) => simpleAudioDetectionSchema.parse(r)),
          ]);
          const text = branches[0];
          const speech = branches[1];
          if (text.status === 'rejected' || speech.status === 'rejected')
            throw new AggregateError(
              branches.flatMap((r) =>
                r.status === 'rejected' ? [r.reason] : [],
              ),
              'Both detection branches must complete',
            );
          discovery[index] = {
            windowId: window.id,
            text: text.value,
            audio: speech.value,
          };
          if (saved) {
            await record(
              'text_discovery',
              window.id,
            )({
              status: 'completed',
              replayed: true,
              sourceEvaluationId:
                options.simpleReplayArtifact?.sourceEvaluationId,
              sourceConfiguration:
                options.simpleReplayArtifact?.sourceConfiguration,
              parsed: saved.text,
            });
            await record(
              'audio_discovery',
              window.id,
            )({
              status: 'completed',
              replayed: true,
              sourceEvaluationId:
                options.simpleReplayArtifact?.sourceEvaluationId,
              sourceConfiguration:
                options.simpleReplayArtifact?.sourceConfiguration,
              parsed: saved.audio,
            });
          }
          activeStage = 'text_discovery';
          if (
            text.value.errors.some(
              (e) => !transcriptContainsEvidence(activeText, e.evidence),
            )
          )
            throw new Error(
              'Transcript error evidence must quote the active transcript',
            );
          activeStage = 'linguistic_adjudication';
          const candidates: SimpleCandidate[] = [
            ...text.value.errors.map((e, i) => ({
              ...e,
              id: `text-${i + 1}`,
              source: 'transcript' as const,
            })),
            ...speech.value.errors.map((e, i) => ({
              ...e,
              id: `audio-${i + 1}`,
              source: 'audio' as const,
            })),
          ];
          // No adjudication call is needed when both successful inspections found nothing.
          const result =
            candidates.length === 0
              ? { learning_opportunities: [] }
              : simpleAdjudicationSchema.parse(
                  await this.provider.adjudicate(
                    {
                      ...context,
                      transcript: activeText,
                      audioReading: speech.value.heardText,
                      candidates: candidates.map(
                        ({ id: _id, ...candidate }) => candidate,
                      ),
                    },
                    record('linguistic_adjudication', window.id),
                  ),
                );
          // Keep the existing storage/API field names for historical review compatibility.
          // Without model source references, do not fabricate per-opportunity links.
          findings[index] = result.learning_opportunities.map((finding) => ({
            status: finding.status,
            evidence: finding.error,
            description: finding.suggested_correction,
            reason: finding.reason,
            candidateIds: [],
            id: this.identity.newId(),
            windowId: window.id,
            turnIds: [...window.turnIds],
            startMs: window.startMs,
            endMs: window.endMs,
            audioReferenceId: source.id,
            candidates: [],
          }));
          await record(
            'linguistic_adjudication',
            window.id,
          )({
            status: 'completed',
            skipped: candidates.length === 0,
            findings: findings[index],
          });
        } catch (error) {
          errors.push(error);
          await record(
            activeStage,
            window.id,
          )({
            status: 'failed',
            error: error instanceof Error ? error.message : 'Window failed',
          });
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (errors.length)
      throw new AggregateError(
        errors,
        'Simple evaluation failed; partial results were not published',
      );
    return {
      transcript,
      proposals: [],
      audioVerifications: [],
      simpleFindings: findings.flat(),
      providerMetadata: {
        strategy: this.key,
        simpleReplayArtifact: {
          sessionId: input.sessionId,
          inputHash: this.identity.hash(canonicalInput(input)),
          transcript,
          windows: discovery,
        },
        replayProvenance: replay
          ? {
              sourceEvaluationId:
                options.simpleReplayArtifact?.sourceEvaluationId,
              sourceEvaluationVersion:
                options.simpleReplayArtifact?.sourceEvaluationVersion,
            }
          : null,
      },
    };
  }
}

/** Models sometimes put a literal quotation wrapper around an otherwise exact excerpt. */
export function transcriptContainsEvidence(
  transcript: string,
  excerpt: string,
): boolean {
  if (transcript.includes(excerpt)) return true;
  const quoted = excerpt.trim();
  const pairs = [
    ['"', '"'],
    ['“', '”'],
    ['„', '“'],
    ["'", "'"],
  ];
  return pairs.some(
    ([start, end]) =>
      quoted.startsWith(start!) &&
      quoted.endsWith(end!) &&
      quoted.length > 2 &&
      transcript.includes(quoted.slice(1, -1)),
  );
}
