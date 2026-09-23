import { describe, expect, it, vi } from 'vitest';
import type { SessionEvaluationInput } from './evaluation.js';
import { RealtimeAudioEvaluationStrategy } from './realtime-audio-strategy.js';

const learnerTurnId = '10000000-0000-4000-8000-000000000001';
const tutorTurnId = '10000000-0000-4000-8000-000000000002';
const sourceId = '20000000-0000-4000-8000-000000000001';

const input: SessionEvaluationInput = {
  sessionId: '30000000-0000-4000-8000-000000000001',
  learner: {
    id: '40000000-0000-4000-8000-000000000001',
    ownerUserId: '50000000-0000-4000-8000-000000000001',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    approximateLevel: 'intermediate',
    tutorSpeechSpeed: 'normal',
    correctionPreference: 'balanced',
  },
  task: {
    id: '60000000-0000-4000-8000-000000000001',
    version: 1,
    type: 'roleplay',
    title: 'Ice cream',
    scenario: 'Order ice cream.',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    learnerRole: 'customer',
    tutorRole: 'vendor',
    objective: 'Buy ice cream',
    criteria: [],
  },
  turns: [
    {
      id: tutorTurnId,
      speaker: 'tutor',
      startedAtMs: 0,
      endedAtMs: 900,
      detectedLanguage: 'de',
      liveTranscript: 'Was möchten Sie?',
      audioReferenceId: null,
      metadata: {},
    },
    {
      id: learnerTurnId,
      speaker: 'learner',
      startedAtMs: 1_000,
      endedAtMs: 3_000,
      detectedLanguage: 'de',
      liveTranscript: 'Ich will Schokolade.',
      audioReferenceId: sourceId,
      metadata: {},
    },
  ],
  events: [],
  audioSources: [
    {
      id: sourceId,
      trackKind: 'learner_audio',
      mediaType: 'audio/wav',
      durationMs: 4_000,
      timelineStartMs: 0,
    },
  ],
};

describe('realtime audio evaluation strategy', () => {
  it('records raw discovery diagnostics without creating learner observations', async () => {
    const readSpan = vi.fn(async () => ({
      sourceId,
      mediaType: 'audio/wav',
      bytes: new Uint8Array([2]),
      startMs: 650,
      endMs: 3_350,
    }));
    const discover = vi.fn(async () => ({
      opportunities: [
        {
          id: '70000000-0000-4000-8000-000000000001',
          turnId: learnerTurnId,
          description: 'The request sounds abrupt for this context.',
          evidenceDescription: 'The learner used a direct want construction.',
          transcriptExcerpt: 'Ich will Schokolade.',
          confidence: 0.8,
          signals: ['wording' as const],
          providerCallId: 'call-1',
        },
      ],
      completed: true,
      completionSummary: 'Inspected one learner turn.',
      diagnostics: { responseCount: 2 },
    }));
    const traces: Array<{ stage: string; output: Record<string, unknown> }> =
      [];
    const strategy = new RealtimeAudioEvaluationStrategy(
      {
        readComplete: async () => ({
          sourceId,
          mediaType: 'audio/wav',
          bytes: new Uint8Array([1]),
          startMs: 0,
          endMs: 4_000,
        }),
        readSpan,
      },
      {
        key: 'fake-transcription',
        transcribe: async () => ({
          segments: [
            {
              id: 'segment-1',
              turnId: learnerTurnId,
              speaker: 'learner',
              startMs: 1_000,
              endMs: 3_000,
              text: 'Ich will Schokolade.',
              confidence: null,
              source: 'audio_transcription',
              providerMetadata: {},
            },
          ],
          providerMetadata: {},
        }),
      },
      { key: 'fake-realtime', discover },
    );

    const result = await strategy.evaluate(input, undefined, {
      record: async (trace) => {
        traces.push(trace);
      },
    });

    expect(readSpan).toHaveBeenCalledWith(input.audioSources[0], 650, 3_350);
    expect(discover).toHaveBeenCalledWith(
      expect.objectContaining({
        session: input,
        learnerSteps: [
          expect.objectContaining({
            turn: input.turns[1],
            evaluationText: 'Ich will Schokolade.',
          }),
        ],
      }),
    );
    expect(result.proposals).toEqual([]);
    expect(result.audioVerifications).toEqual([]);
    expect(
      traces.find(({ stage }) => stage === 'proposal_generation')?.output,
    ).toMatchObject({
      experimental: true,
      persistedAsProposals: false,
      opportunities: [
        expect.objectContaining({
          description: expect.stringContaining('abrupt'),
        }),
      ],
    });
  });

  it('rejects a run that lacks the explicit completion sentinel', async () => {
    const strategy = new RealtimeAudioEvaluationStrategy(
      { readComplete: vi.fn(), readSpan: vi.fn() },
      { key: 'unused', transcribe: vi.fn() },
      {
        key: 'fake-realtime',
        discover: async () => ({
          opportunities: [],
          completed: false,
          completionSummary: null,
          diagnostics: {},
        }),
      },
    );

    await expect(
      strategy.evaluate({ ...input, audioSources: [] }),
    ).rejects.toThrow('finish_evaluation');
  });
});
