import { describe, expect, it } from 'vitest';
import { orderIceCreamEnDe } from '../task/fixtures.js';
import { snapshotTask } from '../task/task.js';
import {
  buildRealtimeTutorConfiguration,
  realtimeToolCallToSessionEvent,
} from './realtime.js';

const learnerTurn = {
  id: '30000000-0000-4000-8000-000000000001',
  speaker: 'learner' as const,
  startedAtMs: 100,
  endedAtMs: 900,
  detectedLanguage: 'de',
  liveTranscript: 'Eine Kugel Schokolade, bitte.',
  evaluationTranscript: null,
  audioReferenceId: null,
  metadata: {},
};

describe('realtime tutor configuration', () => {
  it('builds task-specific policy and provider-neutral tools', () => {
    const configuration = buildRealtimeTutorConfiguration({
      learner: {
        id: 'learner-1',
        ownerUserId: 'user-1',
        primaryLanguage: 'en',
        targetLanguage: 'de',
        approximateLevel: 'beginner',
        tutorSpeechSpeed: 'slow',
        correctionPreference: 'balanced',
      },
      session: {
        id: 'session-1',
        learnerId: 'learner-1',
        ownerUserId: 'user-1',
        task: snapshotTask(orderIceCreamEnDe),
        status: 'created',
        version: 1,
        startedAt: null,
        endedAt: null,
        taskOutcome: null,
        turns: [],
        events: [],
        completedCriterionIds: new Set(),
      },
    });

    expect(configuration.instructions).toContain('Speak primarily in de');
    expect(configuration.instructions).toContain('Choose a flavour');
    expect(configuration.tools.map(({ name }) => name)).toContain(
      'mark_task_criterion_complete',
    );
    expect(configuration.tools.map(({ name }) => name)).not.toContain(
      'record_learning_candidate',
    );
    expect(configuration.instructions).toContain(
      'Post-session evaluation owns error discovery',
    );
    expect(configuration.instructions).toContain(
      'continuing to choose a payment method after hearing the price counts as responding to the price',
    );
    expect(configuration.instructions).toContain(
      'instead of asking the learner to repeat information solely for bookkeeping',
    );
  });

  it('derives criterion evidence from the latest persisted learner turn', () => {
    const event = realtimeToolCallToSessionEvent({
      clientEventId: '40000000-0000-4000-8000-000000000001',
      name: 'mark_task_criterion_complete',
      arguments: {
        criterionId: orderIceCreamEnDe.criteria[0]!.id,
        confidence: 0.9,
      },
      latestLearnerTurn: learnerTurn,
      createdAt: new Date('2026-08-21T00:00:00Z'),
    });

    expect(event).toMatchObject({
      type: 'task_criterion_completed',
      turnId: learnerTurn.id,
      payload: { evidenceTurnIds: [learnerTurn.id] },
    });
  });

  it('rejects evidence-producing calls before a learner turn is persisted', () => {
    expect(() =>
      realtimeToolCallToSessionEvent({
        clientEventId: '40000000-0000-4000-8000-000000000002',
        name: 'mark_task_criterion_complete',
        arguments: {
          criterionId: orderIceCreamEnDe.criteria[0]!.id,
          confidence: 0.8,
        },
        latestLearnerTurn: null,
        createdAt: new Date(),
      }),
    ).toThrow(/persisted learner turn/);
  });
});
