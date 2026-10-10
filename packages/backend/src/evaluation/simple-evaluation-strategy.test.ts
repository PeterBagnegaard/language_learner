import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  adjudicateEvaluation,
  type SessionEvaluationInput,
} from './evaluation.js';
import {
  SimpleAudioTextEvaluationStrategy,
  transcriptContainsEvidence,
  type SimpleEvaluationProvider,
} from './simple-evaluation-strategy.js';
import { contributionEvidenceWindows } from './evidence-window.js';
import type { EvaluationTranscriptionProvider } from './transcript-first-strategy.js';
import { evaluationRunOptionsSchema } from './evaluation-policy.js';
const learnerTurnId = '10000000-0000-4000-8000-000000000001';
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

function harness(session = input) {
  const audio = {
    readComplete: vi.fn(async () => ({
      sourceId,
      mediaType: 'audio/wav',
      bytes: new Uint8Array([1]),
      startMs: 0,
      endMs: 100000,
    })),
    readSpan: vi.fn(
      async (
        _source: SessionEvaluationInput['audioSources'][number],
        startMs: number,
        endMs: number,
      ) => ({
        sourceId,
        mediaType: 'audio/wav',
        bytes: new Uint8Array([1]),
        startMs,
        endMs,
      }),
    ),
  };
  const transcription = {
    key: 'test',
    transcribe: vi.fn<EvaluationTranscriptionProvider['transcribe']>(
      async ({ audio, turns, window }) => ({
        segments: [
          {
            id: window!.id,
            turnId: turns[0]!.id,
            speaker: 'learner',
            startMs: audio.startMs,
            endMs: audio.endMs!,
            text: turns.map((t) => t.liveTranscript).join(' '),
            confidence: null,
            source: 'audio_transcription',
            providerMetadata: {
              sourceTurnIds: [...window!.turnIds],
              alignment: 'window_owned',
            },
          },
        ],
        providerMetadata: {},
      }),
    ),
  };

  const provider = {
    describe: () => ({ provider: 'test' }),
    detectText: vi.fn<SimpleEvaluationProvider['detectText']>(async () => ({
      errors: [
        {
          evidence: 'Ein große Portion.',
          description: 'Article agreement',
          suggested_correction: 'Eine große Portion.',
        },
      ],
    })),
    detectAudio: vi.fn<SimpleEvaluationProvider['detectAudio']>(async () => ({
      heardText: 'Ein große Portion.',
      errors: [
        {
          evidence: 'Ein große',
          description: 'Article agreement',
          suggested_correction: 'Eine große Portion.',
        },
      ],
    })),
    adjudicate: vi.fn<SimpleEvaluationProvider['adjudicate']>(async () => ({
      learning_opportunities: [
        {
          status: 'uncertain',
          error: 'Possible article agreement error in Ein große Portion.',
          suggested_correction: 'Eine große Portion.',
          reason: 'Ending unclear',
        },
      ],
    })),
  };
  const strategy = new SimpleAudioTextEvaluationStrategy(
    audio,
    transcription,
    provider,
    {
      newId: randomUUID,
      hash: (value) => createHash('sha256').update(value).digest('hex'),
    },
  );
  return { strategy, audio, transcription, provider };
}

describe('simple error-only evaluation', () => {
  it('accepts quotation wrappers but never normalized or invented transcript evidence', () => {
    expect(
      transcriptContainsEvidence(
        'Ich möchte Schokoladeeis.',
        '"Schokoladeeis"',
      ),
    ).toBe(true);
    expect(
      transcriptContainsEvidence('Ein große Portion.', 'Eine große Portion.'),
    ).toBe(false);
    expect(transcriptContainsEvidence('Ein große Portion.', '""')).toBe(false);
  });
  it('uses the saved task language when the learner has since changed language', async () => {
    const h = harness();
    await h.strategy.evaluate({
      ...input,
      learner: { ...input.learner, targetLanguage: 'es' },
    });
    expect(
      h.provider.detectAudio.mock.calls[0]?.[0].learner.targetLanguage,
    ).toBe('de');
    expect(h.transcription.transcribe.mock.calls[0]).toBeDefined();
  });
  it('keeps pauses and long contributions intact, splitting only at tutor contributions', () => {
    const first = input.turns[0]!;
    const turns = [
      first,
      { ...first, id: 'second', startedAtMs: 20000, endedAtMs: 40000 },
      {
        ...first,
        id: 'tutor',
        speaker: 'tutor' as const,
        startedAtMs: 41000,
        endedAtMs: 42000,
      },
      { ...first, id: 'third', startedAtMs: 41500, endedAtMs: 50000 },
    ];
    const windows = contributionEvidenceWindows(turns);
    expect(windows.map((w) => w.turnIds)).toEqual([
      [first.id, 'second'],
      ['third'],
    ]);
    expect(windows[0]?.endMs).toBe(40000);
    expect(windows[1]?.boundaryUncertain).toBe(true);
  });
  it('preserves uncertainty and transcript, merges duplicate candidates without creating corrections or mastery observations', async () => {
    const h = harness();
    const result = await h.strategy.evaluate(input);
    const evaluation = adjudicateEvaluation(result, input);
    expect(evaluation.simpleFindings).toHaveLength(1);
    expect(evaluation.simpleFindings?.[0]).toMatchObject({
      status: 'uncertain',
      candidateIds: [],
    });
    expect(evaluation.observations).toEqual([]);
    expect(evaluation.transcript.segments[0]?.text).toBe('Ein große Portion.');
    expect(result.simpleFindings?.[0]).not.toHaveProperty('expectedForm');
    expect(h.provider.detectAudio.mock.calls[0]?.[0]).not.toHaveProperty(
      'transcript',
    );
    expect(h.audio.readSpan).toHaveBeenCalledWith(
      input.audioSources[0],
      1000,
      3000,
    );
  });
  it('does not let an uncertain sibling suppress a supported issue', async () => {
    const h = harness();
    h.provider.adjudicate.mockResolvedValue({
      learning_opportunities: [
        {
          status: 'supported',
          error: 'Article agreement in Ein große',
          suggested_correction: 'Eine große Portion.',
          reason: 'Text supports this',
        },
        {
          status: 'uncertain',
          error: 'Possible pronunciation problem in große',
          suggested_correction: 'Pronounce the final vowel.',
          reason: 'Unclear sound',
        },
      ],
    });
    const result = await h.strategy.evaluate(input);
    expect(
      adjudicateEvaluation(result, input).simpleFindings?.map((f) => f.status),
    ).toEqual(['supported', 'uncertain']);
  });
  it('allows the adjudicator to merge or reject proposals without candidate IDs', async () => {
    const h = harness();
    h.provider.adjudicate.mockResolvedValue({ learning_opportunities: [] });
    const result = await h.strategy.evaluate(input);
    expect(result.simpleFindings).toEqual([]);
    const candidates = h.provider.adjudicate.mock.calls[0]![0].candidates;
    expect(candidates).toHaveLength(2);
    expect(candidates.every((c) => !('id' in c))).toBe(true);
    expect(candidates.map((c) => c.suggested_correction)).toEqual([
      'Eine große Portion.',
      'Eine große Portion.',
    ]);
  });
  it('preserves successful empty/help inspections without calling the adjudicator', async () => {
    const h = harness();
    h.provider.detectText.mockResolvedValue({
      errors: [],
    });
    h.provider.detectAudio.mockResolvedValue({
      heardText: 'How do you say strawberry?',
      errors: [],
    });
    expect((await h.strategy.evaluate(input)).simpleFindings).toEqual([]);
    expect(h.provider.adjudicate).not.toHaveBeenCalled();
  });
  it('fails instead of claiming no errors when audio is missing or a branch fails', async () => {
    const h = harness();
    await expect(
      h.strategy.evaluate({ ...input, audioSources: [] }),
    ).rejects.toThrow('requires retained learner audio');
    h.provider.detectAudio.mockRejectedValue(new Error('Provider failed'));
    await expect(h.strategy.evaluate(input)).rejects.toThrow(
      'partial results were not published',
    );
    expect(h.provider.adjudicate).not.toHaveBeenCalled();
  });
  it('rejects transcript evidence outside the active window', async () => {
    const h = harness();
    h.provider.detectText.mockResolvedValue({
      errors: [
        {
          evidence: 'Invented wording',
          description: 'Error',
          suggested_correction: '',
        },
      ],
    });
    await expect(h.strategy.evaluate(input)).rejects.toThrow(
      'partial results were not published',
    );
  });
  it('replays only adjudication and rejects changed source context', async () => {
    const h = harness();
    const source = await h.strategy.evaluate(input);
    const options = evaluationRunOptionsSchema.parse({
      simpleReplayArtifact: source.providerMetadata.simpleReplayArtifact,
    });
    h.transcription.transcribe.mockClear();
    h.audio.readSpan.mockClear();
    h.provider.detectText.mockClear();
    h.provider.detectAudio.mockClear();
    const replay = await h.strategy.evaluate(input, options);
    expect(replay.simpleFindings?.[0]?.status).toBe('uncertain');
    expect(h.transcription.transcribe).not.toHaveBeenCalled();
    expect(h.audio.readSpan).not.toHaveBeenCalled();
    expect(h.provider.detectText).not.toHaveBeenCalled();
    expect(h.provider.detectAudio).not.toHaveBeenCalled();
    await expect(
      h.strategy.evaluate(
        { ...input, task: { ...input.task, objective: 'Changed' } },
        options,
      ),
    ).rejects.toThrow('Replay evidence or context changed');
  });
  it('retains interrupted tutor text and combines consecutive speakers without crossing tutor boundaries', async () => {
    const first = input.turns[0]!;
    const turn = (
      text: string,
      speaker: 'learner' | 'tutor',
      start: number,
      metadata = {},
    ) => ({
      ...first,
      id: randomUUID(),
      liveTranscript: text,
      speaker,
      startedAtMs: start,
      endedAtMs: start + 500,
      metadata,
    });
    const session = {
      ...input,
      turns: [
        turn('Das', 'learner', 1000),
        turn('ist zu viel.', 'learner', 2000),
        turn('Welche Portion', 'tutor', 3000, {
          tutorPlaybackEndReason: 'cleared',
          tutorTimingSource: 'openai_output_audio_buffer',
        }),
        {
          ...turn('möchtest du?', 'tutor', 4000, {
            tutorTimingSource: 'openai_output_audio_buffer',
          }),
          endedAtMs: 5200,
        },
        turn('Ein große Portion.', 'learner', 5000),
        turn('FUTURE', 'tutor', 6000),
      ],
    };
    const h = harness(session);
    h.provider.detectText.mockResolvedValue({ errors: [] });
    h.provider.detectAudio.mockResolvedValue({ heardText: '', errors: [] });
    await h.strategy.evaluate(session);
    const contexts = h.provider.detectText.mock.calls.map(([c]) => c);
    expect(contexts[0]?.transcript).toBe('Das ist zu viel.');
    expect(contexts[1]?.precedingTurns).toEqual([
      { speaker: 'learner', text: 'Das ist zu viel.', timingUncertain: false },
      {
        speaker: 'tutor',
        text: 'Welche Portion möchtest du?',
        timingUncertain: true,
      },
    ]);
    expect(contexts[1]).not.toHaveProperty('window');
  });
  it('marks an overlapping preceding tutor uncertain and excludes tutors starting after the learner', async () => {
    const tutor = {
      ...input.turns[0]!,
      id: randomUUID(),
      speaker: 'tutor' as const,
      startedAtMs: 100,
      endedAtMs: 1500,
      liveTranscript: 'Retained tutor context',
      metadata: { tutorTimingSource: 'openai_output_audio_buffer' },
    };
    const session = {
      ...input,
      turns: [
        tutor,
        ...input.turns,
        {
          ...tutor,
          id: randomUUID(),
          startedAtMs: 2000,
          endedAtMs: 2500,
          liveTranscript: 'Later tutor',
        },
      ],
    };
    const h = harness(session);
    await h.strategy.evaluate(session);
    for (const context of [
      h.provider.detectText.mock.calls[0]![0],
      h.provider.adjudicate.mock.calls[0]![0],
    ]) {
      expect(context.precedingTurns).toEqual([
        {
          speaker: 'tutor',
          text: 'Retained tutor context',
          timingUncertain: true,
        },
      ]);
    }
  });
  it('transcribes separate windows concurrently without reading the full track or moving words across tutor speech', async () => {
    const first = input.turns[0]!;
    const session = {
      ...input,
      turns: [
        {
          ...first,
          startedAtMs: 35820,
          endedAtMs: 47660,
          liveTranscript:
            'Welche Sort? Ich möchte gerne Schokolade und Zitronen Eiscreme.',
        },
        {
          ...first,
          id: randomUUID(),
          speaker: 'tutor' as const,
          startedAtMs: 49534,
          endedAtMs: 58317,
          liveTranscript: 'Welche Portion?',
        },
        {
          ...first,
          id: randomUUID(),
          startedAtMs: 58380,
          endedAtMs: 67400,
          liveTranscript: 'Ich möchte gerne eine sehr große Portion.',
        },
      ],
    };
    const h = harness(session);
    h.provider.detectText.mockResolvedValue({ errors: [] });
    h.provider.detectAudio.mockResolvedValue({ heardText: '', errors: [] });
    const original = h.transcription.transcribe.getMockImplementation()!;
    let active = 0,
      maximum = 0;
    let release!: () => void;
    const bothStarted = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.transcription.transcribe.mockImplementation(async (request) => {
      active++;
      maximum = Math.max(maximum, active);
      if (active === 2) release();
      await bothStarted;
      const result = await original(request);
      result.segments[0]!.text =
        request.audio.startMs === 35820
          ? 'Welche Sorte? Ich möchte gern Schokolade und Zitronen-Eiscreme.'
          : 'Ich möchte gern eine sehr große Portion.';
      active--;
      return result;
    });
    const result = await h.strategy.evaluate(session);
    expect(maximum).toBe(2);
    expect(h.audio.readComplete).not.toHaveBeenCalled();
    expect(h.audio.readSpan).toHaveBeenCalledTimes(2);
    expect(
      h.transcription.transcribe.mock.calls.map(([r]) => [
        r.audio.startMs,
        r.audio.endMs,
      ]),
    ).toEqual([
      [35820, 47660],
      [58380, 67400],
    ]);
    const learner = result.transcript.segments.filter(
      (s) => s.speaker === 'learner',
    );
    expect(learner[0]!.text).toBe(
      'Welche Sorte? Ich möchte gern Schokolade und Zitronen-Eiscreme.',
    );
    expect(learner[1]!.text).toBe('Ich möchte gern eine sehr große Portion.');
    expect(result.transcript.providerMetadata.inputScope).toBe(
      'learner_windows',
    );
    expect(h.provider.detectAudio.mock.calls[0]![1]).toBe(
      h.transcription.transcribe.mock.calls[0]![0].audio,
    );
  });
  it('fails before discovery when a window cannot be fully cropped or transcribed', async () => {
    const h = harness();
    h.audio.readSpan.mockImplementation(async (_source, start, end) => ({
      sourceId,
      bytes: new Uint8Array([1]),
      mediaType: 'audio/wav',
      startMs: start + 1,
      endMs: end,
    }));
    await expect(h.strategy.evaluate(input)).rejects.toThrow(
      'Window transcription failed',
    );
    expect(h.transcription.transcribe).not.toHaveBeenCalled();
    expect(h.provider.detectText).not.toHaveBeenCalled();
  });
  it('skips text discovery for an empty transcript but still adjudicates audio errors', async () => {
    const h = harness();
    const original = h.transcription.transcribe.getMockImplementation()!;
    h.transcription.transcribe.mockImplementation(async (request) => {
      const result = await original(request);
      result.segments[0]!.text = '';
      return result;
    });
    h.provider.adjudicate.mockResolvedValue({
      learning_opportunities: [
        {
          status: 'uncertain',
          error: 'Possible audio issue',
          suggested_correction: '',
          reason: 'Unclear sound',
        },
      ],
    });
    const traces: unknown[] = [];
    const result = await h.strategy.evaluate(input, undefined, {
      record: async (t) => {
        traces.push(t);
      },
    });
    expect(h.provider.detectText).not.toHaveBeenCalled();
    expect(h.provider.detectAudio).toHaveBeenCalledTimes(1);
    expect(
      h.provider.adjudicate.mock.calls[0]![0].candidates.map((c) => c.source),
    ).toEqual(['audio']);
    expect(result.transcript.segments[0]!.text).toBe('');
    expect(result.simpleFindings).toHaveLength(1);
    expect(JSON.stringify(traces)).toContain('empty_transcript');
  });
  it('can replay historical detector outputs without requiring removed fields in new output', async () => {
    const h = harness();
    const result = await h.strategy.evaluate(input);
    const artifact = structuredClone(
      result.providerMetadata.simpleReplayArtifact,
    ) as {
      windows: Array<{
        text: Record<string, unknown>;
        audio: Record<string, unknown>;
      }>;
    };
    for (const window of artifact.windows) {
      Object.assign(window.text, {
        status: 'inspected',
        note: 'Historical note',
      });
      Object.assign(window.audio, {
        status: 'unclear',
        note: 'Historical audio note',
      });
      (window.audio.errors as Array<Record<string, unknown>>)[0]!.uncertainty =
        'Historical uncertainty';
    }
    const replay = await h.strategy.evaluate(
      input,
      evaluationRunOptionsSchema.parse({ simpleReplayArtifact: artifact }),
    );
    expect(replay.simpleFindings?.[0]?.candidates).toEqual([]);
    expect(
      h.provider.adjudicate.mock.calls.at(-1)?.[0].candidates[1]?.uncertainty,
    ).toBe('Historical uncertainty');
    const adjudicationInput = h.provider.adjudicate.mock.calls.at(-1)?.[0];
    expect(adjudicationInput).not.toHaveProperty('textNote');
    expect(adjudicationInput).not.toHaveProperty('audioNote');
  });
  it('does not leak future turns or active learner wording into audio context', async () => {
    const future = {
      ...input.turns[0]!,
      id: '10000000-0000-4000-8000-000000000002',
      speaker: 'tutor' as const,
      startedAtMs: 5000,
      endedAtMs: 6000,
      liveTranscript: 'FUTURE SECRET',
    };
    const session = { ...input, turns: [...input.turns, future] };
    const h = harness(session);
    await h.strategy.evaluate(session);
    const serialized = JSON.stringify(
      h.provider.detectAudio.mock.calls[0]?.[0],
    );
    expect(serialized).not.toContain('FUTURE SECRET');
    expect(serialized).not.toContain('Ein große');
  });
});
