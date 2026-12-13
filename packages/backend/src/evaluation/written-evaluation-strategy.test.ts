import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { orderIceCreamEnDe } from '../task/fixtures.js';
import {
  adjudicateEvaluation,
  type SessionEvaluationInput,
} from './evaluation.js';
import {
  WrittenTextEvaluationStrategy,
  type WrittenEvaluationProvider,
} from './written-evaluation-strategy.js';
import { validateEvaluationMode } from './written-evaluation.js';

function evidence(): SessionEvaluationInput {
  return {
    sessionId: randomUUID(),
    conversationMode: 'text',
    learner: {
      id: randomUUID(),
      ownerUserId: randomUUID(),
      primaryLanguage: 'da',
      targetLanguage: 'es',
      approximateLevel: 'beginner',
      tutorSpeechSpeed: 'normal',
      correctionPreference: 'balanced',
    },
    task: orderIceCreamEnDe,
    turns: [
      {
        id: randomUUID(),
        sequence: 0,
        speaker: 'tutor',
        startedAtMs: 1,
        endedAtMs: 1,
        detectedLanguage: null,
        liveTranscript: 'Was möchten Sie?',
        audioReferenceId: null,
        metadata: { source: 'written_text' },
      },
      {
        id: randomUUID(),
        sequence: 1,
        speaker: 'learner',
        startedAtMs: 2,
        endedAtMs: 2,
        detectedLanguage: null,
        liveTranscript: '  Ich möchte ein große Eis.\nBitte. ',
        audioReferenceId: null,
        metadata: { source: 'written_text' },
      },
    ],
    events: [],
    audioSources: [],
  };
}
const proposal = (turnId: string, quote = 'ein große Eis') => ({
  turnId,
  quote,
  explanation: 'Article agreement.',
  suggestedCorrection: 'ein großes Eis',
  status: 'supported',
  reason: 'The adjective needs the neuter ending.',
});
describe('written evaluation', () => {
  it('uses exact messages and task languages without audio, and keeps feedback outside observations', async () => {
    const input = evidence();
    const provider = {
      describe: () => ({ model: 'fake' }),
      analyze: vi.fn<WrittenEvaluationProvider['analyze']>(async () => ({
        findings: [proposal(input.turns[1]!.id)],
      })),
    };
    const record = vi.fn();
    const result = await new WrittenTextEvaluationStrategy(
      provider,
      randomUUID,
    ).evaluate(input, undefined, { record });
    expect(result.transcript.segments.map((s) => s.text)).toEqual(
      input.turns.map((t) => t.liveTranscript),
    );
    expect(
      result.transcript.segments.every((s) => s.source === 'written_text'),
    ).toBe(true);
    expect(provider.analyze.mock.calls[0]![0].learner).toMatchObject({
      primaryLanguage: 'en',
      targetLanguage: 'de',
    });
    expect(adjudicateEvaluation(result, input)).toMatchObject({
      observations: [],
      writtenFindings: [{ quote: 'ein große Eis' }],
    });
    expect(record.mock.calls.map(([trace]) => trace.stage)).toEqual([
      'evidence_preparation',
      'text_discovery',
    ]);
  });
  it('retries out-of-message or tutor evidence once and fails visibly if still invalid', async () => {
    const input = evidence();
    for (const finding of [
      proposal(input.turns[0]!.id, 'Was möchten Sie?'),
      proposal(input.turns[1]!.id, 'Words never submitted'),
    ]) {
      const provider = {
        describe: () => ({}),
        analyze: vi.fn<WrittenEvaluationProvider['analyze']>(async () => ({
          findings: [finding],
        })),
      };
      const record = vi.fn();
      await expect(
        new WrittenTextEvaluationStrategy(provider, randomUUID).evaluate(
          input,
          undefined,
          { record },
        ),
      ).rejects.toThrow('exact learner message evidence');
      expect(provider.analyze).toHaveBeenCalledTimes(2);
      expect(record.mock.calls.at(-1)![0]).toMatchObject({ status: 'failed' });
    }
  });
  it('allows no findings and skips provider work when no learner messages exist', async () => {
    const input = evidence();
    const provider = {
      describe: () => ({}),
      analyze: vi.fn<WrittenEvaluationProvider['analyze']>(async () => ({
        findings: [],
      })),
    };
    const strategy = new WrittenTextEvaluationStrategy(provider, randomUUID);
    expect((await strategy.evaluate(input)).writtenFindings).toEqual([]);
    provider.analyze.mockClear();
    expect(
      (await strategy.evaluate({ ...input, turns: [input.turns[0]!] }))
        .writtenFindings,
    ).toEqual([]);
    expect(provider.analyze).not.toHaveBeenCalled();
  });
  it('rejects duplicates, changed original messages, and incompatible strategies', async () => {
    const input = evidence();
    const provider = {
      describe: () => ({}),
      analyze: vi.fn<WrittenEvaluationProvider['analyze']>(async () => ({
        findings: [],
      })),
    };
    const strategy = new WrittenTextEvaluationStrategy(provider, randomUUID);
    const result = await strategy.evaluate(input);
    result.transcript.segments[1]!.text = 'Corrected text';
    expect(() => adjudicateEvaluation(result, input)).toThrow(
      'preserve original',
    );
    provider.analyze.mockResolvedValue({
      findings: [proposal(input.turns[1]!.id), proposal(input.turns[1]!.id)],
    } as never);
    await expect(strategy.evaluate(input)).rejects.toThrow(
      'Duplicate written finding',
    );
    expect(() =>
      validateEvaluationMode('text', 'simple_audio_text_v1'),
    ).toThrow();
    expect(() => validateEvaluationMode('speech', 'written_text_v1')).toThrow();
    expect(() =>
      validateEvaluationMode(undefined, 'simple_audio_text_v1'),
    ).not.toThrow();
  });
});
