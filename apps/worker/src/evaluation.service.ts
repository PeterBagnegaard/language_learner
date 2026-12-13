import type { SessionEvaluationStrategy } from '@language-learner/backend';
import { evaluationPolicy } from '@language-learner/backend';
import {
  EvaluationRepository,
  evaluateStrategyResult,
  type EvaluationJobPayload,
} from './evaluation.repository.js';

type EvaluationJobRepository = Pick<
  EvaluationRepository,
  | 'claim'
  | 'bindExecutionSnapshot'
  | 'setStatus'
  | 'complete'
  | 'fail'
  | 'recordTrace'
>;

export class EvaluationJobService {
  constructor(
    private readonly repository: EvaluationJobRepository,
    private readonly strategyFor: (
      key: EvaluationJobPayload['strategyKey'],
    ) => SessionEvaluationStrategy,
  ) {}

  async run(payload: EvaluationJobPayload): Promise<void> {
    const claim = await this.repository.claim(payload);
    if (claim.alreadyCompleted) return;
    const strategy = this.strategyFor(claim.strategyKey);
    try {
      await this.repository.bindExecutionSnapshot(
        claim.evaluationId,
        claim.claimToken,
        {
          strategy: strategy.describe?.(claim.options) ?? {
            strategyKey: strategy.key,
          },
          policyKey: claim.options.policyKey,
          promptOverlay: claim.options.promptOverlay,
          transcriptOverride: claim.options.transcriptOverride,
          ...(claim.options.simpleReplayArtifact
            ? { simpleReplayArtifact: claim.options.simpleReplayArtifact }
            : {}),
          hybridReplayArtifact:
            claim.options.hybridReplayArtifact === null
              ? null
              : {
                  sourceEvaluationId:
                    claim.options.hybridReplayArtifact.sourceEvaluationId,
                  sourceEvaluationVersion:
                    claim.options.hybridReplayArtifact.sourceEvaluationVersion,
                  evidenceIdentityHash:
                    claim.options.hybridReplayArtifact.evidenceIdentityHash,
                  discoveryConfigurationHash:
                    claim.options.hybridReplayArtifact
                      .discoveryConfigurationHash,
                },
          evidenceIdentity: {
            ...(claim.input.conversationMode === 'text'
              ? {
                  conversationMode: 'text',
                  messages: claim.input.turns.map((t) => ({
                    id: t.id,
                    text: t.liveTranscript,
                    sequence: t.sequence,
                  })),
                }
              : {}),
            sessionId: claim.input.sessionId,
            turns: claim.input.turns.map((turn) => ({
              id: turn.id,
              speaker: turn.speaker,
              startMs: turn.startedAtMs,
              endMs: turn.endedAtMs,
              audioReferenceId: turn.audioReferenceId,
            })),
            audioSources: claim.input.audioSources.map((source) => ({
              id: source.id,
              trackKind: source.trackKind,
              mediaType: source.mediaType,
              durationMs: source.durationMs,
              timelineStartMs: source.timelineStartMs,
            })),
          },
        },
      );
      await this.repository.setStatus(
        claim.evaluationId,
        claim.claimToken,
        'analyzing',
      );
      const strategyResult = await strategy.evaluate(
        claim.input,
        claim.options,
        {
          record: (trace) =>
            this.repository.recordTrace(
              claim.evaluationId,
              claim.claimToken,
              trace,
            ),
        },
      );
      await this.repository.setStatus(
        claim.evaluationId,
        claim.claimToken,
        'verifying',
      );
      const evaluation = evaluateStrategyResult(
        strategyResult,
        claim.input,
        claim.options.policyKey,
      );
      if (
        evaluation.simpleFindings === undefined &&
        evaluation.writtenFindings === undefined
      ) {
        await this.repository.recordTrace(
          claim.evaluationId,
          claim.claimToken,
          {
            stage: 'adjudication',
            status: 'completed',
            configuration: {
              proposalConfidenceThreshold: 0.7,
              audioConfidenceThreshold: 0.6,
              writtenOnlyDifferencesRejected: true,
              duplicateIdentity:
                'type + controlled phenomenon selection + normalized observedForm + normalized expectedForm',
            },
            output: {
              proposals: evaluation.proposals.map((proposal) => ({
                id: proposal.id,
                disposition: proposal.disposition,
                dispositionReason: proposal.dispositionReason,
                annotationAdjudications: proposal.annotationAdjudications,
                audioVerification: proposal.audioVerification,
              })),
            },
          },
        );
        const policy = evaluationPolicy(claim.options.policyKey);
        await this.repository.recordTrace(
          claim.evaluationId,
          claim.claimToken,
          {
            stage: 'recommendation_selection',
            status: 'completed',
            configuration: {
              policy,
              ordering: ['importance', 'confidence', 'proposal_id'],
              maximumRecommendations: policy.maximumRecommendations,
            },
            output: {
              observations: evaluation.observations.map((observation) => ({
                sourceProposalId: observation.sourceProposalId,
                recommendedForReview: observation.recommendedForReview,
                priorityRank: observation.priorityRank,
                selectionReason: observation.recommendedForReview
                  ? 'selected'
                  : evaluation.proposals.find(
                        ({ id }) => id === observation.sourceProposalId,
                      )?.recommendedForReview
                    ? 'outside_recommendation_limit'
                    : 'proposal_not_recommended_by_policy',
              })),
            },
          },
        );
      }
      await this.repository.complete(
        claim.evaluationId,
        claim.claimToken,
        claim.input.learner.id,
        evaluation,
        strategyResult.providerMetadata,
      );
    } catch (error) {
      await this.repository.fail(claim.evaluationId, claim.claimToken, error);
      throw error;
    }
  }
}
