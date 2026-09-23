import { describe, expect, it, vi } from 'vitest';
import type { SessionEvaluationInput } from './evaluation.js';
import { HybridAudioTextEvaluationStrategy } from './hybrid-evaluation-strategy.js';
import type { LinguisticClassificationV1 } from './classification.js';
import type { EvaluationAudioVerificationProvider } from './transcript-first-strategy.js';

const learnerTurnId = '10000000-0000-4000-8000-000000000001';
const sourceId = '20000000-0000-4000-8000-000000000001';
const classification: LinguisticClassificationV1 = {
  taxonomyId: 'linguistic-phenomena-v1',
  taxonomyVersion: 1,
  targetLanguage: 'de',
  phenomenon: {
    status: 'classified',
    primaryId: 'morphosyntax.agreement',
    relatedIds: [],
  },
  affectedUnit: {
    surface: 'Ein große',
    lemma: null,
    upos: null,
    dependencyRelation: null,
    headLemma: null,
  },
  repair: {
    operation: 'feature_realization',
    observedForm: 'Ein große',
    expectedForms: ['Eine große'],
    intendedMeaning: 'a large portion',
  },
  featureComparisons: [],
  context: {
    governingLemma: null,
    governingRelation: null,
    communicativeFunction: 'request',
    description: null,
  },
  learningTargetIds: [],
  confidence: { existence: 0.9, classification: 0.9 },
  uncertaintyReasons: ['audio_uncertain'],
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
      id: learnerTurnId,
      speaker: 'learner',
      startedAtMs: 1_000,
      endedAtMs: 3_000,
      detectedLanguage: 'de',
      liveTranscript: 'Ein große Portion.',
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

describe('hybrid audio and text evaluation strategy', () => {
  it('runs both discovery branches, unions their candidates, and stays diagnostic', async () => {
    const discoverBlind = vi.fn(async () => ({
      opportunities: [
        {
          id: '70000000-0000-4000-8000-000000000001',
          turnId: learnerTurnId,
          description: 'Possible article agreement issue.',
          evidenceDescription: 'The audio sounds like Ein große.',
          transcriptExcerpt: 'Ein große Portion.',
          confidence: 0.9,
          signals: [],
          providerCallId: 'call-audio',
        },
      ],
      completed: true,
      completionSummary: 'Complete',
      diagnostics: {},
    }));
    const discoverText = vi.fn(async () => ({
      candidates: [
        {
          id: '70000000-0000-4000-8000-000000000002',
          source: 'transcript' as const,
          turnIds: [learnerTurnId],
          startMs: 1_000,
          endMs: 3_000,
          transcriptExcerpt: 'Eine große Portion.',
          heardText: null,
          description: 'Transcript appears acceptable.',
          evidenceDescription: 'The transcript has feminine agreement.',
          confidence: 0.6,
        },
      ],
      diagnostics: {},
    }));
    const adjudicate = vi.fn(async () => ({ proposals: [], diagnostics: {} }));
    const traces: string[] = [];
    const strategy = new HybridAudioTextEvaluationStrategy(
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
          startMs: 650,
          endMs: 3_350,
        }),
      },
      {
        key: 'transcription',
        transcribe: async () => ({
          segments: [
            {
              id: 'evaluation:learner',
              turnId: learnerTurnId,
              speaker: 'learner',
              startMs: 1_000,
              endMs: 3_000,
              text: 'Eine große Portion.',
              confidence: null,
              source: 'audio_transcription',
              providerMetadata: {},
            },
          ],
          providerMetadata: {},
        }),
      },
      { key: 'audio', discoverBlind },
      { key: 'language', discoverText, adjudicate },
      { key: 'verification', verify: vi.fn() },
    );

    const result = await strategy.evaluate(input, undefined, {
      record: async (trace) => void traces.push(trace.stage),
    });

    expect(discoverBlind).toHaveBeenCalledWith(
      expect.objectContaining({ maximumConcurrency: 2 }),
    );
    expect(discoverText).toHaveBeenCalledOnce();
    expect(adjudicate).toHaveBeenCalledWith(
      expect.objectContaining({
        maximumConcurrency: 3,
        episodes: [
          expect.objectContaining({
            id: `learner-episode:${learnerTurnId}`,
            candidates: expect.arrayContaining([
              expect.objectContaining({ source: 'audio' }),
              expect.objectContaining({ source: 'transcript' }),
            ]),
          }),
        ],
      }),
    );
    expect(result.providerMetadata).toMatchObject({
      strategy: 'hybrid_audio_text_v1',
      experimental: true,
      learnerReviewEligible: true,
      measurementEligible: false,
    });
    expect(traces).toEqual([
      'transcription',
      'evidence_preparation',
      'audio_discovery',
      'text_discovery',
      'candidate_merge',
      'linguistic_adjudication',
      'audio_verification',
    ]);
  });

  it('fails instead of silently falling back when either branch fails', async () => {
    const traces: Array<{ stage: string; status: string }> = [];
    const strategy = new HybridAudioTextEvaluationStrategy(
      { readComplete: vi.fn(), readSpan: vi.fn() },
      { key: 'unused', transcribe: vi.fn() },
      {
        key: 'audio',
        discoverBlind: vi.fn(async () => {
          throw new Error('audio branch failed');
        }),
      },
      {
        key: 'language',
        discoverText: vi.fn(async () => ({
          candidates: [],
          diagnostics: { completed: true },
        })),
        adjudicate: vi.fn(),
      },
      { key: 'verification', verify: vi.fn() },
    );
    await expect(
      strategy.evaluate({ ...input, audioSources: [] }, undefined, {
        record: async (trace) => {
          traces.push({ stage: trace.stage, status: trace.status });
        },
      }),
    ).rejects.toThrow('both discovery branches');
    expect(traces).toEqual(
      expect.arrayContaining([
        { stage: 'audio_discovery', status: 'failed' },
        { stage: 'text_discovery', status: 'completed' },
      ]),
    );
  });

  it('replays immutable transcript and discovery artifacts without calling those providers', async () => {
    const transcribe = vi.fn();
    const discoverBlind = vi.fn();
    const discoverText = vi.fn();
    const adjudicate = vi.fn(async () => ({ proposals: [], diagnostics: {} }));
    const strategy = new HybridAudioTextEvaluationStrategy(
      {
        readComplete: vi.fn(),
        readSpan: async () => ({
          sourceId,
          mediaType: 'audio/wav',
          bytes: new Uint8Array([2]),
          startMs: 650,
          endMs: 3_350,
        }),
      },
      { key: 'transcription', transcribe },
      { key: 'audio', discoverBlind },
      { key: 'language', discoverText, adjudicate },
      { key: 'verification', verify: vi.fn() },
    );
    const replayCandidate = {
      id: '70000000-0000-4000-8000-000000000021',
      source: 'audio' as const,
      turnIds: [learnerTurnId],
      startMs: 1_000,
      endMs: 3_000,
      transcriptExcerpt: null,
      heardText: 'Ein große Portion.',
      description: 'Possible agreement issue.',
      evidenceDescription: 'The form is audible.',
      confidence: 0.9,
    };

    await strategy.evaluate(input, {
      policyKey: 'communication_first_v1',
      promptOverlay: null,
      transcriptOverride: null,
      hybridReplayArtifact: {
        sourceEvaluationId: '80000000-0000-4000-8000-000000000001',
        sourceEvaluationVersion: 12,
        sessionId: input.sessionId,
        evidenceIdentityHash: 'a'.repeat(64),
        discoveryConfigurationHash: 'b'.repeat(64),
        transcript: {
          segments: [
            {
              id: 'evaluation:learner',
              turnId: learnerTurnId,
              speaker: 'learner',
              startMs: 1_000,
              endMs: 3_000,
              text: 'Eine große Portion.',
              confidence: null,
              source: 'audio_transcription',
              providerMetadata: {},
            },
          ],
          providerMetadata: {},
        },
        audioCandidates: [replayCandidate],
        textCandidates: [],
      },
    });

    expect(transcribe).not.toHaveBeenCalled();
    expect(discoverBlind).not.toHaveBeenCalled();
    expect(discoverText).not.toHaveBeenCalled();
    expect(adjudicate).toHaveBeenCalledWith(
      expect.objectContaining({
        episodes: [expect.objectContaining({ candidates: [replayCandidate] })],
      }),
    );
  });

  it('uses one provenance-labelled segment per corrected learner turn without changing audio evidence', async () => {
    const discoverBlind = vi.fn(async () => ({
      opportunities: [],
      completed: true,
      completionSummary: 'Complete',
      diagnostics: {},
    }));
    const discoverText = vi.fn(async () => ({
      candidates: [],
      diagnostics: {},
    }));
    const adjudicate = vi.fn(async () => ({ proposals: [], diagnostics: {} }));
    const strategy = new HybridAudioTextEvaluationStrategy(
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
          startMs: 650,
          endMs: 3_350,
        }),
      },
      {
        key: 'transcription',
        transcribe: async () => ({
          segments: [
            {
              id: 'evaluation:learner:1',
              turnId: learnerTurnId,
              speaker: 'learner',
              startMs: 1_000,
              endMs: 2_000,
              text: 'Eine große',
              confidence: null,
              source: 'audio_transcription',
              providerMetadata: {},
            },
            {
              id: 'evaluation:learner:2',
              turnId: learnerTurnId,
              speaker: 'learner',
              startMs: 2_000,
              endMs: 3_000,
              text: 'Portion.',
              confidence: null,
              source: 'audio_transcription',
              providerMetadata: {},
            },
          ],
          providerMetadata: {},
        }),
      },
      { key: 'audio', discoverBlind },
      { key: 'language', discoverText, adjudicate },
      { key: 'verification', verify: vi.fn() },
    );

    const result = await strategy.evaluate(input, {
      policyKey: 'balanced_v1',
      promptOverlay: null,
      transcriptOverride: {
        provenance: 'reviewed conversation fixture',
        segments: [{ turnId: learnerTurnId, text: 'Ein große Portion.' }],
      },
      hybridReplayArtifact: null,
    });

    expect(result.transcript.segments).toEqual([
      expect.objectContaining({
        id: `diagnostic-override:${learnerTurnId}`,
        text: 'Ein große Portion.',
        startMs: 1_000,
        endMs: 3_000,
        source: 'golden',
      }),
    ]);
    expect(discoverBlind).toHaveBeenCalledWith(
      expect.objectContaining({
        learnerSteps: [
          expect.objectContaining({
            audio: expect.objectContaining({ bytes: new Uint8Array([2]) }),
          }),
        ],
      }),
    );
  });

  it('canonicalizes duplicate branch judgments and verifies their shared episode once', async () => {
    const verify = vi.fn(
      async ({
        proposal,
      }: Parameters<EvaluationAudioVerificationProvider['verify']>[0]) => ({
        proposalId: proposal.id,
        outcome: 'confirmed' as const,
        sourceStatus: 'available' as const,
        acousticSupport: 'supported' as const,
        annotationSupport: proposal.annotations.map(({ id }) => ({
          annotationId: id,
          acousticSupport: 'supported' as const,
          confidence: 0.9,
          reason: 'The observed form is audible.',
          resolvedUncertaintyReasons: ['acoustic_distinction' as const],
          remainingUncertaintyReasons: [],
        })),
        verbatimText: 'Ein große Portion.',
        alternatives: [],
        confidence: 0.9,
        reason: 'The observed form is audible.',
        providerMetadata: {},
      }),
    );
    const proposal = (id: string, annotationId: string) => ({
      id,
      findingKind: 'error' as const,
      assessment: 'confirmed_issue' as const,
      utterance: 'Eine große Portion.',
      intendedMeaning: 'A large portion.',
      annotations: [
        {
          id: annotationId,
          type: 'grammar' as const,
          classification,
          explanation: 'The article and adjective do not agree.',
          confidence: 0.9,
        },
      ],
      type: 'grammar' as const,
      classification,
      observedForm: 'Ein große',
      expectedForm: 'Eine große',
      explanation: 'The article and adjective do not agree.',
      confidence: 0.9,
      importance: 'medium' as const,
      recommendedForReview: true,
      evidence: [
        {
          transcriptSegmentId: 'evaluation:learner',
          turnId: learnerTurnId,
          startMs: 1_000,
          endMs: 3_000,
          transcriptExcerpt: 'Eine große Portion.',
          audioReferenceId: sourceId,
        },
      ],
      uncertaintyReasons: ['acoustic_distinction' as const],
      requiresAudioVerification: false,
    });
    const strategy = new HybridAudioTextEvaluationStrategy(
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
        key: 'transcription',
        transcribe: async () => ({
          segments: [
            {
              id: 'evaluation:learner',
              turnId: learnerTurnId,
              speaker: 'learner',
              startMs: 1_000,
              endMs: 3_000,
              text: 'Eine große Portion.',
              confidence: null,
              source: 'audio_transcription',
              providerMetadata: {},
            },
          ],
          providerMetadata: {},
        }),
      },
      {
        key: 'audio',
        discoverBlind: async () => ({
          opportunities: [
            {
              id: '70000000-0000-4000-8000-000000000011',
              turnId: learnerTurnId,
              description: 'Possible agreement issue.',
              evidenceDescription: 'Audio sounds like Ein große.',
              transcriptExcerpt: 'Ein große Portion.',
              confidence: 0.9,
              signals: [],
              providerCallId: 'call-audio',
            },
          ],
          completed: true,
          completionSummary: 'Complete',
          diagnostics: {},
        }),
      },
      {
        key: 'language',
        discoverText: async () => ({
          candidates: [
            {
              id: '70000000-0000-4000-8000-000000000012',
              source: 'transcript',
              turnIds: [learnerTurnId],
              startMs: 1_000,
              endMs: 3_000,
              transcriptExcerpt: 'Eine große Portion.',
              heardText: null,
              description: 'Transcript looks grammatical.',
              evidenceDescription: 'The transcript may be normalized.',
              confidence: 0.7,
            },
          ],
          diagnostics: {},
        }),
        adjudicate: async () => ({
          proposals: [
            proposal(
              '70000000-0000-4000-8000-000000000021',
              '71000000-0000-4000-8000-000000000021',
            ),
            proposal(
              '70000000-0000-4000-8000-000000000022',
              '71000000-0000-4000-8000-000000000022',
            ),
          ],
          diagnostics: {},
        }),
      },
      { key: 'verification', verify },
    );

    const result = await strategy.evaluate(input);

    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.annotations).toHaveLength(1);
    expect(result.proposals[0]?.requiresAudioVerification).toBe(true);
    expect(result.audioVerifications).toHaveLength(1);
    expect(verify).toHaveBeenCalledOnce();
  });
});
