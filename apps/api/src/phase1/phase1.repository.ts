import {
  DomainError,
  Session,
  evaluationPolicy,
  sessionEventSchema,
  type LearnerProfile,
  type RoleplayTask,
  type SessionEvent,
  type SessionState,
  type TaskSnapshot,
  type Turn,
} from '@language-learner/backend';
import {
  appUsers,
  type Database,
  DatabaseConnection,
  evaluations,
  learners,
  jobOutbox,
  mediaReferences,
  sessionEvents,
  sessions,
  taskCriteria,
  tasks,
  turns,
} from '@language-learner/database';
import { and, asc, desc, eq, isNull, or } from 'drizzle-orm';

export type SessionTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];
type Executor = Database | SessionTransaction;
type EvaluationStrategyKey =
  | 'transcript_first_v1'
  | 'realtime_audio_v1'
  | 'hybrid_audio_text_v1'
  | 'simple_audio_text_v1';

export class Phase1Repository {
  constructor(
    private readonly connection: DatabaseConnection,
    private readonly defaultEvaluationStrategy: EvaluationStrategyKey = 'simple_audio_text_v1',
  ) {}

  async getLearner(externalSubject: string): Promise<LearnerProfile | null> {
    const [row] = await this.connection.database
      .select({
        id: learners.id,
        ownerUserId: learners.ownerUserId,
        primaryLanguage: learners.primaryLanguage,
        targetLanguage: learners.targetLanguage,
        approximateLevel: learners.approximateLevel,
        tutorSpeechSpeed: learners.tutorSpeechSpeed,
        correctionPreference: learners.correctionPreference,
      })
      .from(learners)
      .innerJoin(appUsers, eq(appUsers.id, learners.ownerUserId))
      .where(eq(appUsers.externalSubject, externalSubject))
      .limit(1);
    return row ? this.toLearner(row) : null;
  }

  async upsertLearner(
    externalSubject: string,
    profile: Omit<LearnerProfile, 'id' | 'ownerUserId'>,
  ): Promise<LearnerProfile> {
    return this.connection.database.transaction(async (transaction) => {
      const [user] = await transaction
        .insert(appUsers)
        .values({ externalSubject })
        .onConflictDoUpdate({
          target: appUsers.externalSubject,
          set: { externalSubject },
        })
        .returning({ id: appUsers.id });
      if (!user) throw new Error('Failed to resolve application user');

      const [row] = await transaction
        .insert(learners)
        .values({ ownerUserId: user.id, ...profile })
        .onConflictDoUpdate({
          target: learners.ownerUserId,
          set: { ...profile, updatedAt: new Date() },
        })
        .returning({
          id: learners.id,
          ownerUserId: learners.ownerUserId,
          primaryLanguage: learners.primaryLanguage,
          targetLanguage: learners.targetLanguage,
          approximateLevel: learners.approximateLevel,
          tutorSpeechSpeed: learners.tutorSpeechSpeed,
          correctionPreference: learners.correctionPreference,
        });
      if (!row) throw new Error('Failed to persist learner profile');
      return this.toLearner(row);
    });
  }

  async listTasks(ownerUserId: string | null): Promise<RoleplayTask[]> {
    return this.loadTasks(this.connection.database, ownerUserId);
  }

  async getTask(
    taskId: string,
    ownerUserId: string | null,
  ): Promise<RoleplayTask | null> {
    const loaded = await this.loadTasks(
      this.connection.database,
      ownerUserId,
      taskId,
    );
    return loaded[0] ?? null;
  }

  async getCurrentOwnedTask(taskId: string, ownerUserId: string) {
    const [source] = await this.connection.database
      .select({ stableKey: tasks.stableKey })
      .from(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.ownerUserId, ownerUserId)))
      .limit(1);
    if (!source) return null;
    const [current] = await this.connection.database
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.stableKey, source.stableKey),
          eq(tasks.ownerUserId, ownerUserId),
          eq(tasks.published, true),
        ),
      )
      .orderBy(desc(tasks.version))
      .limit(1);
    return current ? this.getTask(current.id, ownerUserId) : null;
  }

  async insertTask(task: RoleplayTask, ownerUserId: string) {
    return this.connection.database.transaction(async (transaction) => {
      await transaction.insert(tasks).values({
        id: task.id,
        ownerUserId,
        stableKey: `learner:${ownerUserId}:${task.id}`,
        version: task.version,
        type: task.type,
        title: task.title,
        scenario: task.scenario,
        primaryLanguage: task.primaryLanguage,
        targetLanguage: task.targetLanguage,
        approximateLevel: task.approximateLevel,
        learnerRole: task.learnerRole,
        tutorRole: task.tutorRole,
        objective: task.objective,
        targetConcepts: [...task.targetConcepts],
        keywords: task.keywords ?? [],
        published: task.published,
      });
      await transaction.insert(taskCriteria).values(
        task.criteria.map((criterion) => ({
          ...criterion,
          taskId: task.id,
        })),
      );
      return task;
    });
  }

  async insertTaskRevision(
    task: RoleplayTask,
    ownerUserId: string,
    previousTaskId: string,
    expectedVersion: number,
  ) {
    return this.connection.database.transaction(async (transaction) => {
      const [current] = await transaction
        .select({ version: tasks.version, stableKey: tasks.stableKey })
        .from(tasks)
        .where(
          and(
            eq(tasks.id, previousTaskId),
            eq(tasks.ownerUserId, ownerUserId),
            eq(tasks.published, true),
          ),
        )
        .for('update');
      if (!current) throw new DomainError('not_found', 'Task not found');
      if (current.version !== expectedVersion)
        throw new DomainError(
          'conflict',
          'Task changed while it was being edited. Reload and try again.',
        );
      await transaction.insert(tasks).values({
        id: task.id,
        ownerUserId,
        stableKey: current.stableKey,
        version: task.version,
        type: task.type,
        title: task.title,
        scenario: task.scenario,
        primaryLanguage: task.primaryLanguage,
        targetLanguage: task.targetLanguage,
        approximateLevel: task.approximateLevel,
        learnerRole: task.learnerRole,
        tutorRole: task.tutorRole,
        objective: task.objective,
        targetConcepts: [...task.targetConcepts],
        keywords: task.keywords ?? [],
        published: task.published,
      });
      await transaction
        .update(tasks)
        .set({ published: false })
        .where(eq(tasks.id, previousTaskId));
      await transaction.insert(taskCriteria).values(
        task.criteria.map((criterion) => ({
          ...criterion,
          taskId: task.id,
        })),
      );
      return task;
    });
  }

  async insertSession(
    session: SessionState,
    idempotencyKey: string | null,
  ): Promise<Session> {
    return this.connection.database.transaction(async (transaction) => {
      const inserted = await transaction
        .insert(sessions)
        .values({
          id: session.id,
          learnerId: session.learnerId,
          ownerUserId: session.ownerUserId,
          taskId: session.task.id,
          taskSnapshot: session.task,
          conversationMode: session.conversationMode ?? 'speech',
          status: session.status,
          version: session.version,
          idempotencyKey,
          startedAt: session.startedAt,
          endedAt: session.endedAt,
          outcome: session.taskOutcome,
        })
        .onConflictDoNothing()
        .returning({ id: sessions.id });
      if (inserted.length === 1) return Session.restore(session);
      if (!idempotencyKey) {
        throw new DomainError('conflict', 'Session could not be created');
      }

      const existing = await this.loadOwnedSessionByIdempotencyKey(
        transaction,
        session.ownerUserId,
        idempotencyKey,
      );
      if (!existing) {
        throw new DomainError('conflict', 'Session could not be created');
      }
      if (
        existing.snapshot.task.id !== session.task.id ||
        existing.snapshot.conversationMode !==
          (session.conversationMode ?? 'speech')
      )
        throw new DomainError(
          'conflict',
          'Idempotency key was used for another task or conversation mode',
        );
      return existing;
    });
  }

  async getOwnedSession(
    externalSubject: string,
    sessionId: string,
  ): Promise<Session> {
    return this.loadOwnedSession(
      this.connection.database,
      externalSubject,
      sessionId,
      false,
    );
  }

  async listOwnedSessions(externalSubject: string) {
    const rows = await this.connection.database
      .select({
        id: sessions.id,
        taskSnapshot: sessions.taskSnapshot,
        conversationMode: sessions.conversationMode,
        status: sessions.status,
        taskOutcome: sessions.outcome,
        startedAt: sessions.startedAt,
        endedAt: sessions.endedAt,
        createdAt: sessions.createdAt,
      })
      .from(sessions)
      .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
      .where(eq(appUsers.externalSubject, externalSubject))
      .orderBy(desc(sessions.createdAt));

    return rows.map(({ taskSnapshot, ...row }) => ({
      ...row,
      taskTitle: (taskSnapshot as TaskSnapshot).title,
    }));
  }

  async mutateOwnedSession<T>(
    externalSubject: string,
    sessionId: string,
    operation: (
      session: Session,
      transaction: SessionTransaction,
    ) => T | Promise<T>,
    options: { enqueueEvaluation?: boolean } = {},
  ): Promise<T> {
    return this.connection.database.transaction(async (transaction) => {
      const session = await this.loadOwnedSession(
        transaction,
        externalSubject,
        sessionId,
        true,
      );
      const before = session.snapshot;
      const result = await operation(session, transaction);
      const after = session.snapshot;
      if (after.version === before.version) return result;

      const previousTurnIds = new Set(before.turns.map(({ id }) => id));
      const newTurns = after.turns.filter(({ id }) => !previousTurnIds.has(id));
      if (newTurns.length > 0) {
        await transaction.insert(turns).values(
          newTurns.map((turn) => ({
            ...turn,
            sessionId: after.id,
          })),
        );
      }

      const previousEventIds = new Set(before.events.map(({ id }) => id));
      const newEvents = after.events.filter(
        ({ id }) => !previousEventIds.has(id),
      );
      if (newEvents.length > 0) {
        await transaction.insert(sessionEvents).values(
          newEvents.map((event) => ({
            sessionId: after.id,
            clientEventId: event.id,
            turnId: event.turnId,
            type: event.type,
            criterionId:
              event.type === 'task_criterion_completed'
                ? String(event.payload.criterionId)
                : null,
            confidence:
              event.type === 'task_criterion_completed'
                ? Number(event.payload.confidence)
                : null,
            payload: { ...event.payload },
            createdAt: event.createdAt,
          })),
        );
      }

      const updated = await transaction
        .update(sessions)
        .set({
          status: after.status,
          version: after.version,
          startedAt: after.startedAt,
          endedAt: after.endedAt,
          outcome: after.taskOutcome,
        })
        .where(
          and(eq(sessions.id, after.id), eq(sessions.version, before.version)),
        )
        .returning({ id: sessions.id });
      if (updated.length !== 1) {
        throw new DomainError(
          'conflict',
          'Session changed while the command was being processed',
        );
      }

      if (options.enqueueEvaluation && after.status === 'awaiting_evaluation') {
        const strategyKey =
          after.conversationMode === 'text'
            ? 'written_text_v1'
            : this.defaultEvaluationStrategy;
        const policy = evaluationPolicy(
          strategyKey === 'hybrid_audio_text_v1'
            ? 'communication_first_v1'
            : 'balanced_v1',
        );
        const measurementEligible = strategyKey === 'transcript_first_v1';
        await transaction
          .insert(evaluations)
          .values({
            sessionId: after.id,
            version: 1,
            status: 'queued',
            strategyKey,
            purpose: 'learner',
            publicationEligible: true,
            measurementEligible,
            policyKey: policy.key,
            policySnapshot: policy,
            promptOverlay: null,
          })
          .onConflictDoNothing({
            target: [evaluations.sessionId, evaluations.version],
          });
        await transaction
          .update(mediaReferences)
          .set({ status: 'failed', finalizedAt: new Date() })
          .where(
            and(
              eq(mediaReferences.sessionId, after.id),
              eq(mediaReferences.status, 'pending'),
            ),
          );
        await transaction
          .insert(jobOutbox)
          .values({
            jobType: 'evaluate_session',
            aggregateId: after.id,
            dedupeKey: `evaluate_session:${after.id}:1`,
            payload: {
              sessionId: after.id,
              evaluationVersion: 1,
              strategyKey,
              purpose: 'learner',
            },
          })
          .onConflictDoNothing({ target: jobOutbox.dedupeKey });
      }

      return result;
    });
  }

  private async loadTasks(
    executor: Executor,
    ownerUserId: string | null,
    taskId?: string,
  ): Promise<RoleplayTask[]> {
    const visibility = ownerUserId
      ? or(isNull(tasks.ownerUserId), eq(tasks.ownerUserId, ownerUserId))
      : isNull(tasks.ownerUserId);
    const rows = await executor
      .select({ task: tasks, criterion: taskCriteria })
      .from(tasks)
      .leftJoin(taskCriteria, eq(taskCriteria.taskId, tasks.id))
      .where(
        taskId
          ? and(eq(tasks.published, true), visibility, eq(tasks.id, taskId))
          : and(eq(tasks.published, true), visibility),
      )
      .orderBy(desc(tasks.createdAt), asc(taskCriteria.position));
    const grouped = new Map<string, RoleplayTask>();
    for (const { task, criterion } of rows) {
      if (task.type !== 'roleplay') continue;
      let result = grouped.get(task.id);
      if (!result) {
        result = {
          id: task.id,
          version: task.version,
          type: task.type,
          title: task.title,
          scenario: task.scenario,
          primaryLanguage: task.primaryLanguage,
          targetLanguage: task.targetLanguage,
          approximateLevel: task.approximateLevel,
          learnerRole: task.learnerRole,
          tutorRole: task.tutorRole,
          objective: task.objective,
          criteria: [],
          targetConcepts: task.targetConcepts,
          keywords: task.keywords,
          published: task.published,
        };
        grouped.set(task.id, result);
      }
      if (criterion) {
        (result.criteria as Array<(typeof result.criteria)[number]>).push({
          id: criterion.id,
          key: criterion.key,
          description: criterion.description,
          required: criterion.required,
          position: criterion.position,
        });
      }
    }
    return [...grouped.values()];
  }

  private async loadOwnedSession(
    executor: Executor,
    externalSubject: string,
    sessionId: string,
    lock: boolean,
  ): Promise<Session> {
    const query = executor
      .select({ session: sessions })
      .from(sessions)
      .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(appUsers.externalSubject, externalSubject),
        ),
      )
      .limit(1);
    const sessionRows = lock ? await query.for('update') : await query;
    const row = sessionRows[0]?.session;
    if (!row) throw new DomainError('not_found', 'Session not found');

    const persistedTurns = await executor
      .select()
      .from(turns)
      .where(eq(turns.sessionId, row.id))
      .orderBy(
        asc(turns.sequence),
        asc(turns.startedAtMs),
        asc(turns.createdAt),
      );
    const persistedEvents = await executor
      .select()
      .from(sessionEvents)
      .where(eq(sessionEvents.sessionId, row.id))
      .orderBy(asc(sessionEvents.createdAt));
    const mappedTurns: Turn[] = persistedTurns.map((turn) => ({
      id: turn.id,
      sequence: turn.sequence,
      speaker: turn.speaker,
      startedAtMs: turn.startedAtMs,
      endedAtMs: turn.endedAtMs,
      detectedLanguage: turn.detectedLanguage,
      liveTranscript: turn.liveTranscript,
      evaluationTranscript: turn.evaluationTranscript,
      audioReferenceId: turn.audioReferenceId,
      metadata: turn.metadata,
    }));
    const mappedEvents: SessionEvent[] = persistedEvents.map((event) =>
      sessionEventSchema.parse({
        id: event.clientEventId,
        type: event.type,
        turnId: event.turnId,
        payload: event.payload,
        createdAt: event.createdAt,
      }),
    );

    return Session.restore({
      id: row.id,
      learnerId: row.learnerId,
      ownerUserId: row.ownerUserId,
      task: row.taskSnapshot as TaskSnapshot,
      conversationMode: row.conversationMode,
      status: row.status,
      version: row.version,
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      taskOutcome: row.outcome,
      turns: mappedTurns,
      events: mappedEvents,
      completedCriterionIds: new Set(
        persistedEvents
          .filter(
            (event) =>
              event.type === 'task_criterion_completed' && event.criterionId,
          )
          .map((event) => event.criterionId!),
      ),
    });
  }

  private async loadOwnedSessionByIdempotencyKey(
    executor: Executor,
    ownerUserId: string,
    idempotencyKey: string,
  ): Promise<Session | null> {
    const [row] = await executor
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.ownerUserId, ownerUserId),
          eq(sessions.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (!row) return null;

    const [subject] = await executor
      .select({ externalSubject: appUsers.externalSubject })
      .from(appUsers)
      .where(eq(appUsers.id, ownerUserId))
      .limit(1);
    if (!subject) return null;
    return this.loadOwnedSession(
      executor,
      subject.externalSubject,
      row.id,
      false,
    );
  }

  private toLearner(row: {
    id: string;
    ownerUserId: string;
    primaryLanguage: string;
    targetLanguage: string;
    approximateLevel: LearnerProfile['approximateLevel'];
    tutorSpeechSpeed: LearnerProfile['tutorSpeechSpeed'];
    correctionPreference: string;
  }): LearnerProfile {
    return {
      ...row,
      correctionPreference:
        row.correctionPreference as LearnerProfile['correctionPreference'],
    };
  }
}
