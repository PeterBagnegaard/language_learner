import { describe, expect, it } from 'vitest';
import { evaluationJobPayload } from './evaluation-job-payload.js';

describe('evaluation outbox payload', () => {
  it('preserves the selected evaluation version and experiment options', () => {
    expect(
      evaluationJobPayload({
        sessionId: '10000000-0000-4000-8000-000000000001',
        evaluationVersion: 2,
        strategyKey: 'realtime_audio_v1',
        purpose: 'diagnostic',
        policyKey: 'communication_first_v1',
        promptOverlay: 'Focus on phrasing.',
      }),
    ).toEqual({
      sessionId: '10000000-0000-4000-8000-000000000001',
      evaluationVersion: 2,
      strategyKey: 'realtime_audio_v1',
      purpose: 'diagnostic',
      policyKey: 'communication_first_v1',
      promptOverlay: 'Focus on phrasing.',
      transcriptOverride: null,
      hybridReplayArtifact: null,
    });
  });

  it('rejects malformed or unsupported jobs', () => {
    expect(() =>
      evaluationJobPayload({
        sessionId: 'not-a-session',
        evaluationVersion: 0,
      }),
    ).toThrow();
  });
});
