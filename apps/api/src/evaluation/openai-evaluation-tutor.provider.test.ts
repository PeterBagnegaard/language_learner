import type { EvaluationTutorContext } from '@language-learner/backend';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.js';
import { OpenAIEvaluationTutorProvider } from './openai-evaluation-tutor.provider.js';

describe('OpenAIEvaluationTutorProvider', () => {
  afterEach(() => vi.restoreAllMocks());

  it('grounds a non-persisted Responses API request in accepted evidence', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          output: [
            {
              content: [
                {
                  type: 'output_text',
                  text: 'In a direct question, the finite verb comes first.',
                },
              ],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const provider = new OpenAIEvaluationTutorProvider(
      loadConfig({ OPENAI_API_KEY: 'test-key' }),
    );

    await expect(
      provider.answer(
        context,
        [{ role: 'user', content: 'Why is it hast du?' }],
        'learner-hash',
      ),
    ).resolves.toBe('In a direct question, the finite verb comes first.');

    expect(request).toHaveBeenCalledOnce();
    const [, options] = request.mock.calls[0]!;
    const body = JSON.parse(String(options?.body)) as {
      store: boolean;
      safety_identifier: string;
      input: Array<{ role: string; content: Array<{ text: string }> }>;
    };
    expect(body.store).toBe(false);
    expect(body.safety_identifier).toBe('learner-hash');
    expect(body.input[1]?.content[0]?.text).toContain('syntax.word_order');
    expect(body.input.at(-1)).toMatchObject({ role: 'user' });
  });

  it('logs content-free provider diagnostics for an upstream rejection', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'rate_limit_exceeded',
            type: 'requests',
            param: 'model',
            message: 'Do not log this provider message or learner content.',
          },
        }),
        {
          status: 429,
          headers: { 'x-request-id': 'req_openai_123' },
        },
      ),
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = new OpenAIEvaluationTutorProvider(
      loadConfig({ OPENAI_API_KEY: 'test-key' }),
    );

    await expect(
      provider.answer(
        context,
        [
          { role: 'user', content: 'private learner question' },
          { role: 'assistant', content: 'private tutor answer' },
          { role: 'user', content: 'private follow-up' },
        ],
        'learner-hash',
      ),
    ).rejects.toThrow('Evaluation tutor request failed (429)');

    expect(log).toHaveBeenCalledWith('evaluation_tutor_request_failed', {
      model: 'gpt-5.4-mini',
      messageCount: 3,
      upstreamStatus: 429,
      upstreamStatusText: null,
      openAIRequestId: 'req_openai_123',
      providerErrorCode: 'rate_limit_exceeded',
      providerErrorType: 'requests',
      providerErrorParam: 'model',
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private');
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      'Do not log this provider message',
    );
  });

  it('serializes multi-turn tutor history using string message content', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          output: [
            {
              content: [
                {
                  type: 'output_text',
                  text: 'The complete sentence means…',
                },
              ],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const provider = new OpenAIEvaluationTutorProvider(
      loadConfig({ OPENAI_API_KEY: 'test-key' }),
    );

    await provider.answer(
      context,
      [
        { role: 'user', content: 'What does weitermachen mean?' },
        { role: 'assistant', content: 'It means “to continue.”' },
        { role: 'user', content: 'Explain the whole sentence.' },
      ],
      'learner-hash',
    );

    const [, options] = request.mock.calls[0]!;
    const body = JSON.parse(String(options?.body)) as {
      input: Array<{ role: string; content: unknown }>;
    };
    expect(body.input.slice(2)).toEqual([
      { role: 'user', content: 'What does weitermachen mean?' },
      { role: 'assistant', content: 'It means “to continue.”' },
      { role: 'user', content: 'Explain the whole sentence.' },
    ]);
  });

  it('logs response status when a successful response contains no answer', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'resp_123',
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output: [],
        }),
        {
          status: 200,
          headers: { 'x-request-id': 'req_openai_456' },
        },
      ),
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const provider = new OpenAIEvaluationTutorProvider(
      loadConfig({ OPENAI_API_KEY: 'test-key' }),
    );

    await expect(
      provider.answer(
        context,
        [{ role: 'user', content: 'Why?' }],
        'learner-hash',
      ),
    ).rejects.toThrow('Evaluation tutor returned no answer');

    expect(log).toHaveBeenCalledWith('evaluation_tutor_answer_missing', {
      model: 'gpt-5.4-mini',
      messageCount: 1,
      upstreamStatus: 200,
      openAIRequestId: 'req_openai_456',
      providerResponseId: 'resp_123',
      providerResponseStatus: 'incomplete',
      providerErrorCode: null,
      providerErrorType: null,
      incompleteReason: 'max_output_tokens',
      outputTypes: [],
      outputStatuses: [],
    });
  });
});

const context = {
  primaryLanguage: 'en',
  targetLanguage: 'de',
  approximateLevel: 'beginner',
  task: {
    title: 'Order an ice cream',
    objective: 'Order an ice cream in German',
    learnerRole: 'customer',
    tutorRole: 'seller',
  },
  conversation: [
    {
      id: '72000000-0000-4000-8000-000000000001',
      turnId: '71000000-0000-4000-8000-000000000001',
      speaker: 'learner',
      startMs: 1_000,
      endMs: 2_000,
      text: 'Welche Eis du hast?',
    },
  ],
  selectedSegment: {
    id: '72000000-0000-4000-8000-000000000001',
    turnId: '71000000-0000-4000-8000-000000000001',
    speaker: 'learner',
    startMs: 1_000,
    endMs: 2_000,
    text: 'Welche Eis du hast?',
  },
  observations: [
    {
      id: '70000000-0000-4000-8000-000000000001',
      type: 'syntax',
      classification: {
        taxonomyId: 'linguistic-phenomena-v1',
        taxonomyVersion: 1,
        targetLanguage: 'de',
        phenomenon: {
          status: 'classified',
          primaryId: 'syntax.word_order',
          relatedIds: [],
        },
        affectedUnit: {
          surface: 'du hast',
          lemma: null,
          upos: null,
          dependencyRelation: null,
          headLemma: null,
        },
        repair: {
          operation: 'reordering',
          observedForm: 'du hast',
          expectedForms: ['hast du'],
          intendedMeaning: null,
        },
        featureComparisons: [],
        context: {
          governingLemma: null,
          governingRelation: null,
          communicativeFunction: 'question',
          description: null,
        },
        learningTargetIds: [],
        confidence: { existence: 0.95, classification: 0.95 },
        uncertaintyReasons: [],
      },
      observedForm: 'du hast',
      expectedForm: 'hast du',
      explanation: 'The question uses statement word order.',
      evidence: [{ turnId: '71000000-0000-4000-8000-000000000001' }],
    },
  ],
} satisfies EvaluationTutorContext;
