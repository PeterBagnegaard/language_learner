import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.js';
import { OpenAITaskKeywordProvider } from './openai-task-keyword.provider.js';
const context = {
  title: 'Ice cream',
  scenario: 'Buying ice cream at a shop',
  objective: 'Order ice cream',
  learnerRole: 'customer',
  tutorRole: 'vendor',
  primaryLanguage: 'en',
  targetLanguage: 'de',
};
const response = (items: unknown[]) =>
  new Response(
    JSON.stringify({
      status: 'completed',
      output: [
        { content: [{ type: 'output_text', text: JSON.stringify({ items }) }] },
      ],
    }),
  );
describe('keyword provider', () => {
  it('preserves grouped synonyms and the requested meaning', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        response([
          { target: 'das Eis / die Eiscreme', meaning: 'frozen dessert' },
        ]),
      );
    const provider = new OpenAITaskKeywordProvider(
      loadConfig({ OPENAI_API_KEY: 'test' }),
      request,
    );
    expect(
      await provider.generate({ ...context, meaning: 'ice cream' }),
    ).toEqual([{ target: 'das Eis / die Eiscreme', meaning: 'ice cream' }]);
    const body = JSON.parse(String(request.mock.calls[0]![1]!.body));
    expect(JSON.parse(body.input[1].content)).toMatchObject({
      targetLanguage: 'de',
      primaryLanguage: 'en',
      meaning: 'ice cream',
    });
  });
  it('rejects empty or malformed pairs and incomplete provider output', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce(response([{ target: '', meaning: 'cup' }]))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'incomplete', output: [] })),
      );
    const provider = new OpenAITaskKeywordProvider(
      loadConfig({ OPENAI_API_KEY: 'test' }),
      request,
    );
    for (let i = 0; i < 3; i++)
      await expect(provider.generate(context)).rejects.toThrow(
        'Could not generate keywords',
      );
  });
});
