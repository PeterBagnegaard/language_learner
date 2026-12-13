import {
  DomainError,
  simpleFindingSchema,
  writtenFindingSchema,
  validateEvaluationMode,
  evaluationPolicy,
  evaluationRunOptionsSchema,
  evaluationRerunStatus,
  hybridCandidateSchema,
  linguisticClassificationV1Schema,
  observationTypes,
  type EvaluationRunOptions,
} from '@language-learner/backend';
import {
  appUsers,
  evaluations,
  evaluationFeedback,
  evaluationProposalAnnotations,
  evaluationProposals,
  evaluationStageTraces,
  evaluationTranscriptSegments,
  jobOutbox,
  learningObservations,
  mediaReferences,
  sessions,
  turns,
  type DatabaseConnection,
} from '@language-learner/database';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { z } from 'zod';

type EvaluationTransaction = Parameters<
  Parameters<DatabaseConnection['database']['transaction']>[0]
>[0];

// Stored drafts may also contain richer diagnostic-only fields such as the
// utterance and intended meaning. This projection deliberately selects only
// the stable learner-observation response fields.
const diagnosticObservationSchema = z.object({
  sourceProposalId: z.string().uuid(),
  sourceAnnotationId: z.string().uuid().nullable().optional(),
  type: z.enum(observationTypes),
  classification: linguisticClassificationV1Schema,
  observedForm: z.string().nullable(),
  expectedForm: z.string().nullable(),
  explanation: z.string(),
  confidence: z.number().min(0).max(1),
  importance: z.enum(['low', 'medium', 'high']),
  evidence: z.array(z.record(z.string(), z.unknown())),
  recommendedForReview: z.boolean(),
  priorityRank: z.number().int().min(1).max(4).nullable(),
});

type StoredAnnotation = {
  annotation: typeof evaluationProposalAnnotations.$inferSelect;
};

function diagnosticObservationResponses(
  providerMetadata: Record<string, unknown>,
  annotations: readonly StoredAnnotation[],
) {
  const stored = providerMetadata.diagnosticObservations;
  if (!Array.isArray(stored)) return [];

  return stored.flatMap((candidate) => {
    const parsed = diagnosticObservationSchema.safeParse(candidate);
    if (!parsed.success) return [];
    const observation = parsed.data;
    return [
      {
        id: observation.sourceAnnotationId ?? observation.sourceProposalId,
        sourceProposalId: observation.sourceProposalId,
        type: observation.type,
        classification: observation.classification,
        annotations: annotations
          .filter(
            ({ annotation }) =>
              annotation.proposalId === observation.sourceProposalId &&
              (observation.sourceAnnotationId == null ||
                annotation.id === observation.sourceAnnotationId),
          )
          .map(({ annotation }) => ({
            id: annotation.id,
            type: annotation.observationType,
            classification: linguisticClassificationV1Schema.parse(
              annotation.classification,
            ),
            explanation: annotation.explanation,
            confidence: annotation.confidence,
            disposition: annotation.disposition as
              | 'accepted'
              | 'rejected'
              | 'uncertain',
            dispositionReason: annotation.dispositionReason,
          })),
        observedForm: observation.observedForm,
        expectedForm: observation.expectedForm,
        explanation: observation.explanation,
        confidence: observation.confidence,
        importance: observation.importance,
        evidence: observation.evidence,
        recommendedForReview: observation.recommendedForReview,
        priorityRank: observation.priorityRank,
      },
    ];
  });
}

export class EvaluationQueryRepository {
  constructor(private readonly connection: DatabaseConnection) {}

  async getLatestOwned(
    externalSubject: string,
    sessionId: string,
    version?: number,
  ) {
    const [owned] = await this.connection.database
      .select({ id: sessions.id, status: sessions.status })
      .from(sessions)
      .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(appUsers.externalSubject, externalSubject),
        ),
      )
      .limit(1);
    if (!owned) throw new DomainError('not_found', 'Session not found');
    const learnerPublicationFilter = and(
      eq(evaluations.sessionId, sessionId),
      eq(evaluations.purpose, 'learner'),
      eq(evaluations.publicationEligible, true),
    );
    const [explicitOrPublished] = await this.connection.database
      .select()
      .from(evaluations)
      .where(
        version === undefined
          ? and(learnerPublicationFilter, eq(evaluations.status, 'completed'))
          : and(
              eq(evaluations.sessionId, sessionId),
              eq(evaluations.version, version),
            ),
      )
      .orderBy(desc(evaluations.version))
      .limit(1);
    const [latestPendingLearner] =
      version === undefined && !explicitOrPublished
        ? await this.connection.database
            .select()
            .from(evaluations)
            .where(learnerPublicationFilter)
            .orderBy(desc(evaluations.version))
            .limit(1)
        : [];
    const run = explicitOrPublished ?? latestPendingLearner;
    if (!run) {
      return { sessionId, sessionStatus: owned.status, evaluation: null };
    }
    const [
      transcript,
      proposals,
      annotations,
      observations,
      stageTraces,
      feedback,
    ] = await Promise.all([
      this.connection.database
        .select()
        .from(evaluationTranscriptSegments)
        .where(eq(evaluationTranscriptSegments.evaluationId, run.id))
        .orderBy(asc(evaluationTranscriptSegments.startMs)),
      this.connection.database
        .select()
        .from(evaluationProposals)
        .where(eq(evaluationProposals.evaluationId, run.id))
        .orderBy(asc(evaluationProposals.createdAt)),
      this.connection.database
        .select({ annotation: evaluationProposalAnnotations })
        .from(evaluationProposalAnnotations)
        .innerJoin(
          evaluationProposals,
          eq(evaluationProposals.id, evaluationProposalAnnotations.proposalId),
        )
        .where(eq(evaluationProposals.evaluationId, run.id))
        .orderBy(
          asc(evaluationProposalAnnotations.proposalId),
          asc(evaluationProposalAnnotations.position),
        ),
      this.connection.database
        .select()
        .from(learningObservations)
        .where(eq(learningObservations.evaluationId, run.id))
        .orderBy(
          asc(learningObservations.priorityRank),
          asc(learningObservations.createdAt),
        ),
      this.connection.database
        .select()
        .from(evaluationStageTraces)
        .where(eq(evaluationStageTraces.evaluationId, run.id))
        .orderBy(asc(evaluationStageTraces.createdAt)),
      this.connection.database
        .select()
        .from(evaluationFeedback)
        .where(eq(evaluationFeedback.evaluationId, run.id))
        .orderBy(asc(evaluationFeedback.createdAt)),
    ]);
    return {
      sessionId,
      sessionStatus: owned.status,
      evaluation: {
        id: run.id,
        version: run.version,
        status: run.status,
        strategyKey: run.strategyKey,
        purpose: run.purpose as 'learner' | 'diagnostic',
        publicationEligible: run.publicationEligible,
        measurementEligible: run.measurementEligible,
        policyKey: run.policyKey as 'balanced_v1' | 'communication_first_v1',
        policySnapshot: run.policySnapshot,
        promptOverlay: run.promptOverlay,
        providerMetadata: run.providerMetadata,
        writtenFindings: z
          .array(writtenFindingSchema)
          .parse(run.providerMetadata.writtenFindings ?? []),
        simpleFindings: z
          .array(simpleFindingSchema)
          .parse(run.providerMetadata.simpleFindings ?? []),
        failureCode: run.failureCode,
        failureMessage: run.failureMessage,
        startedAt: run.startedAt?.toISOString() ?? null,
        completedAt: run.completedAt?.toISOString() ?? null,
        humanReviewStatus: run.humanReviewStatus as
          | 'unreviewed'
          | 'in_review'
          | 'reviewed',
        representative: run.representative,
        humanReviewNote: run.humanReviewNote,
        humanReviewedAt: run.humanReviewedAt?.toISOString() ?? null,
        createdAt: run.createdAt.toISOString(),
        transcript: (run.strategyKey === 'written_text_v1'
          ? transcript.sort(
              (a, b) =>
                Number(a.providerMetadata.sequence ?? 0) -
                Number(b.providerMetadata.sequence ?? 0),
            )
          : transcript
        ).map((segment) => ({
          id: segment.id,
          providerSegmentId: segment.providerSegmentId,
          turnId: segment.turnId,
          speaker: segment.speaker,
          startMs: segment.startMs,
          endMs: segment.endMs,
          text: segment.transcriptText,
          confidence: segment.confidence,
          source: segment.source as
            | 'audio_transcription'
            | 'live_fallback'
            | 'golden'
            | 'written_text',
        })),
        proposals: proposals.flatMap((proposal) =>
          proposal.classification === null
            ? []
            : [
                {
                  id: proposal.id,
                  findingKind:
                    (proposal.findingKind as
                      | 'error'
                      | 'gap'
                      | 'successful_use'
                      | null) ??
                    (proposal.observationType === 'successful_reuse'
                      ? 'successful_use'
                      : 'error'),
                  assessment:
                    (proposal.assessment as
                      | 'confirmed_issue'
                      | 'acceptable_variant'
                      | 'uncertain'
                      | null) ??
                    (proposal.disposition === 'accepted'
                      ? 'confirmed_issue'
                      : 'uncertain'),
                  utterance:
                    proposal.utterance ??
                    proposal.observedForm ??
                    proposal.observationType,
                  intendedMeaning: proposal.intendedMeaning,
                  annotations: annotations
                    .filter(
                      ({ annotation }) => annotation.proposalId === proposal.id,
                    )
                    .map(({ annotation }) => ({
                      id: annotation.id,
                      type: annotation.observationType,
                      classification: linguisticClassificationV1Schema.parse(
                        annotation.classification,
                      ),
                      explanation: annotation.explanation,
                      confidence: annotation.confidence,
                      disposition: annotation.disposition as
                        | 'accepted'
                        | 'rejected'
                        | 'uncertain',
                      dispositionReason: annotation.dispositionReason,
                    })),
                  type: proposal.observationType,
                  classification: linguisticClassificationV1Schema.parse(
                    proposal.classification,
                  ),
                  observedForm: proposal.observedForm,
                  expectedForm: proposal.expectedForm,
                  explanation: proposal.explanation,
                  confidence: proposal.confidence,
                  importance: proposal.importance as 'low' | 'medium' | 'high',
                  disposition: proposal.disposition,
                  dispositionReason: proposal.dispositionReason,
                  requiresAudioVerification: proposal.requiresAudioVerification,
                  uncertaintyReasons: proposal.uncertaintyReasons as Array<
                    | 'live_evaluation_disagreement'
                    | 'low_transcription_confidence'
                    | 'overlapping_speech'
                    | 'self_correction'
                    | 'code_switching'
                    | 'truncated_audio'
                    | 'acoustic_distinction'
                    | 'missing_audio'
                    | 'ambiguous_evidence'
                  >,
                  evidence: proposal.evidence,
                  audioVerification: proposal.audioVerification,
                },
              ],
        ),
        observations:
          run.purpose === 'diagnostic'
            ? diagnosticObservationResponses(run.providerMetadata, annotations)
            : observations.flatMap((observation) =>
                observation.classification === null
                  ? []
                  : [
                      {
                        id: observation.id,
                        sourceProposalId: observation.sourceProposalId,
                        type: observation.observationType,
                        classification: linguisticClassificationV1Schema.parse(
                          observation.classification,
                        ),
                        annotations: annotations
                          .filter(
                            ({ annotation }) =>
                              annotation.proposalId ===
                                observation.sourceProposalId &&
                              (observation.sourceAnnotationId === null ||
                                annotation.id ===
                                  observation.sourceAnnotationId),
                          )
                          .map(({ annotation }) => ({
                            id: annotation.id,
                            type: annotation.observationType,
                            classification:
                              linguisticClassificationV1Schema.parse(
                                annotation.classification,
                              ),
                            explanation: annotation.explanation,
                            confidence: annotation.confidence,
                            disposition: annotation.disposition as
                              | 'accepted'
                              | 'rejected'
                              | 'uncertain',
                            dispositionReason: annotation.dispositionReason,
                          })),
                        observedForm: observation.observedForm,
                        expectedForm: observation.expectedForm,
                        explanation: observation.explanation,
                        confidence: observation.confidence,
                        importance: observation.importance as
                          | 'low'
                          | 'medium'
                          | 'high',
                        evidence: observation.evidence,
                        recommendedForReview: observation.recommendedForReview,
                        priorityRank: observation.priorityRank,
                      },
                    ],
              ),
        stageTraces: stageTraces.map((trace) => ({
          stage: trace.stage as
            | 'transcription'
            | 'evidence_preparation'
            | 'audio_discovery'
            | 'text_discovery'
            | 'candidate_merge'
            | 'linguistic_adjudication'
            | 'proposal_generation'
            | 'audio_verification'
            | 'adjudication'
            | 'recommendation_selection',
          status: trace.status as 'completed' | 'failed' | 'skipped',
          configuration: trace.configuration,
          output: trace.output,
          updatedAt: trace.updatedAt.toISOString(),
        })),
        feedback: feedback.flatMap((item) =>
          item.verdict !== 'missed_error' && item.proposalId === null
            ? []
            : [
                {
                  id: item.id,
                  proposalId: item.proposalId,
                  annotationId: item.annotationId,
                  verdict: item.verdict as
                    | 'useful'
                    | 'correct_but_unimportant'
                    | 'incorrect'
                    | 'missed_error',
                  note: item.note,
                  updatedAt: item.updatedAt.toISOString(),
                },
              ],
        ),
      },
    };
  }

  async listVersionsOwned(externalSubject: string, sessionId: string) {
    const [owned] = await this.connection.database
      .select({ id: sessions.id })
      .from(sessions)
      .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(appUsers.externalSubject, externalSubject),
        ),
      )
      .limit(1);
    if (!owned) throw new DomainError('not_found', 'Session not found');
    const runs = await this.connection.database
      .select()
      .from(evaluations)
      .where(eq(evaluations.sessionId, sessionId))
      .orderBy(desc(evaluations.version));
    return {
      items: runs.map((run) => ({
        id: run.id,
        version: run.version,
        status: run.status,
        policyKey: run.policyKey as 'balanced_v1' | 'communication_first_v1',
        strategyKey: run.strategyKey,
        purpose: run.purpose as 'learner' | 'diagnostic',
        publicationEligible: run.publicationEligible,
        measurementEligible: run.measurementEligible,
        humanReviewStatus: run.humanReviewStatus as
          | 'unreviewed'
          | 'in_review'
          | 'reviewed',
        representative: run.representative,
        createdAt: run.createdAt.toISOString(),
        completedAt: run.completedAt?.toISOString() ?? null,
      })),
    };
  }

  async queueRerun(
    externalSubject: string,
    sessionId: string,
    options: {
      strategyKey:
        | 'transcript_first_v1'
        | 'realtime_audio_v1'
        | 'hybrid_audio_text_v1'
        | 'simple_audio_text_v1'
        | 'written_text_v1';
      policyKey: 'balanced_v1' | 'communication_first_v1';
      promptOverlay: string | null;
      transcriptOverride: EvaluationRunOptions['transcriptOverride'];
      replaySourceVersion: number | null;
    },
  ) {
    return this.connection.database.transaction(async (transaction) => {
      if (
        options.transcriptOverride !== null &&
        options.strategyKey !== 'hybrid_audio_text_v1'
      ) {
        throw new DomainError(
          'invalid_command',
          'Corrected transcript overrides are available only for diagnostic hybrid evaluations',
        );
      }
      if (
        options.replaySourceVersion !== null &&
        options.strategyKey !== 'hybrid_audio_text_v1' &&
        options.strategyKey !== 'simple_audio_text_v1'
      ) {
        throw new DomainError(
          'invalid_command',
          'Persisted evidence replay requires a diagnostic hybrid or simple evaluation',
        );
      }
      if (
        options.strategyKey === 'simple_audio_text_v1' &&
        options.promptOverlay
      )
        throw new DomainError(
          'invalid_command',
          'Simple evaluation uses fixed error-only prompts',
        );
      const [session] = await transaction
        .select({
          status: sessions.status,
          version: sessions.version,
          conversationMode: sessions.conversationMode,
        })
        .from(sessions)
        .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
        .where(
          and(
            eq(sessions.id, sessionId),
            eq(appUsers.externalSubject, externalSubject),
          ),
        )
        .limit(1)
        .for('update');
      if (!session) throw new DomainError('not_found', 'Session not found');
      try {
        validateEvaluationMode(session.conversationMode, options.strategyKey);
      } catch {
        throw new DomainError(
          'invalid_command',
          'Evaluation strategy does not match conversation mode',
        );
      }
      if (options.strategyKey === 'written_text_v1' && options.promptOverlay)
        throw new DomainError(
          'invalid_command',
          'Written evaluation uses fixed prompts',
        );
      const [latest] = await transaction
        .select({ version: evaluations.version })
        .from(evaluations)
        .where(eq(evaluations.sessionId, sessionId))
        .orderBy(desc(evaluations.version))
        .limit(1);
      const evaluationVersion = (latest?.version ?? 0) + 1;
      const dedupeKey = `evaluate_session:${sessionId}:${evaluationVersion}`;
      const [existingOutbox] = await transaction
        .select({ payload: jobOutbox.payload })
        .from(jobOutbox)
        .where(
          and(
            eq(jobOutbox.dedupeKey, dedupeKey),
            isNull(jobOutbox.processedAt),
          ),
        )
        .limit(1);
      const replayArtifact =
        options.replaySourceVersion === null
          ? null
          : await loadEvaluationReplayArtifact(
              transaction,
              sessionId,
              options.replaySourceVersion,
              options.strategyKey,
            );
      const queuedOptions = {
        strategyKey: options.strategyKey,
        policyKey: options.policyKey,
        promptOverlay: options.promptOverlay,
        transcriptOverride: options.transcriptOverride,
        hybridReplayArtifact:
          options.strategyKey === 'hybrid_audio_text_v1'
            ? replayArtifact
            : null,
        simpleReplayArtifact:
          options.strategyKey === 'simple_audio_text_v1'
            ? replayArtifact
            : null,
      };
      let status: 'awaiting_evaluation';
      if (session.status === 'awaiting_evaluation' && existingOutbox) {
        const existingRunOptions = evaluationRunOptionsSchema.parse({
          policyKey: existingOutbox.payload.policyKey,
          promptOverlay: existingOutbox.payload.promptOverlay,
          transcriptOverride: existingOutbox.payload.transcriptOverride,
          hybridReplayArtifact: existingOutbox.payload.hybridReplayArtifact,
          simpleReplayArtifact: existingOutbox.payload.simpleReplayArtifact,
        });
        if (
          existingOutbox.payload.strategyKey !== options.strategyKey ||
          existingRunOptions.policyKey !== options.policyKey ||
          existingRunOptions.promptOverlay !== options.promptOverlay ||
          JSON.stringify(existingRunOptions.transcriptOverride) !==
            JSON.stringify(queuedOptions.transcriptOverride) ||
          JSON.stringify(existingRunOptions.hybridReplayArtifact) !==
            JSON.stringify(queuedOptions.hybridReplayArtifact) ||
          JSON.stringify(existingRunOptions.simpleReplayArtifact ?? null) !==
            JSON.stringify(queuedOptions.simpleReplayArtifact)
        ) {
          throw new DomainError(
            'conflict',
            `Evaluation v${evaluationVersion} is already queued with different experiment options`,
          );
        }
        status = 'awaiting_evaluation';
      } else {
        status = evaluationRerunStatus(session.status);
      }
      const policy = evaluationPolicy(queuedOptions.policyKey);
      await transaction
        .insert(evaluations)
        .values({
          sessionId,
          version: evaluationVersion,
          status: 'queued',
          strategyKey: queuedOptions.strategyKey,
          purpose: 'diagnostic',
          publicationEligible: false,
          measurementEligible: false,
          policyKey: policy.key,
          policySnapshot: policy,
          promptOverlay: queuedOptions.promptOverlay,
        })
        .onConflictDoNothing({
          target: [evaluations.sessionId, evaluations.version],
        });
      await transaction
        .insert(jobOutbox)
        .values({
          jobType: 'evaluate_session',
          aggregateId: sessionId,
          dedupeKey,
          payload: {
            sessionId,
            evaluationVersion,
            purpose: 'diagnostic',
            ...queuedOptions,
          },
        })
        .onConflictDoNothing({ target: jobOutbox.dedupeKey });
      return { sessionId, evaluationVersion, status };
    });
  }

  async saveFeedback(
    externalSubject: string,
    sessionId: string,
    evaluationId: string,
    input: {
      proposalId: string | null;
      annotationId: string | null;
      verdict:
        | 'useful'
        | 'correct_but_unimportant'
        | 'incorrect'
        | 'missed_error';
      note: string | null;
    },
  ) {
    const [owned] = await this.connection.database
      .select({ evaluationId: evaluations.id })
      .from(evaluations)
      .innerJoin(sessions, eq(sessions.id, evaluations.sessionId))
      .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
      .where(
        and(
          eq(evaluations.id, evaluationId),
          eq(evaluations.sessionId, sessionId),
          eq(appUsers.externalSubject, externalSubject),
        ),
      )
      .limit(1);
    if (!owned) throw new DomainError('not_found', 'Evaluation not found');
    if (input.proposalId !== null) {
      const [proposal] = await this.connection.database
        .select({ id: evaluationProposals.id })
        .from(evaluationProposals)
        .where(
          and(
            eq(evaluationProposals.evaluationId, evaluationId),
            eq(evaluationProposals.id, input.proposalId),
          ),
        )
        .limit(1);
      if (!proposal) throw new DomainError('not_found', 'Proposal not found');
      if (input.annotationId !== null) {
        const [annotation] = await this.connection.database
          .select({ id: evaluationProposalAnnotations.id })
          .from(evaluationProposalAnnotations)
          .where(
            and(
              eq(evaluationProposalAnnotations.id, input.annotationId),
              eq(evaluationProposalAnnotations.proposalId, input.proposalId),
            ),
          )
          .limit(1);
        if (!annotation) {
          throw new DomainError('not_found', 'Annotation not found');
        }
      }
    }
    const now = new Date();
    await this.connection.database
      .delete(evaluationFeedback)
      .where(
        input.proposalId === null
          ? and(
              eq(evaluationFeedback.evaluationId, evaluationId),
              isNull(evaluationFeedback.proposalId),
              isNull(evaluationFeedback.annotationId),
            )
          : input.annotationId === null
            ? and(
                eq(evaluationFeedback.evaluationId, evaluationId),
                eq(evaluationFeedback.proposalId, input.proposalId),
                isNull(evaluationFeedback.annotationId),
              )
            : and(
                eq(evaluationFeedback.evaluationId, evaluationId),
                eq(evaluationFeedback.annotationId, input.annotationId),
              ),
      );
    const [saved] = await this.connection.database
      .insert(evaluationFeedback)
      .values({ evaluationId, ...input, updatedAt: now })
      .returning();
    if (!saved) throw new Error('Evaluation feedback was not saved');
    return {
      id: saved.id,
      evaluationId: saved.evaluationId,
      proposalId: saved.proposalId,
      annotationId: saved.annotationId,
      verdict: saved.verdict as typeof input.verdict,
      note: saved.note,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async setHumanReview(
    externalSubject: string,
    sessionId: string,
    evaluationId: string,
    input: {
      status: 'unreviewed' | 'in_review' | 'reviewed';
      representative: boolean;
      note: string | null;
    },
  ) {
    if (input.representative && input.status !== 'reviewed') {
      throw new DomainError(
        'invalid_command',
        'A representative evaluation must be marked reviewed',
      );
    }
    const [owned] = await this.connection.database
      .select({ id: evaluations.id })
      .from(evaluations)
      .innerJoin(sessions, eq(sessions.id, evaluations.sessionId))
      .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
      .where(
        and(
          eq(evaluations.id, evaluationId),
          eq(evaluations.sessionId, sessionId),
          eq(appUsers.externalSubject, externalSubject),
        ),
      )
      .limit(1);
    if (!owned) throw new DomainError('not_found', 'Evaluation not found');
    const now = new Date();
    const [saved] = await this.connection.database
      .update(evaluations)
      .set({
        humanReviewStatus: input.status,
        representative: input.representative,
        humanReviewNote: input.note,
        humanReviewedAt: input.status === 'reviewed' ? now : null,
      })
      .where(eq(evaluations.id, evaluationId))
      .returning();
    if (!saved) throw new Error('Evaluation review status was not saved');
    return {
      evaluationId: saved.id,
      status: saved.humanReviewStatus as typeof input.status,
      representative: saved.representative,
      note: saved.humanReviewNote,
      reviewedAt: saved.humanReviewedAt?.toISOString() ?? null,
    };
  }
}

async function loadEvaluationReplayArtifact(
  transaction: EvaluationTransaction,
  sessionId: string,
  sourceEvaluationVersion: number,
  strategyKey: string = 'hybrid_audio_text_v1',
): Promise<NonNullable<EvaluationRunOptions['hybridReplayArtifact']>> {
  const [source] = await transaction
    .select()
    .from(evaluations)
    .where(
      and(
        eq(evaluations.sessionId, sessionId),
        eq(evaluations.version, sourceEvaluationVersion),
      ),
    )
    .limit(1);
  if (
    !source ||
    source.status !== 'completed' ||
    source.strategyKey !== strategyKey
  ) {
    throw new DomainError(
      'invalid_command',
      'Replay source must be a completed evaluation of the same strategy and session',
    );
  }
  const executionSnapshot = z
    .object({ evidenceIdentity: z.record(z.string(), z.unknown()) })
    .safeParse(source.providerMetadata.executionSnapshot);
  if (!executionSnapshot.success) {
    throw new DomainError(
      'invalid_command',
      'Replay source does not contain a persisted evidence identity',
    );
  }
  const [persistedTurns, persistedMedia, transcript, discoveryTraces] =
    await Promise.all([
      transaction
        .select()
        .from(turns)
        .where(eq(turns.sessionId, sessionId))
        .orderBy(asc(turns.startedAtMs), asc(turns.createdAt)),
      transaction
        .select()
        .from(mediaReferences)
        .where(
          and(
            eq(mediaReferences.sessionId, sessionId),
            eq(mediaReferences.status, 'available'),
          ),
        )
        .orderBy(asc(mediaReferences.createdAt)),
      transaction
        .select()
        .from(evaluationTranscriptSegments)
        .where(eq(evaluationTranscriptSegments.evaluationId, source.id))
        .orderBy(asc(evaluationTranscriptSegments.startMs)),
      transaction
        .select()
        .from(evaluationStageTraces)
        .where(eq(evaluationStageTraces.evaluationId, source.id)),
    ]);
  const currentEvidenceIdentity = {
    sessionId,
    turns: persistedTurns.map((turn) => ({
      id: turn.id,
      speaker: turn.speaker,
      startMs: turn.startedAtMs,
      endMs: turn.endedAtMs,
      audioReferenceId: turn.audioReferenceId,
    })),
    audioSources: persistedMedia.map((media) => ({
      id: media.id,
      trackKind: media.trackKind,
      mediaType: media.mediaType,
      durationMs: media.durationMs,
      timelineStartMs: media.timelineStartMs,
    })),
  };
  const sourceEvidenceHash = stableHash(
    executionSnapshot.data.evidenceIdentity,
  );
  if (sourceEvidenceHash !== stableHash(currentEvidenceIdentity)) {
    throw new DomainError(
      'conflict',
      'Session evidence changed after the replay source was created',
    );
  }
  if (strategyKey === 'simple_audio_text_v1') {
    const artifact = z
      .record(z.string(), z.unknown())
      .parse(source.providerMetadata.simpleReplayArtifact);
    return {
      ...artifact,
      sourceConfiguration: z
        .object({ strategy: z.record(z.string(), z.unknown()) })
        .parse(source.providerMetadata.executionSnapshot).strategy,
      sourceEvaluationId: source.id,
      sourceEvaluationVersion,
      evidenceIdentityHash: sourceEvidenceHash,
    };
  }
  const audioTrace = discoveryTraces.find(
    ({ stage }) => stage === 'audio_discovery',
  );
  const textTrace = discoveryTraces.find(
    ({ stage }) => stage === 'text_discovery',
  );
  if (
    !audioTrace ||
    !textTrace ||
    audioTrace.status !== 'completed' ||
    textTrace.status !== 'completed'
  ) {
    throw new DomainError(
      'invalid_command',
      'Replay source does not contain completed discovery artifacts',
    );
  }
  const candidateOutputSchema = z.object({
    candidates: z.array(hybridCandidateSchema),
  });
  const audioOutput = candidateOutputSchema.safeParse(audioTrace.output);
  const textOutput = candidateOutputSchema.safeParse(textTrace.output);
  if (!audioOutput.success || !textOutput.success || transcript.length === 0) {
    throw new DomainError(
      'invalid_command',
      'Replay source artifacts are incomplete or incompatible',
    );
  }
  return {
    sourceEvaluationId: source.id,
    sourceEvaluationVersion,
    sessionId,
    evidenceIdentityHash: sourceEvidenceHash,
    discoveryConfigurationHash: stableHash({
      audio: audioTrace.configuration,
      text: textTrace.configuration,
    }),
    transcript: {
      segments: transcript.map((segment) => ({
        id: segment.providerSegmentId,
        turnId: segment.turnId,
        speaker: segment.speaker,
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: segment.transcriptText,
        confidence: segment.confidence,
        source: segment.source,
        providerMetadata: segment.providerMetadata,
      })),
      providerMetadata: {
        replayedFromEvaluationId: source.id,
        replayedFromEvaluationVersion: sourceEvaluationVersion,
      },
    },
    audioCandidates: audioOutput.data.candidates,
    textCandidates: textOutput.data.candidates,
  };
}

function stableHash(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex');
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => `${JSON.stringify(key)}:${stableJson(child)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}
