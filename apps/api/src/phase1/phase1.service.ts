import {
  createLearnerProfile,
  DomainError,
  Session,
  snapshotTask,
  validateTask,
  type LearnerProfile,
  type TaskKeyword,
  type SessionEvent,
  type Turn,
} from '@language-learner/backend';
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { taskCriterionInputSchema } from './phase1.contracts.js';
import { Phase1Repository } from './phase1.repository.js';

type TaskCriterionInput = z.infer<typeof taskCriterionInputSchema>;

function mapTaskCriteria(criteria: TaskCriterionInput[]) {
  return criteria.map((criterion, index) => ({
    id: randomUUID(),
    key: `goal_${index + 1}`,
    description:
      typeof criterion === 'string' ? criterion : criterion.description,
    required: typeof criterion === 'string' ? true : criterion.required,
    position: index + 1,
  }));
}

@Injectable()
export class Phase1Service {
  constructor(
    @Inject(Phase1Repository) private readonly repository: Phase1Repository,
  ) {}

  getLearner(externalSubject: string) {
    return this.repository.getLearner(externalSubject);
  }

  async updateLearner(
    externalSubject: string,
    patch: Omit<LearnerProfile, 'id' | 'ownerUserId'>,
  ) {
    const validated = createLearnerProfile({
      id: randomUUID(),
      ownerUserId: randomUUID(),
      ...patch,
    });
    return this.repository.upsertLearner(externalSubject, {
      primaryLanguage: validated.primaryLanguage,
      targetLanguage: validated.targetLanguage,
      approximateLevel: validated.approximateLevel,
      tutorSpeechSpeed: validated.tutorSpeechSpeed,
      correctionPreference: validated.correctionPreference,
    });
  }

  async listTasks(externalSubject: string) {
    const learner = await this.repository.getLearner(externalSubject);
    return this.repository.listTasks(learner?.ownerUserId ?? null);
  }

  async getTask(externalSubject: string, taskId: string) {
    const learner = await this.repository.getLearner(externalSubject);
    return this.repository.getTask(taskId, learner?.ownerUserId ?? null);
  }

  async createTask(
    externalSubject: string,
    input: {
      title: string;
      scenario: string;
      learnerRole: string;
      tutorRole: string;
      objective: string;
      approximateLevel:
        | 'beginner'
        | 'elementary'
        | 'intermediate'
        | 'upper_intermediate'
        | 'advanced';
      criteria: TaskCriterionInput[];
      keywords?: TaskKeyword[] | undefined;
    },
  ) {
    const learner = await this.repository.getLearner(externalSubject);
    if (!learner)
      throw new DomainError('not_found', 'Learner profile not found');
    const taskId = randomUUID();
    const task = validateTask({
      id: taskId,
      version: 1,
      type: 'roleplay',
      title: input.title,
      scenario: input.scenario,
      primaryLanguage: learner.primaryLanguage,
      targetLanguage: learner.targetLanguage,
      approximateLevel: input.approximateLevel,
      learnerRole: input.learnerRole,
      tutorRole: input.tutorRole,
      objective: input.objective,
      criteria: mapTaskCriteria(input.criteria),
      targetConcepts: [],
      keywords: input.keywords ?? [],
      published: true,
    });
    return this.repository.insertTask(task, learner.ownerUserId);
  }

  async updateTask(
    externalSubject: string,
    taskId: string,
    input: {
      version: number;
      title: string;
      scenario: string;
      learnerRole: string;
      tutorRole: string;
      objective: string;
      approximateLevel:
        | 'beginner'
        | 'elementary'
        | 'intermediate'
        | 'upper_intermediate'
        | 'advanced';
      criteria: TaskCriterionInput[];
      keywords?: TaskKeyword[] | undefined;
    },
  ) {
    const learner = await this.repository.getLearner(externalSubject);
    if (!learner) throw new DomainError('not_found', 'Task not found');
    const current = await this.repository.getTask(taskId, learner.ownerUserId);
    if (!current || current.version !== input.version)
      throw new DomainError(
        current ? 'conflict' : 'not_found',
        current
          ? 'Task changed while it was being edited. Reload and try again.'
          : 'Task not found',
      );
    const task = validateTask({
      ...current,
      id: randomUUID(),
      version: input.version + 1,
      title: input.title,
      scenario: input.scenario,
      approximateLevel: input.approximateLevel,
      learnerRole: input.learnerRole,
      tutorRole: input.tutorRole,
      objective: input.objective,
      criteria: mapTaskCriteria(input.criteria),
      keywords: input.keywords ?? [],
    });
    return this.repository.insertTaskRevision(
      task,
      learner.ownerUserId,
      taskId,
      input.version,
    );
  }

  async createSession(
    externalSubject: string,
    taskId: string,
    idempotencyKey: string | null = null,
    conversationMode: 'speech' | 'text' = 'speech',
  ) {
    const learner = await this.repository.getLearner(externalSubject);
    if (!learner)
      throw new DomainError('not_found', 'Learner profile not found');
    const task = await this.repository.getTask(taskId, learner.ownerUserId);
    if (!task) throw new DomainError('not_found', 'Task not found');
    if (
      task.primaryLanguage !== learner.primaryLanguage ||
      task.targetLanguage !== learner.targetLanguage
    ) {
      throw new DomainError(
        'invalid_command',
        'Task language pair does not match learner profile',
      );
    }
    const session = Session.create({
      id: randomUUID(),
      learnerId: learner.id,
      ownerUserId: learner.ownerUserId,
      task: snapshotTask(task),
      conversationMode,
    });
    return (
      await this.repository.insertSession(session.snapshot, idempotencyKey)
    ).snapshot;
  }

  async getSession(externalSubject: string, sessionId: string) {
    return (await this.repository.getOwnedSession(externalSubject, sessionId))
      .snapshot;
  }

  listSessions(externalSubject: string) {
    return this.repository.listOwnedSessions(externalSubject);
  }

  async getTurns(externalSubject: string, sessionId: string) {
    return (await this.getSession(externalSubject, sessionId)).turns;
  }

  async getEvents(externalSubject: string, sessionId: string) {
    return (await this.getSession(externalSubject, sessionId)).events;
  }

  activateSession(externalSubject: string, sessionId: string) {
    return this.repository.mutateOwnedSession(
      externalSubject,
      sessionId,
      (session) => {
        requireSpeech(session);
        session.activate(new Date());
        return session.snapshot;
      },
    );
  }

  addTurn(externalSubject: string, sessionId: string, turn: Turn) {
    return this.repository.mutateOwnedSession(
      externalSubject,
      sessionId,
      (session) => {
        requireSpeech(session);
        session.addTurn(turn);
        return session.snapshot;
      },
    );
  }

  ingestEvent(externalSubject: string, sessionId: string, event: SessionEvent) {
    return this.repository.mutateOwnedSession(
      externalSubject,
      sessionId,
      (session) => {
        requireSpeech(session);
        return session.ingestEvent(event);
      },
    );
  }

  endSession(
    externalSubject: string,
    sessionId: string,
    reason: 'natural' | 'learner_exit' | 'time_limit' | 'failure',
  ) {
    return this.repository.mutateOwnedSession(
      externalSubject,
      sessionId,
      (session) => {
        session.end(reason, new Date());
        return session.snapshot;
      },
      { enqueueEvaluation: true },
    );
  }
}

function requireSpeech(session: Session) {
  if (session.snapshot.conversationMode === 'text')
    throw new DomainError(
      'invalid_command',
      'Use the text conversation endpoints for written sessions',
    );
}
