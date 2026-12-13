import { describe, expect, it, vi } from 'vitest';
import { orderIceCreamEnDe } from '@language-learner/backend';
import { loadWorkerConfig } from './config.js';
import { OpenAIWrittenEvaluationProvider } from './written-evaluation.provider.js';

const input = {
  learner: {
    primaryLanguage: 'en',
    targetLanguage: 'es',
    approximateLevel: 'beginner',
  },
  task: { ...orderIceCreamEnDe, primaryLanguage: 'en', targetLanguage: 'es' },
  messages: [],
};
describe('written evaluation provider', () => {
  it('sends concrete language instructions and retains raw response usage in controlled traces', async () => {
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({
        status: 'completed',
        output: [
          { content: [{ type: 'output_text', text: '{"findings":[]}' }] },
        ],
        usage: { total_tokens: 42 },
      }),
    );
    const record = vi.fn();
    const provider = new OpenAIWrittenEvaluationProvider(
      loadWorkerConfig({ OPENAI_API_KEY: 'test-key' }),
      request,
    );
    expect(await provider.analyze(input, record)).toEqual({ findings: [] });
    const body = JSON.parse(String(request.mock.calls[0]![1]!.body));
    expect(body.input[0].content).toContain(
      'every explanation and reason in English',
    );
    expect(body.input[0].content).toContain('suggested corrections in Spanish');
    expect(body.input[0].content).toContain(
      'intentional primary-language help',
    );
    expect(body.input[0].content).toContain('tutor messages are context');
    expect(body.text.format.schema).not.toHaveProperty('$schema');
    expect(record.mock.calls.at(-1)![0].raw.usage).toEqual({
      total_tokens: 42,
    });
    expect(JSON.stringify(record.mock.calls)).not.toContain('test-key');
  });
  it('does not accept incomplete output as an empty successful evaluation', async () => {
    const provider = new OpenAIWrittenEvaluationProvider(
      loadWorkerConfig({ OPENAI_API_KEY: 'test-key' }),
      vi.fn(async () => Response.json({ status: 'incomplete', output: [] })),
    );
    await expect(provider.analyze(input, vi.fn())).rejects.toThrow();
  });
});
