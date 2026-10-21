import { describe, expect, it } from 'vitest';
import { orderIceCreamEnDe } from '../task/fixtures.js';
import { snapshotTask } from '../task/task.js';
import type { SessionEvent } from './session-event.js';
import { evaluationRerunStatus, Session } from './session.js';

function activeSession(optionalGoals = false): Session {
  const session = Session.create({
    id: 'session-1',
    learnerId: 'learner-1',
    ownerUserId: 'user-1',
    task: snapshotTask(
      optionalGoals
        ? {
            ...orderIceCreamEnDe,
            criteria: orderIceCreamEnDe.criteria.map((criterion, index) => ({
              ...criterion,
              required: index === 0,
            })),
          }
        : orderIceCreamEnDe,
    ),
  });
  session.activate(new Date('2026-08-19T10:00:00Z'));
  session.addTurn({
    id: 'turn-1',
    speaker: 'learner',
    startedAtMs: 0,
    endedAtMs: 1000,
    detectedLanguage: 'de',
    liveTranscript: 'Eine Kugel Schokolade, bitte.',
    evaluationTranscript: null,
    audioReferenceId: null,
    metadata: {},
  });
  return session;
}

function criterionEvent(
  id: string,
  criterionId: string,
): Extract<SessionEvent, { type: 'task_criterion_completed' }> {
  return {
    id,
    type: 'task_criterion_completed',
    turnId: 'turn-1',
    payload: { criterionId, confidence: 0.95, evidenceTurnIds: ['turn-1'] },
    createdAt: new Date('2026-08-19T10:00:02Z'),
  };
}

describe('Session', () => {
  it('suppresses duplicate event and criterion completion', () => {
    const session = activeSession();
    expect(
      session.ingestEvent(
        criterionEvent('event-1', '20000000-0000-4000-8000-000000000001'),
      ).inserted,
    ).toBe(true);
    expect(
      session.ingestEvent(
        criterionEvent('event-1', '20000000-0000-4000-8000-000000000001'),
      ).inserted,
    ).toBe(false);
    expect(
      session.ingestEvent(
        criterionEvent('event-2', '20000000-0000-4000-8000-000000000001'),
      ).inserted,
    ).toBe(false);
    expect(session.snapshot.events).toHaveLength(1);
  });

  it('computes completed only when every required criterion has evidence', () => {
    const session = activeSession();
    for (const [index, criterion] of orderIceCreamEnDe.criteria.entries()) {
      session.ingestEvent(criterionEvent(`event-${index}`, criterion.id));
    }
    session.end('natural', new Date('2026-08-19T10:05:00Z'));
    expect(session.snapshot.taskOutcome).toBe('completed');
    expect(session.snapshot.status).toBe('awaiting_evaluation');
  });

  it('allows completion when optional criteria are left incomplete', () => {
    const session = activeSession(true);
    session.ingestEvent(
      criterionEvent('event-1', orderIceCreamEnDe.criteria[0]!.id),
    );
    session.end('natural', new Date('2026-08-19T10:05:00Z'));
    expect(session.snapshot.taskOutcome).toBe('completed');
  });

  it('computes a partial outcome when some required criteria have evidence', () => {
    const session = activeSession();
    session.ingestEvent(
      criterionEvent('event-1', '20000000-0000-4000-8000-000000000001'),
    );
    session.end('natural', new Date('2026-08-19T10:05:00Z'));
    expect(session.snapshot.taskOutcome).toBe('partially_completed');
  });

  it('uses explicit exit and time-limit outcomes independently of criteria', () => {
    const abandoned = activeSession();
    abandoned.end('learner_exit', new Date('2026-08-19T10:05:00Z'));
    expect(abandoned.snapshot.taskOutcome).toBe('abandoned');

    const timedOut = activeSession();
    timedOut.end('time_limit', new Date('2026-08-19T10:05:00Z'));
    expect(timedOut.snapshot.taskOutcome).toBe('timed_out');
  });

  it('rejects events outside the active state', () => {
    const session = activeSession();
    session.end('natural', new Date('2026-08-19T10:05:00Z'));
    expect(() =>
      session.ingestEvent(
        criterionEvent('event-1', '20000000-0000-4000-8000-000000000001'),
      ),
    ).toThrow(/Expected session status active/);
  });

  it('rejects criterion evidence that references an unknown turn', () => {
    const session = activeSession();
    expect(() =>
      session.ingestEvent({
        ...criterionEvent('event-1', '20000000-0000-4000-8000-000000000001'),
        payload: {
          criterionId: '20000000-0000-4000-8000-000000000001',
          confidence: 0.95,
          evidenceTurnIds: ['missing-turn'],
        },
      }),
    ).toThrow(/evidence turn does not exist/);
  });
});

describe('evaluation rerun transition', () => {
  it('allows only a completed evaluation to be queued again', () => {
    expect(evaluationRerunStatus('review_ready')).toBe('awaiting_evaluation');
    expect(() => evaluationRerunStatus('active')).toThrow(/review_ready/);
  });
});
