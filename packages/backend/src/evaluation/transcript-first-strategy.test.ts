import { describe, expect, it, vi } from 'vitest';
import type { SessionEvaluationInput } from './evaluation.js';
import { TranscriptFirstEvaluationStrategy } from './transcript-first-strategy.js';
import type { LinguisticClassificationV1 } from './classification.js';

const turnId = '10000000-0000-4000-8000-000000000001';
const sourceId = '20000000-0000-4000-8000-000000000001';
const classification: LinguisticClassificationV1 = {
  taxonomyId: 'linguistic-phenomena-v1',
  taxonomyVersion: 1,
  targetLanguage: 'de',
  phenomenon: {
    status: 'classified',
    primaryId: 'lexis.collocation',
    relatedIds: [],
  },
  affectedUnit: {
    surface: 'Schokolade Eis',
    lemma: null,
    upos: 'NOUN',
    dependencyRelation: null,
    headLemma: null,
  },
  repair: {
    operation: 'substitution',
    observedForm: 'ein Schokolade Eis',
    expectedForms: ['ein Schokoladeneis'],
    intendedMeaning: 'chocolate ice cream',
  },
  featureComparisons: [],
  context: {
    governingLemma: null,
    governingRelation: null,
    communicativeFunction: 'request',
    description: null,
  },
  learningTargetIds: [],
  confidence: { existence: 0.8, classification: 0.8 },
  uncertaintyReasons: [],
};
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
    scenario: 'The learner orders from an ice-cream vendor.',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    learnerRole: 'customer',
    tutorRole: 'vendor',
    objective: 'Buy ice cream',
    criteria: [],
  },
  turns: [
    {
      id: turnId,
      speaker: 'learner',
      startedAtMs: 1_000,
      endedAtMs: 3_000,
      detectedLanguage: 'de',
      liveTranscript: 'Ich möchte ein Schokolade Eis.',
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

describe('transcript-first evaluation strategy', () => {
  it('composes transcription, proposals, and targeted verification', async () => {
    const traces: Array<{ stage: string; output: Record<string, unknown> }> =
      [];
    const readSpan = vi.fn(async () => ({
      sourceId,
      mediaType: 'audio/wav',
      bytes: new Uint8Array([2]),
      startMs: 250,
      endMs: 3_750,
    }));
    const strategy = new TranscriptFirstEvaluationStrategy(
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
              turnId,
              speaker: 'learner',
              startMs: 1_000,
              endMs: 3_000,
              text: 'Ich möchte ein Schokolade Eis.',
              confidence: 0.8,
              source: 'audio_transcription',
              providerMetadata: {},
            },
          ],
          providerMetadata: {},
        }),
      },
      {
        key: 'fake-proposals',
        propose: async () => ({
          proposals: [
            {
              id: '70000000-0000-4000-8000-000000000001',
              findingKind: 'error',
              assessment: 'confirmed_issue',
              utterance: 'Ich möchte ein Schokolade Eis.',
              intendedMeaning: 'I would like a chocolate ice cream.',
              annotations: [
                {
                  id: '71000000-0000-4000-8000-000000000001',
                  type: 'grammar',
                  classification,
                  explanation: 'Use the compound noun.',
                  confidence: 0.8,
                },
              ],
              type: 'grammar',
              classification,
              observedForm: 'ein Schokolade Eis',
              expectedForm: 'ein Schokoladeneis',
              explanation: 'Use the compound noun.',
              confidence: 0.8,
              importance: 'high',
              recommendedForReview: true,
              evidence: [
                {
                  transcriptSegmentId: 'segment-1',
                  turnId,
                  startMs: 1_000,
                  endMs: 3_000,
                  transcriptExcerpt: 'ein Schokolade Eis',
                  audioReferenceId: sourceId,
                },
              ],
              uncertaintyReasons: ['live_evaluation_disagreement'],
              requiresAudioVerification: true,
            },
          ],
          diagnostics: {
            initialFindingCount: 1,
            auditedFindingCount: 1,
          },
        }),
      },
      {
        key: 'fake-audio-verification',
        verify: async ({ proposal }) => ({
          proposalId: proposal.id,
          outcome: 'confirmed',
          sourceStatus: 'available' as const,
          acousticSupport: 'supported' as const,
          annotationSupport: [],
          verbatimText: proposal.observedForm,
          alternatives: [],
          confidence: 0.85,
          reason: 'Confirmed by the excerpt.',
          providerMetadata: {},
        }),
      },
    );

    const result = await strategy.evaluate(input, undefined, {
      record: async (trace) => {
        traces.push(trace);
      },
    });
    expect(result.audioVerifications[0]?.outcome).toBe('confirmed');
    expect(readSpan).toHaveBeenCalledWith(input.audioSources[0], 250, 3_750);
    expect(
      traces.find(({ stage }) => stage === 'proposal_generation')?.output,
    ).toMatchObject({
      diagnostics: { initialFindingCount: 1, auditedFindingCount: 1 },
    });
  });

  it('falls back to live transcript but leaves audio-dependent findings uncertain', async () => {
    const strategy = new TranscriptFirstEvaluationStrategy(
      {
        readComplete: vi.fn(),
        readSpan: vi.fn(),
      },
      { key: 'unused', transcribe: vi.fn() },
      {
        key: 'fake-proposals',
        propose: async ({ transcript }) => ({
          proposals: [
            {
              id: '70000000-0000-4000-8000-000000000001',
              findingKind: 'error',
              assessment: 'confirmed_issue',
              utterance: 'Ich möchte ein Schokolade Eis.',
              intendedMeaning: 'I would like a chocolate ice cream.',
              annotations: [
                {
                  id: '71000000-0000-4000-8000-000000000001',
                  type: 'grammar',
                  classification,
                  explanation: 'Use the compound noun.',
                  confidence: 0.8,
                },
              ],
              type: 'grammar',
              classification,
              observedForm: 'ein Schokolade Eis',
              expectedForm: 'ein Schokoladeneis',
              explanation: 'Use the compound noun.',
              confidence: 0.8,
              importance: 'high',
              recommendedForReview: true,
              evidence: [
                {
                  transcriptSegmentId: transcript.segments[0]!.id,
                  turnId,
                  startMs: 1_000,
                  endMs: 3_000,
                  transcriptExcerpt: 'ein Schokolade Eis',
                  audioReferenceId: null,
                },
              ],
              uncertaintyReasons: ['missing_audio'],
              requiresAudioVerification: true,
            },
          ],
          diagnostics: {},
        }),
      },
      { key: 'unused', verify: vi.fn() },
    );

    const result = await strategy.evaluate({ ...input, audioSources: [] });
    expect(result.transcript.segments[0]?.source).toBe('live_fallback');
    expect(result.audioVerifications[0]?.outcome).toBe('uncertain');
  });

  it('performs one linguistic reassessment when audio resolves the only uncertainty', async () => {
    const traces: Array<{ stage: string; output: Record<string, unknown> }> =
      [];
    const proposalId = '70000000-0000-4000-8000-000000000001';
    const annotationId = '71000000-0000-4000-8000-000000000001';
    const proposal = {
      id: proposalId,
      findingKind: 'error' as const,
      assessment: 'uncertain' as const,
      utterance: 'Ich möchte ein Schokolade Eis.',
      intendedMeaning: 'I would like a chocolate ice cream.',
      annotations: [
        {
          id: annotationId,
          type: 'grammar' as const,
          classification,
          explanation: 'Use the compound noun.',
          confidence: 0.7,
        },
      ],
      type: 'grammar' as const,
      classification,
      observedForm: 'ein Schokolade Eis',
      expectedForm: 'ein Schokoladeneis',
      explanation: 'Use the compound noun.',
      confidence: 0.7,
      importance: 'high' as const,
      recommendedForReview: true,
      evidence: [
        {
          transcriptSegmentId: 'segment-1',
          turnId,
          startMs: 1_000,
          endMs: 3_000,
          transcriptExcerpt: 'ein Schokolade Eis',
          audioReferenceId: sourceId,
        },
      ],
      uncertaintyReasons: ['acoustic_distinction' as const],
      requiresAudioVerification: true,
    };
    const reassess = vi.fn(async () => ({
      assessment: 'confirmed_issue' as const,
      confidence: 0.9,
      uncertaintyReasons: [],
      annotationDecisions: [
        {
          annotationId,
          assessment: 'confirmed_issue' as const,
          confidence: 0.9,
          reason: 'The verified spoken form supports the conditional analysis.',
        },
      ],
    }));
    const strategy = new TranscriptFirstEvaluationStrategy(
      {
        readComplete: async () => ({
          sourceId,
          mediaType: 'audio/wav',
          bytes: new Uint8Array([1]),
          startMs: 0,
          endMs: 4_000,
        }),
        readSpan: async () => ({
          sourceId,
          mediaType: 'audio/wav',
          bytes: new Uint8Array([2]),
          startMs: 250,
          endMs: 3_750,
        }),
      },
      {
        key: 'fake-transcription',
        transcribe: async () => ({
          segments: [
            {
              id: 'segment-1',
              turnId,
              speaker: 'learner',
              startMs: 1_000,
              endMs: 3_000,
              text: proposal.utterance,
              confidence: 0.7,
              source: 'audio_transcription',
              providerMetadata: {},
            },
          ],
          providerMetadata: {},
        }),
      },
      {
        key: 'fake-proposals',
        propose: async () => ({ proposals: [proposal], diagnostics: {} }),
        reassess,
      },
      {
        key: 'fake-audio-verification',
        verify: async () => ({
          proposalId,
          outcome: 'confirmed' as const,
          sourceStatus: 'available' as const,
          acousticSupport: 'supported' as const,
          annotationSupport: [
            {
              annotationId,
              acousticSupport: 'supported' as const,
              confidence: 0.95,
              reason: 'The disputed phrase is clearly audible.',
              resolvedUncertaintyReasons: ['acoustic_distinction' as const],
              remainingUncertaintyReasons: [],
            },
          ],
          verbatimText: 'ein Schokolade Eis',
          alternatives: [],
          confidence: 0.95,
          reason: 'The disputed phrase is clearly audible.',
          providerMetadata: {},
        }),
      },
    );

    const result = await strategy.evaluate(input, undefined, {
      record: async (trace) => {
        traces.push(trace);
      },
    });

    expect(reassess).toHaveBeenCalledOnce();
    expect(result.proposals[0]).toMatchObject({
      assessment: 'confirmed_issue',
      uncertaintyReasons: [],
    });
    expect(
      traces.find(({ stage }) => stage === 'audio_verification')?.output,
    ).toMatchObject({
      linguisticReassessments: [
        expect.objectContaining({
          proposalId,
          assessment: 'confirmed_issue',
        }),
      ],
    });
  });
});
