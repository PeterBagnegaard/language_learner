import { DomainError } from '../shared/domain-error.js';
import type { TaskSnapshot } from '../task/task.js';
import type { SessionEvent } from './session-event.js';

export const sessionStatuses = [
  'created',
  'active',
  'ending',
  'awaiting_evaluation',
  'evaluating',
  'review_ready',
  'completed',
  'failed',
] as const;
export type SessionStatus = (typeof sessionStatuses)[number];

export const taskOutcomes = [
  'completed',
  'partially_completed',
  'abandoned',
  'timed_out',
] as const;
export type TaskOutcome = (typeof taskOutcomes)[number];

export type Turn = {
  id: string;
  speaker: 'learner' | 'tutor';
  startedAtMs: number;
  endedAtMs: number;
  detectedLanguage: string | null;
  liveTranscript: string;
  evaluationTranscript: string | null;
  audioReferenceId: string | null;
  sequence?: number | null;
  metadata: Readonly<Record<string, unknown>>;
};

export type ConversationMode = 'speech' | 'text';

export type SessionState = {
  conversationMode?: ConversationMode;
  id: string;
  learnerId: string;
  ownerUserId: string;
  task: TaskSnapshot;
  status: SessionStatus;
  version: number;
  startedAt: Date | null;
  endedAt: Date | null;
  taskOutcome: TaskOutcome | null;
  turns: readonly Turn[];
  events: readonly SessionEvent[];
  completedCriterionIds: ReadonlySet<string>;
};

export type EndReason = 'natural' | 'learner_exit' | 'time_limit' | 'failure';

export function evaluationRerunStatus(
  current: SessionStatus,
): Extract<SessionStatus, 'awaiting_evaluation'> {
  if (current !== 'review_ready') {
    throw new DomainError(
      'invalid_state',
      `Evaluation rerun requires review_ready; received ${current}`,
    );
  }
  return 'awaiting_evaluation';
}

export class Session {
  private constructor(private state: SessionState) {}

  static create(input: {
    id: string;
    learnerId: string;
    ownerUserId: string;
    task: TaskSnapshot;
    conversationMode?: ConversationMode;
  }): Session {
    return new Session({
      ...input,
      conversationMode: input.conversationMode ?? 'speech',
      status: 'created',
      version: 1,
      startedAt: null,
      endedAt: null,
      taskOutcome: null,
      turns: [],
      events: [],
      completedCriterionIds: new Set(),
    });
  }

  static restore(state: SessionState): Session {
    return new Session({
      ...state,
      conversationMode: state.conversationMode ?? 'speech',
      task: {
        ...state.task,
        criteria: state.task.criteria.map((criterion) => ({ ...criterion })),
      },
      turns: state.turns.map((turn) => ({ ...turn })),
      events: state.events.map((event) => ({ ...event })),
      completedCriterionIds: new Set(state.completedCriterionIds),
    });
  }

  get snapshot(): SessionState {
    return {
      ...this.state,
      turns: [...this.state.turns],
      events: [...this.state.events],
      completedCriterionIds: new Set(this.state.completedCriterionIds),
    };
  }

  activate(at: Date): void {
    this.requireStatus('created');
    this.update({ status: 'active', startedAt: at });
  }

  addTurn(turn: Turn): void {
    this.requireStatus('active');
    if (turn.endedAtMs < turn.startedAtMs) {
      throw new DomainError('invalid_command', 'Turn timing is invalid');
    }
    if (this.state.turns.some((existing) => existing.id === turn.id)) return;
    this.update({ turns: [...this.state.turns, { ...turn }] });
  }

  ingestEvent(event: SessionEvent): { inserted: boolean } {
    this.requireStatus('active');
    if (this.state.events.some((existing) => existing.id === event.id)) {
      return { inserted: false };
    }
    if (
      event.turnId &&
      !this.state.turns.some((turn) => turn.id === event.turnId)
    ) {
      throw new DomainError('invalid_command', 'Event turn does not exist');
    }

    if (event.type === 'task_criterion_completed') {
      const criterionId = event.payload.criterionId;
      const confidence = event.payload.confidence;
      if (typeof criterionId !== 'string') {
        throw new DomainError('invalid_command', 'Criterion ID is required');
      }
      if (typeof confidence !== 'number' || confidence < 0 || confidence > 1) {
        throw new DomainError('invalid_command', 'Confidence must be 0..1');
      }
      if (!this.state.task.criteria.some(({ id }) => id === criterionId)) {
        throw new DomainError(
          'invalid_command',
          'Criterion does not belong to the session task',
        );
      }
      this.requireEvidenceTurns(event.payload.evidenceTurnIds);
      if (this.state.completedCriterionIds.has(criterionId)) {
        return { inserted: false };
      }
      const completed = new Set(this.state.completedCriterionIds);
      completed.add(criterionId);
      this.update({
        events: [...this.state.events, event],
        completedCriterionIds: completed,
      });
      return { inserted: true };
    }

    if (event.type === 'task_completion_requested') {
      this.requireEvidenceTurns(event.payload.evidenceTurnIds);
    }

    this.update({ events: [...this.state.events, event] });
    return { inserted: true };
  }

  private requireEvidenceTurns(turnIds: readonly string[]): void {
    const knownTurnIds = new Set(this.state.turns.map(({ id }) => id));
    if (turnIds.some((turnId) => !knownTurnIds.has(turnId))) {
      throw new DomainError(
        'invalid_command',
        'Event evidence turn does not exist',
      );
    }
  }

  end(reason: EndReason, at: Date): void {
    this.requireStatus('active');
    if (reason === 'failure') {
      this.update({ status: 'failed', endedAt: at });
      return;
    }
    this.update({ status: 'ending' });
    const outcome = this.calculateOutcome(reason);
    this.update({
      status: 'awaiting_evaluation',
      endedAt: at,
      taskOutcome: outcome,
    });
  }

  private calculateOutcome(reason: EndReason): TaskOutcome {
    if (reason === 'learner_exit') return 'abandoned';
    if (reason === 'time_limit') return 'timed_out';
    const required = this.state.task.criteria.filter(
      ({ required }) => required,
    );
    const met = required.filter(({ id }) =>
      this.state.completedCriterionIds.has(id),
    ).length;
    return met === required.length
      ? 'completed'
      : met > 0
        ? 'partially_completed'
        : 'abandoned';
  }

  private requireStatus(expected: SessionStatus): void {
    if (this.state.status !== expected) {
      throw new DomainError(
        'invalid_state',
        `Expected session status ${expected}; received ${this.state.status}`,
      );
    }
  }

  private update(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch, version: this.state.version + 1 };
  }
}
