import type {
  EvaluationTurn,
  HybridCandidate,
} from '@language-learner/backend';
import { describe, expect, it, vi } from 'vitest';
import { loadWorkerConfig } from './config.js';
import { z } from 'zod';
import {
  alignTranscriptionToLearnerTurns,
  OpenAIEvaluationTranscriptionProvider,
  containsSpokenPhrase,
  groupHybridCandidates,
  groundProviderEvidence,
  parseAudioToolResult,
  refineNominalPhenomenonId,
  sanitizeRelatedPrecedingTurnIds,
  sanitizeProviderDependencyRelation,
  sanitizeProviderFeatureComparisons,
} from './openai-evaluation.providers.js';

describe('hybrid candidate grouping', () => {
  it('puts overlapping audio and transcript evidence in one adjudication group', () => {
    const base = {
      description: 'Possible issue',
      evidenceDescription: 'Evidence',
      confidence: 0.8,
      transcriptExcerpt: null,
      heardText: null,
    };
    const candidates: HybridCandidate[] = [
      {
        ...base,
        id: '20000000-0000-4000-8000-000000000001',
        source: 'audio',
        turnIds: ['10000000-0000-4000-8000-000000000001'],
        startMs: 1_000,
        endMs: 3_000,
      },
      {
        ...base,
        id: '20000000-0000-4000-8000-000000000002',
        source: 'transcript',
        turnIds: ['10000000-0000-4000-8000-000000000001'],
        startMs: 1_250,
        endMs: 2_600,
      },
    ];

    expect(groupHybridCandidates(candidates)).toEqual([
      expect.objectContaining({
        startMs: 1_000,
        endMs: 3_000,
        candidates,
      }),
    ]);
  });

  it('does not merge unrelated turns merely because extraction bounds overlap', () => {
    const base = {
      description: 'Possible issue',
      evidenceDescription: 'Evidence',
      confidence: 0.8,
      transcriptExcerpt: null,
      heardText: null,
    };
    const candidates: HybridCandidate[] = [
      {
        ...base,
        id: '20000000-0000-4000-8000-000000000011',
        source: 'audio',
        turnIds: ['10000000-0000-4000-8000-000000000001'],
        startMs: 1_000,
        endMs: 3_000,
      },
      {
        ...base,
        id: '20000000-0000-4000-8000-000000000012',
        source: 'transcript',
        turnIds: ['10000000-0000-4000-8000-000000000002'],
        startMs: 2_900,
        endMs: 4_000,
      },
    ];

    expect(groupHybridCandidates(candidates)).toHaveLength(2);
  });
});

describe('hybrid episode context references', () => {
  it('retains only permitted preceding turn ids and reports invalid ids', () => {
    expect(
      sanitizeRelatedPrecedingTurnIds(
        ['prior-a', 'future-b', 'prior-a'],
        new Set(['prior-a']),
      ),
    ).toEqual({ validIds: ['prior-a'], invalidIds: ['future-b'] });
  });
});

const turns: EvaluationTurn[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    speaker: 'learner',
    startedAtMs: 1_000,
    endedAtMs: 3_000,
    detectedLanguage: 'de',
    liveTranscript: 'Hallo bist du da',
    audioReferenceId: null,
    metadata: {},
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    speaker: 'learner',
    startedAtMs: 8_000,
    endedAtMs: 12_000,
    detectedLanguage: 'de',
    liveTranscript: 'Ich möchte ein großes Eis',
    audioReferenceId: null,
    metadata: {},
  },
];

describe('window transcription', () => {
  it('keeps the entire returned text in its audio window without live-text alignment', async () => {
    const text = 'Ich möchte gern eine sehr große Portion.';
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify({ text, usage: { seconds: 9 } }), {
          headers: { 'x-request-id': 'test-request' },
        }),
      );
    try {
      const provider = new OpenAIEvaluationTranscriptionProvider(
        loadWorkerConfig({
          OPENAI_API_KEY: 'test-key',
          OPENAI_EVALUATION_TRANSCRIPTION_MODEL: 'gpt-transcribe',
        }),
      );
      const result = await provider.transcribe({
        audio: {
          sourceId: 'source',
          mediaType: 'audio/wav',
          bytes: new Uint8Array([1, 2, 3]),
          startMs: 58380,
          endMs: 67400,
        },
        primaryLanguage: 'en',
        targetLanguage: 'de',
        turns,
        window: { id: 'learner-window:test', turnIds: turns.map((t) => t.id) },
      });
      expect(result.segments).toHaveLength(1);
      expect(result.segments[0]).toMatchObject({
        text,
        startMs: 58380,
        endMs: 67400,
        turnId: turns[0]!.id,
        providerMetadata: {
          alignment: 'window_owned',
          sourceTurnIds: turns.map((t) => t.id),
        },
      });
      const form = request.mock.calls[0]![1]!.body as FormData;
      expect(form.get('file')).toBeInstanceOf(Blob);
      expect((form.get('file') as Blob).size).toBe(3);
      expect(form.getAll('languages[]')).toEqual(['de', 'en']);
      expect(form.has('timestamp_granularities[]')).toBe(false);
      expect(result.providerMetadata).toMatchObject({
        inputScope: 'learner_window',
        rawResponse: { text },
        request: { audio: { startMs: 58380, endMs: 67400, bytes: 3 } },
      });
      expect(JSON.stringify(result.providerMetadata)).not.toContain('test-key');
    } finally {
      request.mockRestore();
    }
  });
});

describe('GPT-Transcribe turn alignment', () => {
  it('aligns ordered transcript text onto persisted learner-turn bounds', () => {
    const segments = alignTranscriptionToLearnerTurns(
      'Hallo bist du da Ich möchte ein große Eis',
      turns,
      12_000,
    );

    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      turnId: turns[0]!.id,
      startMs: 1_000,
      endMs: 3_000,
      text: 'Hallo bist du da',
      source: 'audio_transcription',
      providerMetadata: { alignment: 'estimated_from_live_turn_order' },
    });
    expect(segments[1]).toMatchObject({
      turnId: turns[1]!.id,
      startMs: 8_000,
      endMs: 12_000,
      text: 'Ich möchte ein große Eis',
      source: 'audio_transcription',
    });
  });

  it('uses the live transcript only when no evaluation text aligns', () => {
    const segments = alignTranscriptionToLearnerTurns('', turns, 12_000);

    expect(segments).toHaveLength(2);
    expect(segments.every(({ source }) => source === 'live_fallback')).toBe(
      true,
    );
  });
});

describe('audio verification tool output', () => {
  const resultSchema = z.strictObject({
    choice: z.enum(['observed', 'expected', 'neither']),
    confidence: z.number().min(0).max(1),
  });

  it('parses the arguments of the required function call', () => {
    expect(
      parseAudioToolResult(
        {
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    function: {
                      name: 'return_result',
                      arguments: '{"choice":"observed","confidence":0.98}',
                    },
                  },
                ],
              },
            },
          ],
        },
        'return_result',
        resultSchema,
      ),
    ).toEqual({ choice: 'observed', confidence: 0.98 });
  });

  it('returns a bounded diagnostic for malformed arguments', () => {
    expect(() =>
      parseAudioToolResult(
        {
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    function: {
                      name: 'return_result',
                      arguments: '{"choice":"observed"',
                    },
                  },
                ],
              },
            },
          ],
        },
        'return_result',
        resultSchema,
      ),
    ).toThrow(/tool arguments were invalid/);
  });
});

describe('blind acoustic phrase matching', () => {
  it('requires complete normalized token sequences rather than substrings', () => {
    expect(containsSpokenPhrase('Ich möchte Milch.', 'Milch')).toBe(true);
    expect(containsSpokenPhrase('Ich möchte Milchreis.', 'Milch')).toBe(false);
    expect(
      containsSpokenPhrase('Ich möchte kalte, Milch.', 'kalte Milch'),
    ).toBe(true);
  });
});

describe('proposal evidence grounding', () => {
  it('replaces model-supplied identifiers and bounds with source evidence', () => {
    const source = {
      id: 'evaluation:segment-1',
      turnId: '10000000-0000-4000-8000-000000000001',
      startMs: 1_000,
      endMs: 3_000,
      text: 'Welche Eis du hast?',
      audioReferenceId: '20000000-0000-4000-8000-000000000001',
    };

    expect(
      groundProviderEvidence(
        [
          {
            transcriptSegmentId: 'evaluation:mistyped-segment',
            turnId: 'not-a-uuid',
            startMs: 0,
            endMs: 9_000,
            transcriptExcerpt: 'Welche Eis',
            audioReferenceId: 'invented-reference',
          },
        ],
        [source],
      ),
    ).toEqual([
      {
        transcriptSegmentId: source.id,
        turnId: source.turnId,
        startMs: 1_000,
        endMs: 3_000,
        transcriptExcerpt: 'Welche Eis',
        audioReferenceId: source.audioReferenceId,
      },
    ]);
  });

  it('rejects hybrid evidence that does not reference its exact active source', () => {
    const source = {
      id: 'evaluation:segment-1',
      turnId: '10000000-0000-4000-8000-000000000001',
      startMs: 1_000,
      endMs: 3_000,
      text: 'Welche Eis du hast?',
      audioReferenceId: '20000000-0000-4000-8000-000000000001',
    };

    expect(() =>
      groundProviderEvidence(
        [
          {
            transcriptSegmentId: 'evaluation:earlier-segment',
            turnId: source.turnId,
            startMs: 1_000,
            endMs: 3_000,
            transcriptExcerpt: source.text,
            audioReferenceId: source.audioReferenceId,
          },
        ],
        [source],
        true,
      ),
    ).toThrow(/escaped its active source/);
  });
});

describe('provider UD feature evidence', () => {
  it('refines a generic nominal form when one specific UD feature supports it', () => {
    expect(
      refineNominalPhenomenonId('morphosyntax.nominal_form', [
        {
          standard: 'UD_V2',
          feature: 'Gender',
          observed: { values: ['Fem'], certainty: 'ambiguous' },
          expected: { values: ['Neut'], certainty: 'certain' },
        },
      ]),
    ).toBe('morphosyntax.gender_realization');
    expect(
      refineNominalPhenomenonId('morphosyntax.nominal_form', [
        {
          standard: 'UD_V2',
          feature: 'Gender',
          observed: { values: ['Fem'], certainty: 'ambiguous' },
          expected: { values: ['Neut'], certainty: 'certain' },
        },
        {
          standard: 'UD_V2',
          feature: 'Case',
          observed: { values: ['Nom'], certainty: 'certain' },
          expected: { values: ['Acc'], certainty: 'certain' },
        },
      ]),
    ).toBe('morphosyntax.nominal_form');
  });

  it('retains only registered UD dependency relations', () => {
    expect(sanitizeProviderDependencyRelation('nsubj')).toBe('nsubj');
    expect(sanitizeProviderDependencyRelation('obl:agent')).toBe('obl:agent');
    expect(sanitizeProviderDependencyRelation('question-focus')).toBeNull();
  });

  it('drops invalid optional values instead of failing the evaluation', () => {
    expect(
      sanitizeProviderFeatureComparisons([
        {
          standard: 'UD_V2',
          feature: 'Gender',
          observed: { values: ['Plur'], certainty: 'certain' },
          expected: { values: ['Neut'], certainty: 'certain' },
        },
        {
          standard: 'UD_V2',
          feature: 'Number',
          observed: { values: ['Sing'], certainty: 'certain' },
          expected: { values: ['Plur'], certainty: 'certain' },
        },
      ]),
    ).toEqual([
      {
        standard: 'UD_V2',
        feature: 'Gender',
        observed: null,
        expected: { values: ['Neut'], certainty: 'certain' },
      },
      {
        standard: 'UD_V2',
        feature: 'Number',
        observed: { values: ['Sing'], certainty: 'certain' },
        expected: { values: ['Plur'], certainty: 'certain' },
      },
    ]);
  });
});
