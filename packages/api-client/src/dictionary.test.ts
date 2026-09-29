import { describe, expect, it, vi } from 'vitest';
import { createClient } from './generated/client/index.js';
import { lookupDictionary } from './dictionary.js';
const page = (id: string, continuation: string | null) => ({
  tokens: [],
  sentences: [],
  truncated: continuation !== null,
  continuation,
  entries: [{ id }],
  matches: [
    {
      entryId: id,
      formIndex: -1,
      ranges: [],
      sortKey: id === 'child' ? [0, 1] : [1, 1],
    },
  ],
});
function setup(responses: object[]) {
  const bodies: unknown[] = [];
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    bodies.push(await (input as Request).json());
    const body = responses.shift();
    return new Response(JSON.stringify(body), {
      status: body && 'error' in body ? 409 : 201,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return {
    client: createClient({ baseUrl: 'http://test.local', fetch: fetcher }),
    fetcher,
    bodies,
  };
}
describe('shared dictionary lookup client', () => {
  it('loads every page and orders the combined results using server keys', async () => {
    const fixture = setup([page('root', 'next'), page('child', null)]);
    const result = await lookupDictionary({
      client: fixture.client,
      body: { language: 'de', text: 'wort' },
    });
    expect(fixture.bodies).toEqual([
      { language: 'de', text: 'wort' },
      { language: 'de', text: 'wort', continuation: 'next' },
    ]);
    expect(result.matches.map((match) => match.entryId)).toEqual([
      'child',
      'root',
    ]);
    expect(result.entries).toHaveLength(2);
    expect(result.truncated).toBe(false);
    expect(result.continuation).toBeNull();
  });
  it('does not return partial results when a later page fails', async () => {
    const fixture = setup([
      page('root', 'next'),
      {
        error: {
          code: 'conflict',
          message: 'Dictionary changed. Retry lookup.',
        },
      },
    ]);
    await expect(
      lookupDictionary({
        client: fixture.client,
        body: { language: 'de', text: 'wort' },
      }),
    ).rejects.toThrow('Dictionary changed');
  });
  it('refuses incomplete responses with no continuation', async () => {
    const fixture = setup([{ ...page('root', null), truncated: true }]);
    await expect(
      lookupDictionary({
        client: fixture.client,
        body: { language: 'de', text: 'wort' },
      }),
    ).rejects.toThrow('incomplete');
  });
  it('cancels lookup when the transcript is replaced or unmounted', async () => {
    const fixture = setup([page('root', 'next'), page('child', null)]);
    const controller = new AbortController();
    fixture.fetcher.mockImplementationOnce(async () => {
      controller.abort();
      return new Response(JSON.stringify(page('root', 'next')));
    });
    await expect(
      lookupDictionary({
        client: fixture.client,
        body: { language: 'de', text: 'wort' },
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(fixture.fetcher).toHaveBeenCalledTimes(1);
  });
});
