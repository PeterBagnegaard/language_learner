import { z } from 'zod';
import {
  audioVerificationResultSchema,
  evaluationProposalGenerationResultSchema,
  evaluationTranscriptSchema,
  type AudioVerificationResult,
  type EvaluationProposal,
  type EvaluationProposalGenerationResult,
  type EvaluationStrategyResult,
  type EvaluationTranscript,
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
import { learnerEvidenceWindows } from './evidence-window.js';
import type {
  RealtimeDiscoveryResult,
  RealtimeLearnerStep,
} from './realtime-audio-strategy.js';
import type {
  EvaluationAudioEvidenceProvider,
  EvaluationAudioVerificationProvider,
  EvaluationProposalProvider,
  EvaluationTranscriptionProvider,
} from './transcript-first-strategy.js';
import {
  applyReassessment,
  shouldReassess,
} from './transcript-first-strategy.js';

export const hybridCandidateSchema = z.strictObject({
  id: z.string().uuid(),
  source: z.enum(['audio', 'transcript']),
  turnIds: z.array(z.string().uuid()).min(1).max(20),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  transcriptExcerpt: z.string().max(2_000).nullable(),
  heardText: z.string().max(2_000).nullable(),
  description: z.string().min(1).max(2_000),
  evidenceDescription: z.string().min(1).max(2_000),
  confidence: z.number().min(0).max(1),
});
export type HybridCandidate = z.infer<typeof hybridCandidateSchema>;

export const hybridEvidenceEpisodeSchema = z.strictObject({
  id: z.string().min(1).max(500),
  turnIds: z.array(z.string().uuid()).min(1).max(20),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  candidates: z.array(hybridCandidateSchema).min(1).max(100),
});
export type HybridEvidenceEpisode = z.infer<typeof hybridEvidenceEpisodeSchema>;

const hybridReplayArtifactSchema = z.strictObject({
  sourceEvaluationId: z.string().uuid(),
  sourceEvaluationVersion: z.number().int().positive(),
  sessionId: z.string().uuid(),
  evidenceIdentityHash: z.string().regex(/^[a-f0-9]{64}$/),
  discoveryConfigurationHash: z.string().regex(/^[a-f0-9]{64}$/),
  transcript: evaluationTranscriptSchema,
  audioCandidates: z.array(hybridCandidateSchema),
  textCandidates: z.array(hybridCandidateSchema),
});

export interface HybridAudioDiscoveryProvider {
  readonly key: string;
  describe?(): Readonly<Record<string, unknown>>;
  discoverBlind(input: {
    session: SessionEvaluationInput;
    learnerSteps: readonly RealtimeLearnerStep[];
    options: EvaluationRunOptions;
    maximumConcurrency: number;
  }): Promise<RealtimeDiscoveryResult>;
}

export interface HybridLanguageProvider {
  readonly key: string;
  describe?(options: EvaluationRunOptions): Readonly<Record<string, unknown>>;
  describeHybrid?(
    options: EvaluationRunOptions,
  ): Readonly<Record<string, unknown>>;
  discoverText(input: {
    session: SessionEvaluationInput;
    transcript: EvaluationTranscript;
    options: EvaluationRunOptions;
  }): Promise<{
    candidates: HybridCandidate[];
    diagnostics: Record<string, unknown>;
  }>;
  adjudicate(input: {
    session: SessionEvaluationInput;
    transcript: EvaluationTranscript;
    episodes: readonly HybridEvidenceEpisode[];
    options: EvaluationRunOptions;
    maximumConcurrency: number;
  }): Promise<EvaluationProposalGenerationResult>;
  reassess?: NonNullable<EvaluationProposalProvider['reassess']>;
}

/** Experimental learner-review strategy; progress eligibility is enforced in persistence. */
export class HybridAudioTextEvaluationStrategy
  implements SessionEvaluationStrategy
{
  readonly key = 'hybrid_audio_text_v1';

  constructor(
    private readonly audioEvidence: EvaluationAudioEvidenceProvider,
    private readonly transcription: EvaluationTranscriptionProvider,
    private readonly audioDiscovery: HybridAudioDiscoveryProvider,
    private readonly language: HybridLanguageProvider,
    private readonly audioVerification: EvaluationAudioVerificationProvider,
    private readonly excerptPaddingMs = 350,
    private readonly maximumAudioConcurrency = 2,
    private readonly maximumAdjudicationConcurrency = 3,
  ) {}

  describe(options: EvaluationRunOptions): Readonly<Record<string, unknown>> {
    return {
      strategyKey: this.key,
      experimental: true,
      learnerReviewEligible: true,
      measurementEligible: false,
      transcriptArtifactPolicy: 'one_per_run',
      currentWindowTranscriptVisibleToAudioDiscovery: false,
      futureContext: false,
      excerptPaddingMs: this.excerptPaddingMs,
      maximumAudioConcurrency: this.maximumAudioConcurrency,
      maximumAdjudicationConcurrency: this.maximumAdjudicationConcurrency,
      transcription: {
        provider: this.transcription.key,
        ...(this.transcription.describe?.() ?? {}),
      },
      audioDiscovery: {
        provider: this.audioDiscovery.key,
        ...(this.audioDiscovery.describe?.() ?? {}),
      },
      language: {
        provider: this.language.key,
        ...(this.language.describeHybrid?.(options) ??
          this.language.describe?.(options) ??
          {}),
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
    const replay =
      options.hybridReplayArtifact === null
        ? null
        : hybridReplayArtifactSchema.parse(options.hybridReplayArtifact);
    if (replay !== null && replay.sessionId !== input.sessionId) {
      throw new Error('Hybrid replay artifact belongs to another session');
    }
    const learnerAudio = input.audioSources.find(
      ({ trackKind }) => trackKind === 'learner_audio',
    );
    const transcriptionStartedAt = Date.now();
    let transcript: EvaluationTranscript;
    let machineTranscript: EvaluationTranscript;
    try {
      machineTranscript = replay
        ? replay.transcript
        : learnerAudio
          ? evaluationTranscriptSchema.parse(
              await this.transcription.transcribe({
                audio: await this.audioEvidence.readComplete(learnerAudio),
                primaryLanguage: input.learner.primaryLanguage,
                targetLanguage: input.learner.targetLanguage,
                turns: input.turns,
              }),
            )
          : fallbackTranscript(input);
      transcript = applyTranscriptOverride(
        machineTranscript,
        input,
        options.transcriptOverride,
      );
      await trace(traceSink, {
        stage: 'transcription',
        status: 'completed',
        configuration: {
          provider: this.transcription.key,
          artifactPolicy: 'one_per_run',
          ...(this.transcription.describe?.() ?? {}),
        },
        output: {
          ...transcript,
          transcriptSource:
            replay !== null
              ? 'persisted_machine_replay'
              : options.transcriptOverride === null
                ? 'machine'
                : 'diagnostic_reviewed_override',
          replayProvenance:
            replay === null
              ? null
              : {
                  sourceEvaluationId: replay.sourceEvaluationId,
                  sourceEvaluationVersion: replay.sourceEvaluationVersion,
                  evidenceIdentityHash: replay.evidenceIdentityHash,
                  discoveryConfigurationHash: replay.discoveryConfigurationHash,
                },
          overrideProvenance: options.transcriptOverride?.provenance ?? null,
          machineSegments:
            options.transcriptOverride === null
              ? null
              : machineTranscript.segments,
          stageMetrics: { processingMs: Date.now() - transcriptionStartedAt },
        },
      });
    } catch (error) {
      await failure(traceSink, 'transcription', error);
      throw error;
    }

    const preparationStartedAt = Date.now();
    const segmentsByTurn = new Map<string, EvaluationTranscript['segments']>();
    for (const segment of transcript.segments) {
      if (!segment.turnId) continue;
      segmentsByTurn.set(segment.turnId, [
        ...(segmentsByTurn.get(segment.turnId) ?? []),
        segment,
      ]);
    }
    const steps: RealtimeLearnerStep[] = [];
    for (const window of learnerEvidenceWindows(input.turns)) {
      const requestedStartMs = Math.max(
        0,
        window.startMs - this.excerptPaddingMs,
      );
      const requestedEndMs = window.endMs + this.excerptPaddingMs;
      const audio = learnerAudio
        ? await this.audioEvidence.readSpan(
            learnerAudio,
            requestedStartMs,
            requestedEndMs,
          )
        : null;
      steps.push({
        window,
        turn: window.turns[0]!,
        // Retained for trace/adjudication only. discoverBlind's contract forbids
        // forwarding it to the active audio inspection request.
        evaluationText: window.turnIds
          .flatMap((id) => segmentsByTurn.get(id) ?? [])
          .map(({ text }) => text.trim())
          .filter(Boolean)
          .join(' '),
        audio,
      });
    }
    await trace(traceSink, {
      stage: 'evidence_preparation',
      status: 'completed',
      configuration: {
        windowing: 'learner_evidence_windows_v1',
        excerptPaddingMs: this.excerptPaddingMs,
        sharedContextAudioAllowed: true,
      },
      output: {
        windows: steps.map(({ window, audio }) => ({
          id: window.id,
          turnIds: window.turnIds,
          focusStartMs: window.startMs,
          focusEndMs: window.endMs,
          requestedStartMs: Math.max(0, window.startMs - this.excerptPaddingMs),
          requestedEndMs: window.endMs + this.excerptPaddingMs,
          actualAudioStartMs: audio?.startMs ?? null,
          actualAudioEndMs: audio?.endMs ?? null,
          boundaryUncertain: window.boundaryUncertain,
          boundaryReasons: window.boundaryReasons,
          clippedAtStart: audio !== null && audio.startMs > window.startMs,
          clippedAtEnd:
            audio?.endMs !== null &&
            audio?.endMs !== undefined &&
            audio.endMs < window.endMs,
        })),
        stageMetrics: { processingMs: Date.now() - preparationStartedAt },
      },
    });

    const discoveryStartedAt = Date.now();
    const audioDiscoveryStartedAt = Date.now();
    const textDiscoveryStartedAt = Date.now();
    const [audioBranch, textBranch] = await Promise.allSettled([
      replay
        ? Promise.resolve({
            result: {
              opportunities: [],
              completed: true,
              completionSummary: 'Replayed persisted audio candidates',
              diagnostics: {
                replayed: true,
                sourceEvaluationVersion: replay.sourceEvaluationVersion,
              },
            } satisfies RealtimeDiscoveryResult,
            candidates: replay.audioCandidates,
            processingMs: 0,
          })
        : this.audioDiscovery
            .discoverBlind({
              session: input,
              learnerSteps: steps,
              options,
              maximumConcurrency: this.maximumAudioConcurrency,
            })
            .then((result) => ({
              result,
              candidates: null,
              processingMs: Date.now() - audioDiscoveryStartedAt,
            })),
      replay
        ? Promise.resolve({
            result: {
              candidates: replay.textCandidates,
              diagnostics: {
                replayed: true,
                sourceEvaluationVersion: replay.sourceEvaluationVersion,
              },
            },
            processingMs: 0,
          })
        : this.language
            .discoverText({ session: input, transcript, options })
            .then((result) => ({
              result,
              processingMs: Date.now() - textDiscoveryStartedAt,
            })),
    ]);
    const branchErrors: unknown[] = [];
    let audioResult: RealtimeDiscoveryResult | null = null;
    let audioCandidates: HybridCandidate[] = [];
    if (
      audioBranch.status === 'fulfilled' &&
      audioBranch.value.result.completed
    ) {
      audioResult = audioBranch.value.result;
      try {
        audioCandidates =
          audioBranch.value.candidates ??
          audioResult.opportunities.map((opportunity) => {
            const step = steps.find(
              ({ turn, window }) =>
                turn.id === opportunity.turnId ||
                window.turnIds.includes(opportunity.turnId),
            );
            if (!step) {
              throw new Error(
                'Audio discovery referenced an unknown learner window',
              );
            }
            return hybridCandidateSchema.parse({
              id: opportunity.id,
              source: 'audio',
              turnIds: step.window.turnIds,
              startMs: step.window.startMs,
              endMs: step.window.endMs,
              transcriptExcerpt: null,
              heardText: opportunity.transcriptExcerpt,
              description: opportunity.description,
              evidenceDescription: opportunity.evidenceDescription,
              confidence: opportunity.confidence,
            });
          });
        await trace(traceSink, {
          stage: 'audio_discovery',
          status: 'completed',
          configuration: {
            provider: this.audioDiscovery.key,
            activeTranscriptVisible: false,
            futureContext: false,
            maximumConcurrency: this.maximumAudioConcurrency,
          },
          output: {
            candidates: audioCandidates,
            diagnostics: audioResult.diagnostics,
            replayed: replay !== null,
            stageMetrics: {
              processingMs: audioBranch.value.processingMs,
              branchBarrierMs: Date.now() - discoveryStartedAt,
            },
          },
        });
      } catch (error) {
        branchErrors.push(error);
        await failure(traceSink, 'audio_discovery', error);
      }
    } else {
      const error =
        audioBranch.status === 'rejected'
          ? audioBranch.reason
          : new Error('Hybrid audio discovery did not inspect every window');
      branchErrors.push(error);
      await failure(traceSink, 'audio_discovery', error);
    }

    let textResult: Awaited<
      ReturnType<HybridLanguageProvider['discoverText']>
    > | null = null;
    if (textBranch.status === 'fulfilled') {
      textResult = textBranch.value.result;
      await trace(traceSink, {
        stage: 'text_discovery',
        status: 'completed',
        configuration: {
          provider: this.language.key,
          transcriptIsHypothesis: true,
          coverageAudit: false,
        },
        output: {
          candidates: textResult.candidates,
          diagnostics: textResult.diagnostics,
          replayed: replay !== null,
          stageMetrics: {
            processingMs: textBranch.value.processingMs,
            branchBarrierMs: Date.now() - discoveryStartedAt,
          },
        },
      });
    } else {
      branchErrors.push(textBranch.reason);
      await failure(traceSink, 'text_discovery', textBranch.reason);
    }
    if (
      branchErrors.length > 0 ||
      audioResult === null ||
      textResult === null
    ) {
      throw new AggregateError(
        branchErrors,
        'Hybrid evaluation requires both discovery branches to complete',
      );
    }

    const merged = [...audioCandidates, ...textResult.candidates];
    const episodes = createHybridEvidenceEpisodes(merged);
    await trace(traceSink, {
      stage: 'candidate_merge',
      status: 'completed',
      configuration: {
        operation: 'union_then_episode_grouping',
        groupingRevision: 'source_turn_episode_v2',
        deduplicationOwner: 'application_and_adjudicator',
      },
      output: {
        candidates: merged,
        episodes,
        audioCandidateCount: audioCandidates.length,
        textCandidateCount: textResult.candidates.length,
      },
    });

    const adjudicationStartedAt = Date.now();
    let generation: EvaluationProposalGenerationResult;
    try {
      generation = evaluationProposalGenerationResultSchema.parse(
        await this.language.adjudicate({
          session: input,
          transcript,
          episodes,
          options,
          maximumConcurrency: this.maximumAdjudicationConcurrency,
        }),
      );
    } catch (error) {
      await failure(traceSink, 'linguistic_adjudication', error);
      throw error;
    }
    await trace(traceSink, {
      stage: 'linguistic_adjudication',
      status: 'completed',
      configuration: {
        provider: this.language.key,
        policy: evaluationPolicy(options.policyKey),
        candidateCombination: 'union',
        groupingRevision: 'source_turn_episode_v2',
        maximumConcurrency: this.maximumAdjudicationConcurrency,
      },
      output: {
        proposals: generation.proposals,
        diagnostics: generation.diagnostics,
        stageMetrics: { processingMs: Date.now() - adjudicationStartedAt },
      },
    });

    const verificationStartedAt = Date.now();
    let proposals = canonicalizeHybridProposals(generation.proposals, episodes);
    const verificationPairs = await mapWithConcurrency(
      proposals.filter(
        ({ requiresAudioVerification }) => requiresAudioVerification,
      ),
      2,
      async (proposal) => ({
        proposal,
        verification: await verifyProposal(
          proposal,
          input,
          transcript,
          learnerAudio,
          this.audioEvidence,
          this.audioVerification,
        ),
      }),
    );
    const audioVerifications = verificationPairs.map(
      ({ verification }) => verification,
    );
    const verificationByProposal = new Map(
      audioVerifications.map((verification) => [
        verification.proposalId,
        verification,
      ]),
    );
    const reassessments = this.language.reassess
      ? await mapWithConcurrency(
          proposals.filter((proposal) =>
            shouldReassess(proposal, verificationByProposal.get(proposal.id)),
          ),
          2,
          async (proposal) => {
            const episode = episodeForProposal(proposal, episodes);
            return {
              proposal,
              result: await this.language.reassess!({
                session: input,
                transcript: episode
                  ? causalTranscriptForEpisode(transcript, episode)
                  : transcript,
                proposal,
                verification: verificationByProposal.get(proposal.id)!,
                options,
              }),
            };
          },
        )
      : [];
    const reassessmentByProposal = new Map(
      reassessments.map(({ proposal, result }) => [proposal.id, result]),
    );
    proposals = proposals.map((proposal) =>
      applyReassessment(proposal, reassessmentByProposal.get(proposal.id)),
    );
    await trace(traceSink, {
      stage: 'audio_verification',
      status: verificationPairs.length > 0 ? 'completed' : 'skipped',
      configuration: {
        provider: this.audioVerification.key,
        maximumConcurrency: 2,
        maximumPassesPerProposal: 1,
      },
      output: {
        verifications: verificationPairs,
        canonicalProposals: proposals.map((proposal) => ({
          episodeId: episodeForProposal(proposal, episodes)?.id ?? null,
          proposal,
        })),
        linguisticReassessments: reassessments.map(({ proposal, result }) => ({
          proposalId: proposal.id,
          ...result,
        })),
        stageMetrics: { processingMs: Date.now() - verificationStartedAt },
      },
    });

    return {
      transcript,
      proposals,
      audioVerifications,
      providerMetadata: {
        strategy: this.key,
        experimental: true,
        learnerReviewEligible: true,
        measurementEligible: false,
        transcriptionProvider: this.transcription.key,
        audioDiscoveryProvider: this.audioDiscovery.key,
        languageProvider: this.language.key,
        audioVerificationProvider: this.audioVerification.key,
        candidateCounts: {
          audio: audioCandidates.length,
          transcript: textResult.candidates.length,
          merged: merged.length,
          episodes: episodes.length,
        },
        maximumAdjudicationConcurrency: this.maximumAdjudicationConcurrency,
      },
    };
  }
}

/**
 * Groups discovery hypotheses by application-owned learner contribution.
 * Audio padding overlap is deliberately ignored: shared source turns, rather
 * than extraction bounds, establish ownership.
 */
export function createHybridEvidenceEpisodes(
  candidates: readonly HybridCandidate[],
): HybridEvidenceEpisode[] {
  const groups: HybridCandidate[][] = [];
  for (const candidate of [...candidates].sort(
    (left, right) =>
      left.startMs - right.startMs || left.id.localeCompare(right.id),
  )) {
    const matching = groups.filter((group) =>
      candidate.turnIds.some((turnId) =>
        group.some(({ turnIds }) => turnIds.includes(turnId)),
      ),
    );
    if (matching.length === 0) {
      groups.push([candidate]);
      continue;
    }
    const target = matching[0]!;
    target.push(candidate, ...matching.slice(1).flat());
    for (const extra of matching.slice(1)) {
      groups.splice(groups.indexOf(extra), 1);
    }
  }
  return groups.map((candidatesInEpisode) => {
    const turnIds = [
      ...new Set(candidatesInEpisode.flatMap(({ turnIds }) => turnIds)),
    ].sort();
    return hybridEvidenceEpisodeSchema.parse({
      id: `learner-episode:${turnIds.join('+')}`,
      turnIds,
      startMs: Math.min(...candidatesInEpisode.map(({ startMs }) => startMs)),
      endMs: Math.max(...candidatesInEpisode.map(({ endMs }) => endMs)),
      candidates: candidatesInEpisode,
    });
  });
}

function canonicalizeHybridProposals(
  proposals: readonly EvaluationProposal[],
  episodes: readonly HybridEvidenceEpisode[],
): EvaluationProposal[] {
  return episodes.flatMap((episode) => {
    const owned = proposals.filter((proposal) =>
      proposal.evidence.some(
        ({ turnId }) => turnId !== null && episode.turnIds.includes(turnId),
      ),
    );
    if (owned.length === 0) return [];
    const issueBearing = owned.filter(
      ({ assessment }) => assessment !== 'acceptable_variant',
    );
    const selected = issueBearing.length > 0 ? issueBearing : [owned[0]!];
    const primary = [...selected].sort(
      (left, right) => right.confidence - left.confidence,
    )[0]!;
    const annotations = new Map<
      string,
      EvaluationProposal['annotations'][number]
    >();
    for (const annotation of selected.flatMap(
      ({ annotations }) => annotations,
    )) {
      const classification = annotation.classification;
      const phenomenon = classification.phenomenon;
      const phenomenonKey =
        phenomenon.status === 'classified'
          ? phenomenon.primaryId
          : phenomenon.status === 'ambiguous'
            ? phenomenon.candidateIds.join('|')
            : 'unclassified';
      const locus = normalizeIssueLocus(
        classification.affectedUnit.surface ??
          classification.repair.observedForm ??
          '',
      );
      const key = `${phenomenonKey}|${locus}`;
      const previous = annotations.get(key);
      if (!previous || annotation.confidence > previous.confidence) {
        annotations.set(key, annotation);
      }
    }
    const evidence = new Map<string, EvaluationProposal['evidence'][number]>();
    for (const item of selected.flatMap(({ evidence }) => evidence)) {
      if (item.turnId === null || !episode.turnIds.includes(item.turnId)) {
        throw new Error(
          `Hybrid proposal escaped its evidence episode ${episode.id}`,
        );
      }
      evidence.set(item.transcriptSegmentId, item);
    }
    const sourceConflict = episodeHasMaterialSourceConflict(episode);
    return [
      evaluationProposalGenerationResultSchema.shape.proposals.element.parse({
        ...primary,
        utterance: primary.utterance,
        annotations: [...annotations.values()],
        evidence: [...evidence.values()],
        assessment: selected.some(
          ({ assessment }) => assessment === 'confirmed_issue',
        )
          ? 'confirmed_issue'
          : selected.some(({ assessment }) => assessment === 'uncertain')
            ? 'uncertain'
            : 'acceptable_variant',
        confidence: Math.max(...selected.map(({ confidence }) => confidence)),
        importance: selected.some(({ importance }) => importance === 'high')
          ? 'high'
          : selected.some(({ importance }) => importance === 'medium')
            ? 'medium'
            : 'low',
        recommendedForReview: selected.some(
          ({ recommendedForReview }) => recommendedForReview,
        ),
        requiresAudioVerification:
          sourceConflict ||
          selected.some(
            ({ requiresAudioVerification }) => requiresAudioVerification,
          ),
      }),
    ];
  });
}

function episodeHasMaterialSourceConflict(episode: HybridEvidenceEpisode) {
  const heard = episode.candidates
    .filter(({ source, heardText }) => source === 'audio' && heardText)
    .map(({ heardText }) => normalizeIssueLocus(heardText!));
  const transcribed = episode.candidates
    .filter(
      ({ source, transcriptExcerpt }) =>
        source === 'transcript' && transcriptExcerpt,
    )
    .map(({ transcriptExcerpt }) => normalizeIssueLocus(transcriptExcerpt!));
  if (heard.length > 0 && transcribed.length === 0) return true;
  return (
    heard.length > 0 &&
    transcribed.length > 0 &&
    !heard.some((audio) => transcribed.includes(audio))
  );
}

function normalizeIssueLocus(value: string) {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function episodeForProposal(
  proposal: EvaluationProposal,
  episodes: readonly HybridEvidenceEpisode[],
) {
  return episodes.find((episode) =>
    proposal.evidence.some(
      ({ turnId }) => turnId !== null && episode.turnIds.includes(turnId),
    ),
  );
}

function causalTranscriptForEpisode(
  transcript: EvaluationTranscript,
  episode: HybridEvidenceEpisode,
): EvaluationTranscript {
  return {
    ...transcript,
    segments: transcript.segments.filter(
      ({ endMs, turnId }) =>
        endMs <= episode.startMs ||
        (turnId !== null && episode.turnIds.includes(turnId)),
    ),
    providerMetadata: {
      ...transcript.providerMetadata,
      causalEpisodeId: episode.id,
      futureContext: false,
    },
  };
}

async function verifyProposal(
  proposal: EvaluationProposal,
  input: SessionEvaluationInput,
  transcript: EvaluationTranscript,
  learnerAudio: SessionEvaluationInput['audioSources'][number] | undefined,
  evidence: EvaluationAudioEvidenceProvider,
  verifier: EvaluationAudioVerificationProvider,
): Promise<AudioVerificationResult> {
  if (!learnerAudio) return missingAudio(proposal);
  const startMs = Math.max(
    0,
    Math.min(...proposal.evidence.map((item) => item.startMs)) - 750,
  );
  const endMs = Math.max(...proposal.evidence.map((item) => item.endMs)) + 750;
  const audio = await evidence.readSpan(learnerAudio, startMs, endMs);
  if (!audio) return missingAudio(proposal);
  const precedingContext = transcript.segments
    .filter(
      (segment) => segment.speaker === 'tutor' && segment.endMs <= startMs,
    )
    .slice(-2)
    .map(({ text }) => `tutor: ${text}`)
    .join('\n');
  return audioVerificationResultSchema.parse(
    await verifier.verify({
      audio,
      proposal,
      primaryLanguage: input.learner.primaryLanguage,
      targetLanguage: input.learner.targetLanguage,
      precedingContext,
    }),
  );
}

function missingAudio(proposal: EvaluationProposal): AudioVerificationResult {
  return {
    proposalId: proposal.id,
    outcome: 'uncertain',
    sourceStatus: 'unavailable',
    acousticSupport: 'unresolved',
    annotationSupport: proposal.annotations.map(({ id }) => ({
      annotationId: id,
      acousticSupport: 'unresolved',
      confidence: 0,
      reason: 'Targeted learner audio is unavailable',
      resolvedUncertaintyReasons: [],
      remainingUncertaintyReasons: ['missing_audio'],
    })),
    verbatimText: null,
    alternatives: [],
    confidence: 0,
    reason: 'Targeted learner audio is unavailable',
    providerMetadata: {},
  };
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

function applyTranscriptOverride(
  transcript: EvaluationTranscript,
  input: SessionEvaluationInput,
  override: EvaluationRunOptions['transcriptOverride'],
): EvaluationTranscript {
  if (!override) return transcript;
  const learners = new Set(
    input.turns
      .filter(({ speaker }) => speaker === 'learner')
      .map(({ id }) => id),
  );
  const replacements = new Map<string, string>();
  for (const segment of override.segments) {
    if (!learners.has(segment.turnId)) {
      throw new Error(
        `Corrected transcript references unknown learner turn ${segment.turnId}`,
      );
    }
    if (replacements.has(segment.turnId)) {
      throw new Error(
        `Corrected transcript repeats learner turn ${segment.turnId}`,
      );
    }
    replacements.set(segment.turnId, segment.text);
  }
  const replacedTurnIds = new Set(replacements.keys());
  const replacementSegments = [...replacements].map(([turnId, text]) => {
    const sourceSegments = transcript.segments.filter(
      (segment) => segment.turnId === turnId,
    );
    const sourceTurn = input.turns.find(({ id }) => id === turnId)!;
    return {
      id: `diagnostic-override:${turnId}`,
      turnId,
      speaker: 'learner' as const,
      startMs:
        sourceSegments.length > 0
          ? Math.min(...sourceSegments.map(({ startMs }) => startMs))
          : sourceTurn.startedAtMs,
      endMs:
        sourceSegments.length > 0
          ? Math.max(...sourceSegments.map(({ endMs }) => endMs))
          : sourceTurn.endedAtMs,
      text,
      confidence: null,
      source: 'golden' as const,
      providerMetadata: {
        diagnosticOverride: true,
        provenance: override.provenance,
        replacedProviderSegmentIds: sourceSegments.map(({ id }) => id),
      },
    };
  });
  return evaluationTranscriptSchema.parse({
    segments: [
      ...transcript.segments.filter(
        ({ turnId }) => turnId === null || !replacedTurnIds.has(turnId),
      ),
      ...replacementSegments,
    ].sort(
      (left, right) =>
        left.startMs - right.startMs || left.id.localeCompare(right.id),
    ),
    providerMetadata: {
      ...transcript.providerMetadata,
      diagnosticOverride: true,
      provenance: override.provenance,
    },
  });
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  operation: (value: T) => Promise<R>,
): Promise<R[]> {
  const output = new Array<R>(values.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (cursor < values.length) {
        const index = cursor++;
        output[index] = await operation(values[index]!);
      }
    }),
  );
  return output;
}

async function trace(
  sink: EvaluationTraceSink | undefined,
  value: Parameters<EvaluationTraceSink['record']>[0],
): Promise<void> {
  if (sink) await sink.record(evaluationStageTraceSchema.parse(value));
}

async function failure(
  sink: EvaluationTraceSink | undefined,
  stage: Parameters<EvaluationTraceSink['record']>[0]['stage'],
  error: unknown,
): Promise<void> {
  await trace(sink, {
    stage,
    status: 'failed',
    configuration: {},
    output: {
      errorType: error instanceof Error ? error.name : 'unknown',
      message: error instanceof Error ? error.message.slice(0, 2_000) : null,
      ...(hasDiagnostics(error) ? { diagnostics: error.diagnostics } : {}),
    },
  });
}

function hasDiagnostics(
  error: unknown,
): error is Error & { diagnostics: Record<string, unknown> } {
  return (
    error instanceof Error &&
    'diagnostics' in error &&
    typeof error.diagnostics === 'object' &&
    error.diagnostics !== null
  );
}
