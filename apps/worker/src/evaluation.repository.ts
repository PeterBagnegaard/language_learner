import {
  adjudicateEvaluation,
  validateEvaluationMode,
  evaluationPolicy,
  evaluationRunOptionsSchema,
  evaluationStageTraceSchema,
  sessionEventSchema,
  type AdjudicatedEvaluation,
  type EvaluationRunStatus,
  type EvaluationRunOptions,
  type EvaluationStageTrace,
  type LearnerProfile,
  type SessionEvaluationInput,
  type TaskSnapshot,
} from '@language-learner/backend';
import {
  evaluations,
  evaluationProposalAnnotations,
  evaluationProposals,
  evaluationStageTraces,
  evaluationTranscriptSegments,
  jobOutbox,
  learners,
  learningObservations,
  mediaReferences,
  sessionEvents,
  sessions,
  type DatabaseConnection,
  turns,
} from '@language-learner/database';
import { and, asc, desc, eq, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';

export type EvaluationClaim =
  | { alreadyCompleted: true; evaluationId: string }
  | {
      alreadyCompleted: false;
      evaluationId: string;
      input: SessionEvaluationInput;
      options: EvaluationRunOptions;
      strategyKey: EvaluationJobPayload['strategyKey'];
      claimToken: string;
    };

export type EvaluationJobPayload = {
  sessionId: string;
  evaluationVersion: number;
  strategyKey:
    | 'transcript_first_v1'
    | 'realtime_audio_v1'
    | 'hybrid_audio_text_v1'
    | 'simple_audio_text_v1'
    | 'written_text_v1';
  purpose: 'learner' | 'diagnostic';
  policyKey?: EvaluationRunOptions['policyKey'] | undefined;
  promptOverlay?: string | null;
  transcriptOverride?: EvaluationRunOptions['transcriptOverride'];
  hybridReplayArtifact?: EvaluationRunOptions['hybridReplayArtifact'];
  simpleReplayArtifact?: EvaluationRunOptions['simpleReplayArtifact'];
};

export class EvaluationRepository {
  constructor(private readonly connection: DatabaseConnection) {}

  async claim(payload: EvaluationJobPayload): Promise<EvaluationClaim> {
    const { publicationEligible, measurementEligible } =
      evaluationEligibility(payload);
    if (
      payload.transcriptOverride != null &&
      (payload.purpose !== 'diagnostic' ||
        payload.strategyKey !== 'hybrid_audio_text_v1')
    ) {
      throw new Error(
        'Corrected transcript overrides require a diagnostic hybrid evaluation',
      );
    }
    if (
      payload.hybridReplayArtifact != null &&
      (payload.purpose !== 'diagnostic' ||
        payload.strategyKey !== 'hybrid_audio_text_v1')
    ) {
      throw new Error(
        'Persisted evidence replay requires a diagnostic hybrid evaluation',
      );
    }
    if (
      payload.simpleReplayArtifact &&
      (payload.purpose !== 'diagnostic' ||
        payload.strategyKey !== 'simple_audio_text_v1')
    )
      throw new Error('Simple replay requires a diagnostic simple evaluation');
    const options = evaluationRunOptionsSchema.parse({
      policyKey: payload.policyKey,
      promptOverlay: payload.promptOverlay,
      transcriptOverride: payload.transcriptOverride,
      hybridReplayArtifact: payload.hybridReplayArtifact,
      simpleReplayArtifact: payload.simpleReplayArtifact,
    });
    const policy = evaluationPolicy(options.policyKey);
    return this.connection.database.transaction(async (transaction) => {
      const [session] = await transaction
        .select()
        .from(sessions)
        .where(eq(sessions.id, payload.sessionId))
        .limit(1)
        .for('update');
      if (!session) throw new Error('Evaluation session not found');
      validateEvaluationMode(session.conversationMode, payload.strategyKey);
      if (
        !['awaiting_evaluation', 'evaluating', 'review_ready'].includes(
          session.status,
        )
      ) {
        throw new Error(
          `Session ${session.id} cannot be evaluated from ${session.status}`,
        );
      }

      const [inserted] = await transaction
        .insert(evaluations)
        .values({
          sessionId: session.id,
          version: payload.evaluationVersion,
          status: 'queued',
          strategyKey: payload.strategyKey,
          purpose: payload.purpose,
          publicationEligible,
          measurementEligible,
          policyKey: policy.key,
          policySnapshot: policy,
          promptOverlay: options.promptOverlay,
        })
        .onConflictDoNothing({
          target: [evaluations.sessionId, evaluations.version],
        })
        .returning();
      const existing = inserted
        ? inserted
        : (
            await transaction
              .select()
              .from(evaluations)
              .where(
                and(
                  eq(evaluations.sessionId, session.id),
                  eq(evaluations.version, payload.evaluationVersion),
                ),
              )
              .limit(1)
          )[0];
      if (!existing) throw new Error('Evaluation run could not be resolved');
      if (
        existing.strategyKey !== payload.strategyKey ||
        existing.purpose !== payload.purpose ||
        existing.publicationEligible !== publicationEligible ||
        existing.measurementEligible !== measurementEligible
      ) {
        throw new Error(
          `Evaluation run snapshot mismatch: stored ${existing.strategyKey}/${existing.purpose}/${existing.publicationEligible}/${existing.measurementEligible}, requested ${payload.strategyKey}/${payload.purpose}/${publicationEligible}/${measurementEligible}`,
        );
      }
      if (existing.status === 'completed') {
        return { alreadyCompleted: true, evaluationId: existing.id };
      }
      const now = new Date();
      if (
        ['transcribing', 'analyzing', 'verifying'].includes(existing.status) &&
        existing.claimExpiresAt !== null &&
        existing.claimExpiresAt > now
      ) {
        // Another worker or the selected-session runner already owns this
        // attempt. The session row lock makes this check race-safe.
        return { alreadyCompleted: true, evaluationId: existing.id };
      }
      const claimToken = randomUUID();
      const claimExpiresAt = new Date(now.getTime() + 30 * 60 * 1_000);
      const previousAttempts = Array.isArray(existing.providerMetadata.attempts)
        ? existing.providerMetadata.attempts
        : [];
      const queueDelayMs = existing.startedAt
        ? null
        : Math.max(0, now.getTime() - existing.createdAt.getTime());
      const retryDelayMs =
        existing.status === 'failed' && existing.completedAt
          ? Math.max(0, now.getTime() - existing.completedAt.getTime())
          : null;
      await transaction
        .update(evaluations)
        .set({
          status: 'transcribing',
          startedAt: existing.startedAt ?? now,
          completedAt: null,
          failureCode: null,
          failureMessage: null,
          claimToken,
          claimExpiresAt,
          providerMetadata: {
            ...existing.providerMetadata,
            attempts: [
              ...previousAttempts,
              {
                attempt: previousAttempts.length + 1,
                claimedAt: now.toISOString(),
                queueDelayMs,
                retryDelayMs,
                leaseDurationMs: 30 * 60 * 1_000,
              },
            ],
          },
        })
        .where(eq(evaluations.id, existing.id));
      if (existing.purpose === 'learner' && session.status !== 'evaluating') {
        await transaction
          .update(sessions)
          .set({ status: 'evaluating', version: session.version + 1 })
          .where(eq(sessions.id, session.id));
      }

      const [learner] = await transaction
        .select()
        .from(learners)
        .where(eq(learners.id, session.learnerId))
        .limit(1);
      if (!learner) throw new Error('Evaluation learner not found');
      const persistedTurns = await transaction
        .select()
        .from(turns)
        .where(eq(turns.sessionId, session.id))
        .orderBy(
          asc(turns.sequence),
          asc(turns.startedAtMs),
          asc(turns.createdAt),
        );
      const persistedEvents = await transaction
        .select()
        .from(sessionEvents)
        .where(eq(sessionEvents.sessionId, session.id))
        .orderBy(asc(sessionEvents.createdAt));
      const audio = await transaction
        .select()
        .from(mediaReferences)
        .where(
          and(
            eq(mediaReferences.sessionId, session.id),
            eq(mediaReferences.status, 'available'),
          ),
        )
        .orderBy(asc(mediaReferences.createdAt));

      if (
        options.hybridReplayArtifact !== null ||
        options.simpleReplayArtifact
      ) {
        const replayIdentity = z
          .object({
            sessionId: z.string().uuid(),
            evidenceIdentityHash: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .parse(options.hybridReplayArtifact ?? options.simpleReplayArtifact);
        const currentIdentity = {
          sessionId: session.id,
          turns: persistedTurns.map((turn) => ({
            id: turn.id,
            speaker: turn.speaker,
            startMs: turn.startedAtMs,
            endMs: turn.endedAtMs,
            audioReferenceId: turn.audioReferenceId,
          })),
          audioSources: audio.map((reference) => ({
            id: reference.id,
            trackKind: reference.trackKind,
            mediaType: reference.mediaType,
            durationMs: reference.durationMs,
            timelineStartMs: reference.timelineStartMs,
          })),
        };
        if (
          replayIdentity.sessionId !== session.id ||
          replayIdentity.evidenceIdentityHash !== stableHash(currentIdentity)
        ) {
          throw new Error(
            'Hybrid replay artifact does not match current session evidence',
          );
        }
      }

      return {
        alreadyCompleted: false,
        evaluationId: existing.id,
        strategyKey:
          existing.strategyKey as EvaluationJobPayload['strategyKey'],
        claimToken,
        options: evaluationRunOptionsSchema.parse({
          policyKey: existing.policyKey,
          promptOverlay: existing.promptOverlay,
          transcriptOverride: payload.transcriptOverride,
          hybridReplayArtifact: payload.hybridReplayArtifact,
          simpleReplayArtifact: payload.simpleReplayArtifact,
        }),
        input: {
          sessionId: session.id,
          ...(session.conversationMode === 'text'
            ? { conversationMode: 'text' as const }
            : {}),
          learner: toLearner(learner),
          task: session.taskSnapshot as TaskSnapshot,
          turns: persistedTurns.map((turn) => ({
            id: turn.id,
            ...(session.conversationMode === 'text'
              ? { sequence: turn.sequence }
              : {}),
            speaker: turn.speaker,
            startedAtMs: turn.startedAtMs,
            endedAtMs: turn.endedAtMs,
            detectedLanguage: turn.detectedLanguage,
            liveTranscript: turn.liveTranscript,
            audioReferenceId: turn.audioReferenceId,
            metadata: turn.metadata,
          })),
          events: persistedEvents.map((event) =>
            sessionEventSchema.parse({
              id: event.clientEventId,
              type: event.type,
              turnId: event.turnId,
              payload: event.payload,
              createdAt: event.createdAt,
            }),
          ),
          audioSources: audio.map((reference) => ({
            id: reference.id,
            trackKind: reference.trackKind,
            mediaType: reference.mediaType,
            durationMs: reference.durationMs,
            timelineStartMs: reference.timelineStartMs,
          })),
        },
      };
    });
  }

  async bindExecutionSnapshot(
    evaluationId: string,
    claimToken: string,
    snapshot: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    await this.connection.database.transaction(async (transaction) => {
      const [run] = await transaction
        .select({ providerMetadata: evaluations.providerMetadata })
        .from(evaluations)
        .where(
          and(
            eq(evaluations.id, evaluationId),
            eq(evaluations.claimToken, claimToken),
          ),
        )
        .limit(1)
        .for('update');
      if (!run) throw new Error('Evaluation run not found');
      const existing = run.providerMetadata.executionSnapshot;
      if (existing !== undefined && !structurallyEqual(existing, snapshot)) {
        throw new Error('Evaluation execution snapshot cannot change on retry');
      }
      if (existing === undefined) {
        await transaction
          .update(evaluations)
          .set({
            providerMetadata: {
              ...run.providerMetadata,
              executionSnapshot: snapshot,
            },
          })
          .where(eq(evaluations.id, evaluationId));
      }
    });
  }

  async recordTrace(
    evaluationId: string,
    claimToken: string,
    rawTrace: EvaluationStageTrace,
  ): Promise<void> {
    const trace = evaluationStageTraceSchema.parse(rawTrace);
    await this.connection.database.transaction(async (transaction) => {
      const [claimed] = await transaction
        .select({ id: evaluations.id })
        .from(evaluations)
        .where(
          and(
            eq(evaluations.id, evaluationId),
            eq(evaluations.claimToken, claimToken),
          ),
        )
        .limit(1);
      if (!claimed) throw new Error('Evaluation claim is no longer active');
      await transaction
        .insert(evaluationStageTraces)
        .values({
          evaluationId,
          stage: trace.stage,
          status: trace.status,
          configuration: trace.configuration,
          output: trace.output,
        })
        .onConflictDoUpdate({
          target: [
            evaluationStageTraces.evaluationId,
            evaluationStageTraces.stage,
          ],
          set: {
            status: trace.status,
            configuration: trace.configuration,
            output: trace.output,
            updatedAt: new Date(),
          },
        });
    });
  }

  async setStatus(
    evaluationId: string,
    claimToken: string,
    status: Extract<EvaluationRunStatus, 'analyzing' | 'verifying'>,
  ): Promise<void> {
    await this.connection.database
      .update(evaluations)
      .set({ status })
      .where(
        and(
          eq(evaluations.id, evaluationId),
          eq(evaluations.claimToken, claimToken),
        ),
      );
  }

  async complete(
    evaluationId: string,
    claimToken: string,
    learnerId: string,
    evaluation: AdjudicatedEvaluation,
    providerMetadata: Record<string, unknown>,
  ): Promise<void> {
    await this.connection.database.transaction(async (transaction) => {
      const [run] = await transaction
        .select()
        .from(evaluations)
        .where(
          and(
            eq(evaluations.id, evaluationId),
            eq(evaluations.claimToken, claimToken),
          ),
        )
        .limit(1)
        .for('update');
      if (!run) throw new Error('Evaluation run not found');
      if (run.status === 'completed') return;

      await transaction
        .delete(learningObservations)
        .where(eq(learningObservations.evaluationId, run.id));
      await transaction
        .delete(evaluationProposals)
        .where(eq(evaluationProposals.evaluationId, run.id));
      await transaction
        .delete(evaluationTranscriptSegments)
        .where(eq(evaluationTranscriptSegments.evaluationId, run.id));

      if (evaluation.transcript.segments.length > 0) {
        await transaction.insert(evaluationTranscriptSegments).values(
          evaluation.transcript.segments.map((segment) => ({
            evaluationId: run.id,
            providerSegmentId: segment.id,
            turnId: segment.turnId,
            speaker: segment.speaker,
            startMs: segment.startMs,
            endMs: segment.endMs,
            transcriptText: segment.text,
            confidence: segment.confidence,
            source: segment.source,
            providerMetadata: segment.providerMetadata,
          })),
        );
      }
      // Window-owned text cannot be split reliably into legacy per-turn caches.
      if (
        run.purpose === 'learner' &&
        run.publicationEligible &&
        evaluation.transcript.providerMetadata.inputScope === 'learner_windows'
      ) {
        await transaction
          .update(turns)
          .set({ evaluationTranscript: null })
          .where(
            and(
              eq(turns.sessionId, run.sessionId),
              eq(turns.speaker, 'learner'),
            ),
          );
      }
      for (const segment of evaluation.transcript.segments) {
        if (
          run.purpose === 'learner' &&
          run.publicationEligible &&
          segment.turnId &&
          segment.speaker === 'learner' &&
          !(
            Array.isArray(segment.providerMetadata.sourceTurnIds) &&
            segment.providerMetadata.sourceTurnIds.length > 1
          )
        ) {
          await transaction
            .update(turns)
            .set({ evaluationTranscript: segment.text })
            .where(
              and(
                eq(turns.id, segment.turnId),
                eq(turns.sessionId, run.sessionId),
              ),
            );
        }
      }

      if (evaluation.proposals.length > 0) {
        await transaction.insert(evaluationProposals).values(
          evaluation.proposals.map((proposal) => ({
            id: proposal.id,
            evaluationId: run.id,
            observationType: proposal.type,
            taxonomyId: proposal.classification.taxonomyId,
            taxonomyVersion: proposal.classification.taxonomyVersion,
            classification: proposal.classification,
            findingKind: proposal.findingKind,
            assessment: proposal.assessment,
            utterance: proposal.utterance,
            intendedMeaning: proposal.intendedMeaning,
            observedForm: proposal.observedForm,
            expectedForm: proposal.expectedForm,
            explanation: proposal.explanation,
            confidence: proposal.confidence,
            importance: proposal.importance,
            recommendedForReview: proposal.recommendedForReview,
            disposition: proposal.disposition,
            dispositionReason: proposal.dispositionReason,
            requiresAudioVerification: proposal.requiresAudioVerification,
            uncertaintyReasons: proposal.uncertaintyReasons,
            evidence: proposal.evidence,
            audioVerification: proposal.audioVerification,
          })),
        );
        await transaction.insert(evaluationProposalAnnotations).values(
          evaluation.proposals.flatMap((proposal) =>
            proposal.annotations.map((annotation, position) => ({
              id: annotation.id,
              proposalId: proposal.id,
              position,
              observationType: annotation.type,
              taxonomyId: annotation.classification.taxonomyId,
              taxonomyVersion: annotation.classification.taxonomyVersion,
              classification: annotation.classification,
              explanation: annotation.explanation,
              confidence: annotation.confidence,
              disposition:
                proposal.annotationAdjudications.find(
                  ({ annotationId }) => annotationId === annotation.id,
                )?.disposition ?? 'uncertain',
              dispositionReason:
                proposal.annotationAdjudications.find(
                  ({ annotationId }) => annotationId === annotation.id,
                )?.dispositionReason ??
                'Annotation decision was unavailable at persistence time',
            })),
          ),
        );
      }
      if (
        run.purpose === 'learner' &&
        run.publicationEligible &&
        evaluation.observations.length > 0
      ) {
        await transaction.insert(learningObservations).values(
          evaluation.observations.map((observation) => {
            if (
              !evaluation.proposals.some(
                ({ id }) => id === observation.sourceProposalId,
              )
            ) {
              throw new Error('Observation source proposal was not persisted');
            }
            return {
              evaluationId: run.id,
              learnerId,
              sourceProposalId: observation.sourceProposalId,
              sourceAnnotationId: observation.sourceAnnotationId ?? null,
              observationType: observation.type,
              taxonomyId: observation.classification.taxonomyId,
              taxonomyVersion: observation.classification.taxonomyVersion,
              classification: observation.classification,
              observedForm: observation.observedForm,
              expectedForm: observation.expectedForm,
              explanation: observation.explanation,
              confidence: observation.confidence,
              importance: observation.importance,
              evidence: [...observation.evidence],
              recommendedForReview: observation.recommendedForReview,
              priorityRank: observation.priorityRank,
            };
          }),
        );
      }

      await transaction
        .update(evaluations)
        .set({
          status: 'completed',
          providerMetadata: {
            ...run.providerMetadata,
            ...providerMetadata,
            transcript: evaluation.transcript.providerMetadata,
            ...(evaluation.writtenFindings !== undefined
              ? { writtenFindings: evaluation.writtenFindings }
              : {}),
            ...(evaluation.simpleFindings !== undefined
              ? { simpleFindings: evaluation.simpleFindings }
              : {}),
            ...(run.purpose === 'diagnostic'
              ? { diagnosticObservations: evaluation.observations }
              : {}),
          },
          failureCode: null,
          failureMessage: null,
          completedAt: new Date(),
          claimToken: null,
          claimExpiresAt: null,
        })
        .where(eq(evaluations.id, run.id));
      const [session] = await transaction
        .select({ version: sessions.version })
        .from(sessions)
        .where(eq(sessions.id, run.sessionId))
        .limit(1)
        .for('update');
      if (!session) throw new Error('Evaluation session disappeared');
      if (run.purpose === 'learner' && run.publicationEligible) {
        await transaction
          .update(sessions)
          .set({ status: 'review_ready', version: session.version + 1 })
          .where(eq(sessions.id, run.sessionId));
      }
    });
  }

  async fail(
    evaluationId: string,
    claimToken: string,
    error: unknown,
  ): Promise<void> {
    await this.connection.database.transaction(async (transaction) => {
      const [run] = await transaction
        .select({
          sessionId: evaluations.sessionId,
          purpose: evaluations.purpose,
        })
        .from(evaluations)
        .where(
          and(
            eq(evaluations.id, evaluationId),
            eq(evaluations.claimToken, claimToken),
          ),
        )
        .limit(1);
      if (!run) return;
      const failure = safeFailure(error);
      await transaction
        .update(evaluations)
        .set({
          status: 'failed',
          failureCode: failure.code,
          failureMessage: failure.message,
          completedAt: new Date(),
          claimToken: null,
          claimExpiresAt: null,
        })
        .where(eq(evaluations.id, evaluationId));
      const [session] = await transaction
        .select({ version: sessions.version, status: sessions.status })
        .from(sessions)
        .where(eq(sessions.id, run.sessionId))
        .limit(1)
        .for('update');
      if (run.purpose === 'learner' && session?.status === 'evaluating') {
        await transaction
          .update(sessions)
          .set({
            status: 'awaiting_evaluation',
            version: session.version + 1,
          })
          .where(eq(sessions.id, run.sessionId));
      }
    });
  }

  async pendingOutbox(limit = 20) {
    return this.connection.database
      .select()
      .from(jobOutbox)
      .where(
        and(
          isNull(jobOutbox.processedAt),
          lte(jobOutbox.availableAt, new Date()),
        ),
      )
      .orderBy(asc(jobOutbox.createdAt))
      .limit(limit);
  }

  async markOutboxProcessed(id: string): Promise<void> {
    await this.connection.database
      .update(jobOutbox)
      .set({ processedAt: new Date() })
      .where(and(eq(jobOutbox.id, id), isNull(jobOutbox.processedAt)));
  }

  async markSessionOutboxProcessed(
    sessionId: string,
    evaluationVersion: number,
  ): Promise<void> {
    await this.connection.database
      .update(jobOutbox)
      .set({ processedAt: new Date() })
      .where(
        and(
          eq(
            jobOutbox.dedupeKey,
            `evaluate_session:${sessionId}:${evaluationVersion}`,
          ),
          isNull(jobOutbox.processedAt),
        ),
      );
  }

  async pendingSessionEvaluationOutbox(
    sessionId: string,
    evaluationVersion: number,
  ) {
    const [job] = await this.connection.database
      .select()
      .from(jobOutbox)
      .where(
        and(
          eq(jobOutbox.jobType, 'evaluate_session'),
          eq(jobOutbox.aggregateId, sessionId),
          eq(
            jobOutbox.dedupeKey,
            `evaluate_session:${sessionId}:${evaluationVersion}`,
          ),
          isNull(jobOutbox.processedAt),
          lte(jobOutbox.availableAt, new Date()),
        ),
      )
      .limit(1);
    return job ?? null;
  }

  async nextVersion(sessionId: string): Promise<number> {
    const [latest] = await this.connection.database
      .select({ version: evaluations.version })
      .from(evaluations)
      .where(eq(evaluations.sessionId, sessionId))
      .orderBy(desc(evaluations.version))
      .limit(1);
    return (latest?.version ?? 0) + 1;
  }
}

export function evaluationEligibility(
  payload: Pick<EvaluationJobPayload, 'purpose' | 'strategyKey'>,
): { publicationEligible: boolean; measurementEligible: boolean } {
  const publicationEligible = payload.purpose === 'learner';
  return {
    publicationEligible,
    measurementEligible:
      publicationEligible && payload.strategyKey === 'transcript_first_v1',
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

export function evaluateStrategyResult(
  result: unknown,
  input: SessionEvaluationInput,
  policyKey: EvaluationRunOptions['policyKey'] = 'balanced_v1',
): AdjudicatedEvaluation {
  return adjudicateEvaluation(result, input, policyKey);
}

function toLearner(row: typeof learners.$inferSelect): LearnerProfile {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    primaryLanguage: row.primaryLanguage,
    targetLanguage: row.targetLanguage,
    approximateLevel: row.approximateLevel,
    tutorSpeechSpeed: row.tutorSpeechSpeed,
    correctionPreference:
      row.correctionPreference as LearnerProfile['correctionPreference'],
  };
}

function safeFailure(error: unknown): { code: string; message: string } {
  if (error instanceof z.ZodError) {
    return {
      code: 'invalid_provider_output',
      message: 'Provider output failed schema validation',
    };
  }
  if (error instanceof Error) {
    return {
      code: error.name.slice(0, 100) || 'evaluation_failed',
      message: error.message.slice(0, 2_000),
    };
  }
  return { code: 'evaluation_failed', message: 'Unknown evaluation failure' };
}

export function structurallyEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => structurallyEqual(value, right[index]))
    );
  }
  if (
    typeof left !== 'object' ||
    left === null ||
    typeof right !== 'object' ||
    right === null
  ) {
    return false;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).sort();
  const rightKeys = Object.keys(rightRecord).sort();
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every(
      (key, index) =>
        key === rightKeys[index] &&
        structurallyEqual(leftRecord[key], rightRecord[key]),
    )
  );
}
