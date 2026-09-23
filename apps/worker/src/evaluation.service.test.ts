import type {
  EvaluationStrategyResult,
  SessionEvaluationInput,
  SessionEvaluationStrategy,
} from '@language-learner/backend';
import { describe, expect, it, vi } from 'vitest';
import { EvaluationJobService } from './evaluation.service.js';

const input: SessionEvaluationInput = {
  sessionId: '10000000-0000-4000-8000-000000000001',
  learner: {
    id: '20000000-0000-4000-8000-000000000001',
    ownerUserId: '30000000-0000-4000-8000-000000000001',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    approximateLevel: 'intermediate',
    tutorSpeechSpeed: 'normal',
    correctionPreference: 'balanced',
  },
  task: {
    id: '40000000-0000-4000-8000-000000000001',
    version: 1,
    type: 'roleplay',
    title: 'Task',
    scenario: 'A short language practice task.',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    learnerRole: 'learner',
    tutorRole: 'tutor',
    objective: 'Speak',
    criteria: [],
  },
  turns: [],
  events: [],
  audioSources: [],
};

const result: EvaluationStrategyResult = {
  transcript: { segments: [], providerMetadata: {} },
  proposals: [],
  audioVerifications: [],
  providerMetadata: { strategy: 'fake' },
};

describe('evaluation job service', () => {
  it('persists one validated strategy result', async () => {
    const repository = {
      claim: vi.fn(async () => ({
        alreadyCompleted: false as const,
        evaluationId: '50000000-0000-4000-8000-000000000001',
        strategyKey: 'transcript_first_v1' as const,
        queueDelayMs: 25,
        claimToken: '60000000-0000-4000-8000-000000000001',
        input,
        options: {
          policyKey: 'balanced_v1' as const,
          promptOverlay: null,
          transcriptOverride: null,
          hybridReplayArtifact: null,
        },
      })),
      setStatus: vi.fn(
        async (_evaluationId: string, _claimToken: string, _status: string) =>
          undefined,
      ),
      bindExecutionSnapshot: vi.fn(async () => undefined),
      complete: vi.fn(async () => undefined),
      fail: vi.fn(async () => undefined),
      recordTrace: vi.fn(async () => undefined),
    };
    const strategy: SessionEvaluationStrategy = {
      key: 'fake',
      evaluate: vi.fn(async () => result),
    };
    await new EvaluationJobService(repository, () => strategy).run({
      sessionId: input.sessionId,
      evaluationVersion: 1,
      strategyKey: 'transcript_first_v1',
      purpose: 'learner',
    });
    expect(repository.setStatus.mock.calls.map((call) => call[2])).toEqual([
      'analyzing',
      'verifying',
    ]);
    expect(repository.complete).toHaveBeenCalledOnce();
    expect(repository.recordTrace).toHaveBeenCalledWith(
      '50000000-0000-4000-8000-000000000001',
      '60000000-0000-4000-8000-000000000001',
      expect.objectContaining({ stage: 'adjudication' }),
    );
    expect(repository.recordTrace).toHaveBeenCalledWith(
      '50000000-0000-4000-8000-000000000001',
      '60000000-0000-4000-8000-000000000001',
      expect.objectContaining({ stage: 'recommendation_selection' }),
    );
    expect(repository.fail).not.toHaveBeenCalled();
  });

  it('records an inspectable failure and rethrows for queue retry', async () => {
    const failure = new Error('provider unavailable');
    const repository = {
      claim: vi.fn(async () => ({
        alreadyCompleted: false as const,
        evaluationId: '50000000-0000-4000-8000-000000000001',
        strategyKey: 'transcript_first_v1' as const,
        queueDelayMs: 25,
        claimToken: '60000000-0000-4000-8000-000000000001',
        input,
        options: {
          policyKey: 'balanced_v1' as const,
          promptOverlay: null,
          transcriptOverride: null,
          hybridReplayArtifact: null,
        },
      })),
      setStatus: vi.fn(
        async (_evaluationId: string, _claimToken: string, _status: string) =>
          undefined,
      ),
      bindExecutionSnapshot: vi.fn(async () => undefined),
      complete: vi.fn(async () => undefined),
      fail: vi.fn(async () => undefined),
      recordTrace: vi.fn(async () => undefined),
    };
    const strategy: SessionEvaluationStrategy = {
      key: 'fake',
      evaluate: vi.fn(async () => {
        throw failure;
      }),
    };
    await expect(
      new EvaluationJobService(repository, () => strategy).run({
        sessionId: input.sessionId,
        evaluationVersion: 1,
        strategyKey: 'transcript_first_v1',
        purpose: 'learner',
      }),
    ).rejects.toBe(failure);
    expect(repository.fail).toHaveBeenCalledWith(
      '50000000-0000-4000-8000-000000000001',
      '60000000-0000-4000-8000-000000000001',
      failure,
    );
  });
});
