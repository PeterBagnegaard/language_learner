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

    const task = JSON.parse(configuration.instructions.split('\n\n')[1]!);
    expect(task).not.toHaveProperty('targetLanguage');
    expect(task).not.toHaveProperty('helpLanguage');
    expect(configuration.instructions).toContain('Speak primarily in German.');
    expect(configuration.instructions).toContain(
      'Give brief help in English when asked',
    );
    expect(task.criteria).toEqual(
      orderIceCreamEnDe.criteria.map(({ description, required }, index) => ({
        number: index + 1,
        description,
        required,
      })),
    );
    expect(
      configuration.instructions.split('\n\n')[0]!.split(/\s+/u).length,
    ).toBeLessThan(150);
    expect(configuration.instructions).toContain('Choose a flavour');
    expect(configuration.tools.map(({ name }) => name)).toEqual([
      'mark_task_criterion_complete',
      'complete_task',
    ]);
    expect(configuration.instructions).not.toContain('record it');
    expect(configuration.instructions).not.toContain('Save vocabulary only');
    expect(configuration.tools.map(({ name }) => name)).not.toContain(
      'record_learning_candidate',
    );
    expect(configuration.instructions).toContain(
      'Leave error analysis to post-session evaluation',
    );
  });

  it.each([
    'I walk down the street. I want to know the time and do not have a watch. You are a stranger who knows the time.',
    "You walk down the street and meet a stranger. You want to know the time and don't have a watch / phone to check it yourself.",
  ])(
    'keeps the time-seeking learner distinct from the tutor for %s',
    (scenario) => {
      const configuration = buildRealtimeTutorConfiguration({
        learner: {
          id: 'learner',
          ownerUserId: 'owner',
          primaryLanguage: 'en',
          targetLanguage: 'es',
          approximateLevel: 'beginner',
          tutorSpeechSpeed: 'slow',
          correctionPreference: 'balanced',
        },
        session: {
          id: 'session',
          learnerId: 'learner',
          ownerUserId: 'owner',
          task: {
            ...snapshotTask(orderIceCreamEnDe),
            scenario,
            learnerRole: 'Person not knowing the time',
            tutorRole: 'Stranger who knows the time',
            objective: 'I want to know the time',
          },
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
      const task = JSON.parse(configuration.instructions.split('\n\n')[1]!);
      expect(task.learner).toEqual({
        role: 'Person not knowing the time',
        scenario,
        objective: 'I want to know the time',
      });
      expect(task.tutor).toEqual({ role: 'Stranger who knows the time' });
      expect(configuration.instructions).toContain(
        'Follow the assigned roles if the scenario wording is ambiguous',
      );
      expect(configuration.instructions).not.toContain('Example:');
    },
  );
  it('derives criterion evidence from the latest persisted learner turn', () => {
    const event = realtimeToolCallToSessionEvent({
      clientEventId: '40000000-0000-4000-8000-000000000001',
      name: 'mark_task_criterion_complete',
      arguments: {
        criterionNumber: 1,
        confidence: 0.9,
      },
      criteria: orderIceCreamEnDe.criteria,
      latestLearnerTurn: learnerTurn,
      createdAt: new Date('2026-08-21T00:00:00Z'),
    });

    expect(event).toMatchObject({
      type: 'task_criterion_completed',
      turnId: learnerTurn.id,
      payload: {
        criterionId: orderIceCreamEnDe.criteria[0]!.id,
        evidenceTurnIds: [learnerTurn.id],
      },
    });
  });

  it('rejects evidence-producing calls before a learner turn is persisted', () => {
    expect(() =>
      realtimeToolCallToSessionEvent({
        clientEventId: '40000000-0000-4000-8000-000000000002',
        name: 'mark_task_criterion_complete',
        arguments: {
          criterionNumber: 1,
          confidence: 0.8,
        },
        criteria: orderIceCreamEnDe.criteria,
        latestLearnerTurn: null,
        createdAt: new Date(),
      }),
    ).toThrow(/persisted learner turn/);
  });
  it('resolves numbers against this session snapshot rather than a different task', () => {
    const criteria = [...orderIceCreamEnDe.criteria].reverse();
    const event = realtimeToolCallToSessionEvent({
      clientEventId: 'call',
      name: 'mark_task_criterion_complete',
      arguments: { criterionNumber: 2, confidence: 0.9 },
      criteria,
      latestLearnerTurn: learnerTurn,
      createdAt: new Date(),
    });
    expect(event.payload).toMatchObject({ criterionId: criteria[1]!.id });
    expect(event.payload).not.toHaveProperty('criterionNumber');
  });
  it.each([0, -1, 1.5, 999, '1', 'a599165b-f38c-4fd0-97e5-d5661af35e7a'])(
    'rejects invalid criterion number %s',
    (criterionNumber) => {
      expect(() =>
        realtimeToolCallToSessionEvent({
          clientEventId: 'call',
          name: 'mark_task_criterion_complete',
          arguments: { criterionNumber, confidence: 0.9 },
          criteria: orderIceCreamEnDe.criteria,
          latestLearnerTurn: learnerTurn,
          createdAt: new Date(),
        }),
      ).toThrow();
    },
  );
});
