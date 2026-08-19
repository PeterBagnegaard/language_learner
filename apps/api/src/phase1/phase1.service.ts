import {
  createLearnerProfile,
  DomainError,
  orderIceCreamEnDe,
  Session,
  snapshotTask,
  type LearnerProfile,
  type RoleplayTask,
  type SessionEvent,
  type Turn,
} from '@language-learner/backend';
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

@Injectable()
export class Phase1Service {
  private readonly users = new Map<string, string>();
  private readonly learners = new Map<string, LearnerProfile>();
  private readonly tasks = new Map<string, RoleplayTask>([
    [orderIceCreamEnDe.id, orderIceCreamEnDe],
  ]);
  private readonly sessions = new Map<string, Session>();

  getLearner(externalSubject: string): LearnerProfile | null {
    return this.learners.get(this.userId(externalSubject)) ?? null;
  }

  updateLearner(
    externalSubject: string,
    patch: Omit<LearnerProfile, 'id' | 'ownerUserId'>,
  ): LearnerProfile {
    const ownerUserId = this.userId(externalSubject);
    const existing = this.learners.get(ownerUserId);
    const profile = createLearnerProfile({
      id: existing?.id ?? randomUUID(),
      ownerUserId,
      ...patch,
    });
    this.learners.set(ownerUserId, profile);
    return profile;
  }

  listTasks(): RoleplayTask[] {
    return [...this.tasks.values()].filter(({ published }) => published);
  }

  getTask(taskId: string): RoleplayTask | null {
    const task = this.tasks.get(taskId);
    return task?.published ? task : null;
  }

  createSession(externalSubject: string, taskId: string) {
    const ownerUserId = this.userId(externalSubject);
    const learner = this.learners.get(ownerUserId);
    if (!learner)
      throw new DomainError('not_found', 'Learner profile not found');
    const task = this.getTask(taskId);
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
      ownerUserId,
      task: snapshotTask(task),
    });
    this.sessions.set(session.snapshot.id, session);
    return session.snapshot;
  }

  getSession(externalSubject: string, sessionId: string) {
    return this.ownedSession(externalSubject, sessionId).snapshot;
  }

  activateSession(externalSubject: string, sessionId: string) {
    const session = this.ownedSession(externalSubject, sessionId);
    session.activate(new Date());
    return session.snapshot;
  }

  addTurn(externalSubject: string, sessionId: string, turn: Turn) {
    const session = this.ownedSession(externalSubject, sessionId);
    session.addTurn(turn);
    return session.snapshot;
  }

  ingestEvent(externalSubject: string, sessionId: string, event: SessionEvent) {
    return this.ownedSession(externalSubject, sessionId).ingestEvent(event);
  }

  endSession(
    externalSubject: string,
    sessionId: string,
    reason: 'natural' | 'learner_exit' | 'time_limit' | 'failure',
  ) {
    const session = this.ownedSession(externalSubject, sessionId);
    session.end(reason, new Date());
    return session.snapshot;
  }

  private userId(externalSubject: string): string {
    const existing = this.users.get(externalSubject);
    if (existing) return existing;
    const id = randomUUID();
    this.users.set(externalSubject, id);
    return id;
  }

  private ownedSession(externalSubject: string, sessionId: string): Session {
    const session = this.sessions.get(sessionId);
    const ownerUserId = this.userId(externalSubject);
    if (!session || session.snapshot.ownerUserId !== ownerUserId) {
      throw new DomainError('not_found', 'Session not found');
    }
    return session;
  }
}
