import { matchDictionaryText, type Options } from './generated/sdk.gen.js';
import type {
  DictionaryLookup,
  MatchDictionaryTextData,
} from './generated/types.gen.js';

/** Shared by web and native clients: partial pages are never returned as complete. */
export async function lookupDictionary(
  options: Omit<Options<MatchDictionaryTextData, false>, 'body'> & {
    body: Omit<NonNullable<MatchDictionaryTextData['body']>, 'continuation'>;
  },
): Promise<DictionaryLookup> {
  let continuation: string | undefined;
  let result: DictionaryLookup | undefined;
  const entries = new Map<string, DictionaryLookup['entries'][number]>();
  do {
    if (options.signal?.aborted) throw new Error('Dictionary lookup cancelled');
    const response = await matchDictionaryText({
      ...options,
      body: { ...options.body, ...(continuation ? { continuation } : {}) },
    });
    if (options.signal?.aborted) throw new Error('Dictionary lookup cancelled');
    if (response.error) throw new Error(response.error.error.message);
    const page = response.data;
    if (!page || page.truncated !== (page.continuation !== null))
      throw new Error('Dictionary lookup is incomplete. Please retry.');
    if (page.continuation && page.continuation === continuation)
      throw new Error('Dictionary lookup did not advance. Please retry.');
    for (const entry of page.entries) entries.set(entry.id, entry);
    if (!result) result = { ...page, matches: [...page.matches] };
    else result.matches.push(...page.matches);
    continuation = page.continuation ?? undefined;
  } while (continuation);
  // Interpret only the backend's ordering keys, not linguistic rules.
  result.matches.sort(
    (a, b) => a.sortKey[0]! - b.sortKey[0]! || a.sortKey[1]! - b.sortKey[1]!,
  );
  return {
    ...result,
    entries: [...entries.values()],
    truncated: false,
    continuation: null,
  };
}
