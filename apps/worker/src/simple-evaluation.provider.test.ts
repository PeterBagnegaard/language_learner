import { describe, expect, it, vi } from 'vitest';
import {
  OpenAISimpleEvaluationProvider,
  simpleAudioInstructions,
  simpleTextInstructions,
  simpleAdjudicationInstructions,
} from './simple-evaluation.provider.js';
import { loadWorkerConfig } from './config.js';
import {
  simpleDetectionSchema,
  simpleAudioDetectionSchema,
  type SimpleContext,
} from '@language-learner/backend';
import type { RealtimeEvaluationConnection } from './openai-realtime-evaluation.provider.js';

const config = loadWorkerConfig({ OPENAI_API_KEY: 'test-secret' });
const context: SimpleContext = {
  learner: {
    primaryLanguage: 'en',
    targetLanguage: 'de',
    approximateLevel: 'intermediate',
  },
  task: {
    title: 'Order',
    scenario: 'Shop',
    objective: 'Order',
    learnerRole: 'customer',
    tutorRole: 'vendor',
  },
  precedingTurns: [],
};
const detection = { errors: [] };
function connection(argumentsJson: string): RealtimeEvaluationConnection {
  return {
    configure: vi.fn(async () => undefined),
    addTextContext: vi.fn(),
    appendAudio: vi.fn(),
    commitAudio: vi.fn(async () => undefined),
    requestResponse: vi.fn(async () => ({
      responseId: 'r',
      calls: [{ callId: 'c', name: 'note_errors', argumentsJson }],
      unexpectedOutput: false,
      malformedOutput: false,
      durationMs: 1,
      usage: {},
    })),
    submitToolOutput: vi.fn(),
    eventTypeCounts: () => ({}),
    close: vi.fn(),
  };
}
describe('simple provider contracts', () => {
  it('enforces error-only detector outputs and the 500-character boundary', () => {
    for (const schema of [simpleDetectionSchema, simpleAudioDetectionSchema]) {
      const base =
        schema === simpleAudioDetectionSchema ? { heardText: 'Hallo' } : {};
      const valid = {
        ...base,
        errors: [
          {
            evidence: 'a'.repeat(500),
            description: 'b'.repeat(500),
            suggested_correction: 'c'.repeat(500),
          },
        ],
      };
      expect(schema.safeParse(valid).success).toBe(true);
      for (const field of ['evidence', 'description', 'suggested_correction']) {
        expect(
          schema.safeParse({
            ...valid,
            errors: [{ ...valid.errors[0], [field]: 'a'.repeat(501) }],
          }).success,
        ).toBe(false);
      }
      for (const extra of [{ status: 'inspected' }, { note: '' }]) {
        expect(schema.safeParse({ ...valid, ...extra }).success).toBe(false);
      }
      expect(
        schema.safeParse({
          ...valid,
          errors: [{ ...valid.errors[0], uncertainty: null }],
        }).success,
      ).toBe(false);
    }
  });
  it('stores exact text input and raw output without credentials', async () => {
    const raw = {
      status: 'completed',
      output: [
        { content: [{ type: 'output_text', text: JSON.stringify(detection) }] },
      ],
      usage: { total_tokens: 10 },
    };
    const request = vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify(raw)),
    );
    const record = vi.fn(async () => undefined);
    const provider = new OpenAISimpleEvaluationProvider(config, request);
    expect(
      await provider.detectText({ ...context, transcript: 'Hallo' }, record),
    ).toEqual(detection);
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    const submittedContext = JSON.parse(body.input[1].content);
    expect(submittedContext).not.toHaveProperty('window');
    expect(body.text.format.schema).not.toHaveProperty('$schema');
    expect(Object.keys(body.text.format.schema.properties)).toEqual(['errors']);
    expect(body.text.format.schema.properties.errors.items.properties).toEqual({
      evidence: { type: 'string', minLength: 1, maxLength: 500 },
      description: { type: 'string', minLength: 1, maxLength: 500 },
      suggested_correction: { type: 'string', maxLength: 500 },
    });
    const saved = record.mock.calls[0] as unknown;
    expect(JSON.stringify(saved)).toContain('Hallo');
    expect(JSON.stringify(saved)).toContain('total_tokens');
    expect(JSON.stringify(saved)).not.toContain('test-secret');
  });
  it('sends corrections to adjudication and uses the learning-opportunity schema without candidate IDs', async () => {
    const output = {
      learning_opportunities: [
        {
          status: 'supported',
          error: 'The article does not agree.',
          suggested_correction: 'Say “eine große Portion”.',
          reason: 'Both sources agree.',
        },
      ],
    };
    const request = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            status: 'completed',
            output: [
              {
                content: [
                  { type: 'output_text', text: JSON.stringify(output) },
                ],
              },
            ],
          }),
        ),
    );
    const provider = new OpenAISimpleEvaluationProvider(config, request);
    expect(
      await provider.adjudicate(
        {
          ...context,
          transcript: 'Ein große Portion.',
          audioReading: 'Ein große Portion.',
          candidates: [
            {
              source: 'transcript',
              evidence: 'Ein große',
              description: 'Agreement',
              suggested_correction: 'Eine große',
            },
          ],
        },
        async () => undefined,
      ),
    ).toEqual(output);
    const body = JSON.parse(String(request.mock.calls[0]?.[1]?.body));
    expect(body.input[0].content).toBe(
      simpleAdjudicationInstructions('en', 'de'),
    );
    const input = JSON.parse(body.input[1].content);
    expect(input.candidates[0].suggested_correction).toBe('Eine große');
    expect(input.candidates[0]).not.toHaveProperty('id');
    expect(input).not.toHaveProperty('window');
    const properties = body.text.format.schema.properties;
    expect(Object.keys(properties)).toEqual(['learning_opportunities']);
    expect(
      Object.keys(properties.learning_opportunities.items.properties).sort(),
    ).toEqual(['error', 'reason', 'status', 'suggested_correction']);
  });
  it('retains out-of-window evidence as a failed attempt and retries only text detection', async () => {
    const response = (evidence: string) =>
      new Response(
        JSON.stringify({
          status: 'completed',
          output: [
            {
              content: [
                {
                  type: 'output_text',
                  text: JSON.stringify({
                    errors: [
                      {
                        evidence,
                        description: 'Issue',
                        suggested_correction: 'Correction',
                      },
                    ],
                  }),
                },
              ],
            },
          ],
        }),
      );
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response('earlier turn'))
      .mockResolvedValueOnce(response('Walle'));
    const record = vi.fn(async (_entry: Record<string, unknown>) => undefined);
    const result = await new OpenAISimpleEvaluationProvider(
      config,
      request,
    ).detectText({ ...context, transcript: 'Okay. Walle.' }, record);
    expect(result.errors[0]!.evidence).toBe('Walle');
    expect(record.mock.calls.map(([e]) => [e.status, e.attempt])).toEqual([
      ['failed', 1],
      ['completed', 2],
    ]);
    expect(JSON.stringify(record.mock.calls[0]![0].rawResponse)).toContain(
      'earlier turn',
    );
    const invalid = vi.fn<typeof fetch>(async () => response('earlier turn'));
    await expect(
      new OpenAISimpleEvaluationProvider(config, invalid).detectText(
        { ...context, transcript: 'Okay. Walle.' },
        async () => undefined,
      ),
    ).rejects.toThrow('must quote the active transcript');
    expect(invalid).toHaveBeenCalledTimes(2);
  });
  it('retains malformed Realtime output and retries with a fresh connection', async () => {
    const first = connection('invalid JSON');
    const second = connection(
      JSON.stringify({ ...detection, heardText: 'Hallo' }),
    );
    const connect = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const record = vi.fn(async (_value: Record<string, unknown>) => undefined);
    const provider = new OpenAISimpleEvaluationProvider(
      config,
      fetch,
      connect,
      async () => new Uint8Array([1, 2]),
    );
    const result = await provider.detectAudio(
      context,
      {
        sourceId: 'audio',
        mediaType: 'audio/wav',
        bytes: new Uint8Array([0]),
        startMs: 0,
        endMs: 2000,
      },
      record,
    );
    expect(result.heardText).toBe('Hallo');
    expect(record.mock.calls.map(([r]) => r.status)).toEqual([
      'failed',
      'completed',
    ]);
    expect(record.mock.calls[0]?.[0].rawResponse).toBeTruthy();
    expect(first.close).toHaveBeenCalled();
    expect(second.close).toHaveBeenCalled();
    expect(second.configure).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: simpleAudioInstructions('de'),
        maxOutputTokens: 2_400,
        tools: [expect.objectContaining({ name: 'note_errors' })],
      }),
    );
    expect(second.requestResponse).toHaveBeenCalledWith(expect.any(Array), {
      type: 'function',
      name: 'note_errors',
    });
    const loggedRequest = record.mock.calls[1]?.[0].request as Record<
      string,
      unknown
    >;
    expect(loggedRequest.max_output_tokens).toBe(2_400);
    expect(loggedRequest).not.toHaveProperty('conversationTextItems');
    expect(JSON.stringify(loggedRequest.tool)).not.toContain('$schema');
    expect(first.addTextContext).not.toHaveBeenCalled();
    expect(second.addTextContext).not.toHaveBeenCalled();
    expect(record.mock.calls[1]?.[0].request).not.toHaveProperty('context');
    expect(JSON.stringify(record.mock.calls)).not.toContain('test-secret');
  });
  it('accepts a valid inspection with commentary and retains its text without retry', async () => {
    const wire = {
      id: 'r',
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: 'Additional explanation from provider.',
            },
          ],
        },
      ],
    };
    const connect = vi.fn(async () => {
      const c = connection(
        JSON.stringify({ ...detection, heardText: 'Hallo' }),
      );
      const original = c.requestResponse;
      c.requestResponse = async (...args) => ({
        ...(await original(...args)),
        unexpectedOutput: true,
        providerResponse: wire,
      });
      return c;
    });
    const record = vi.fn(async (_value: Record<string, unknown>) => undefined);
    const provider = new OpenAISimpleEvaluationProvider(
      config,
      fetch,
      connect,
      async () => new Uint8Array([1, 2]),
    );
    await expect(
      provider.detectAudio(
        context,
        {
          sourceId: 'audio',
          mediaType: 'audio/wav',
          bytes: new Uint8Array([0]),
          startMs: 0,
          endMs: 2000,
        },
        record,
      ),
    ).resolves.toEqual({ ...detection, heardText: 'Hallo' });
    expect(record).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
    for (const [entry] of record.mock.calls) {
      expect(entry.rawResponse).toMatchObject({ providerResponse: wire });
      expect(entry.status).toBe('completed');
    }
    expect(JSON.stringify(record.mock.calls)).not.toContain('test-secret');
  });

  it.each([
    ['commentary without a tool', { calls: [] }, '0 function calls'],
    [
      'multiple tools',
      {
        calls: [
          { callId: 'a', name: 'note_errors', argumentsJson: '{}' },
          { callId: 'b', name: 'note_errors', argumentsJson: '{}' },
        ],
      },
      '2 function calls',
    ],
    [
      'wrong tool',
      { calls: [{ callId: 'a', name: 'other_tool', argumentsJson: '{}' }] },
      'unexpected tool',
    ],
    ['malformed call', { malformedOutput: true }, 'malformed function call'],
  ])(
    'still rejects %s alongside commentary',
    async (_name, overrides, message) => {
      const connect = vi.fn(async () => {
        const c = connection(
          JSON.stringify({ ...detection, heardText: 'Hallo' }),
        );
        const original = c.requestResponse;
        c.requestResponse = async (...args) => ({
          ...(await original(...args)),
          unexpectedOutput: true,
          ...overrides,
        });
        return c;
      });
      const provider = new OpenAISimpleEvaluationProvider(
        config,
        fetch,
        connect,
        async () => new Uint8Array([1, 2]),
      );
      await expect(
        provider.detectAudio(
          context,
          {
            sourceId: 'audio',
            mediaType: 'audio/wav',
            bytes: new Uint8Array([0]),
            startMs: 0,
            endMs: 2000,
          },
          async () => undefined,
        ),
      ).rejects.toThrow(message);
      expect(connect).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects incomplete text responses and retains the failed response', async () => {
    const request = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ status: 'incomplete', output: [] })),
    );
    const record = vi.fn(async (_value: Record<string, unknown>) => undefined);
    await expect(
      new OpenAISimpleEvaluationProvider(config, request).detectText(
        { ...context, transcript: 'Hallo' },
        record,
      ),
    ).rejects.toThrow();
    expect(record.mock.calls[0]?.[0].status).toBe('failed');
  });
  it('keeps the audio instruction minimal and localizes final explanations', () => {
    expect(simpleAudioInstructions('de')).toBe(
      "Listen to the audio and report any language or pronunciation errors using note_errors, including a suggested_correction for each error.\nONLY note errors when the learner speaks German, and pay special attention to mispronunciations.\nIgnore capitalization, punctuation, and spelling errors because you only hear audio.\nDon't write any text, only call the function",
    );
    expect(simpleTextInstructions).toContain('provide a suggested_correction');
    expect(simpleAdjudicationInstructions('en', 'de')).toBe(
      "Combine the transcript and audio evaluators' proposed errors into clear learning opportunities, merging duplicates.\nDescribe the errors and suggest corrections in clear simple language meant for the learner. Write explanations in English; keep corrected examples in German.\nIgnore errors outside German, and don't invent new errors.\nMark each finding supported, uncertain, or not_an_error.\nKeep possible errors as uncertain rather than omitting them.",
    );
  });
});
