import { orderIceCreamEnDe } from '@language-learner/backend';
import { describe, expect, it } from 'vitest';
import { Phase1Service } from './phase1.service.js';

function configuredService(): Phase1Service {
  const service = new Phase1Service();
  service.updateLearner('clerk-user-1', {
    primaryLanguage: 'en',
    targetLanguage: 'de',
    approximateLevel: 'beginner',
    tutorSpeechSpeed: 'slow',
    correctionPreference: 'balanced',
  });
  return service;
}

describe('Phase1Service', () => {
  it('runs the provider-free task/session/criterion outcome flow', () => {
    const service = configuredService();
    const created = service.createSession('clerk-user-1', orderIceCreamEnDe.id);
    service.activateSession('clerk-user-1', created.id);
    const turnId = '30000000-0000-4000-8000-000000000001';
    service.addTurn('clerk-user-1', created.id, {
      id: turnId,
      speaker: 'learner',
      startedAtMs: 100,
      endedAtMs: 1500,
      detectedLanguage: 'de',
      liveTranscript: 'Eine kleine Kugel Schokolade, bitte.',
      evaluationTranscript: null,
      audioReferenceId: null,
      metadata: {},
    });

    for (const [index, criterion] of orderIceCreamEnDe.criteria.entries()) {
      const result = service.ingestEvent('clerk-user-1', created.id, {
        id: `40000000-0000-4000-8000-00000000000${index}`,
        type: 'task_criterion_completed',
        turnId,
        payload: {
          criterionId: criterion.id,
          evidenceTurnIds: [turnId],
          confidence: 0.9,
        },
        createdAt: new Date(),
      });
      expect(result.inserted).toBe(true);
    }

    const ended = service.endSession('clerk-user-1', created.id, 'natural');
    expect(ended.status).toBe('awaiting_evaluation');
    expect(ended.taskOutcome).toBe('completed');
  });

  it('does not expose a session to another authenticated subject', () => {
    const service = configuredService();
    const session = service.createSession('clerk-user-1', orderIceCreamEnDe.id);
    expect(() => service.getSession('clerk-user-2', session.id)).toThrow(
      /Session not found/,
    );
  });

  it('requires a learner profile and matching generic language pair', () => {
    const service = new Phase1Service();
    expect(() =>
      service.createSession('clerk-user-1', orderIceCreamEnDe.id),
    ).toThrow(/Learner profile not found/);

    service.updateLearner('clerk-user-1', {
      primaryLanguage: 'fr',
      targetLanguage: 'de',
      approximateLevel: 'beginner',
      tutorSpeechSpeed: 'normal',
      correctionPreference: 'minimal',
    });
    expect(() =>
      service.createSession('clerk-user-1', orderIceCreamEnDe.id),
    ).toThrow(/language pair/);
  });
});
