import { describe, expect, it } from 'vitest';
import {
  dictionaryListQuerySchema,
  matchDictionary,
  type DictionaryMatchingEntry,
  type DictionaryMatchPosition,
} from './dictionary.js';
const entry = (id: string, name = id): DictionaryMatchingEntry => ({
  id,
  name,
  language: 'de',
  parentId: null,
  forms: [],
});
function complete(
  text: string,
  entries: DictionaryMatchingEntry[],
  limits = { workLimit: 10000, matchLimit: 100 },
) {
  let position: DictionaryMatchPosition | undefined;
  const matches = [] as ReturnType<typeof matchDictionary>['matches'];
  let pages = 0;
  do {
    const page = matchDictionary(text, 'de', entries, {
      ...limits,
      ...(position ? { position } : {}),
    });
    matches.push(...page.matches);
    position = page.nextPosition ?? undefined;
    expect(++pages).toBeLessThan(10000);
  } while (position);
  return { matches, pages };
}
describe('complete dictionary matching', () => {
  it('requires a language for dictionary browsing', () => {
    expect(dictionaryListQuerySchema.safeParse({}).success).toBe(false);
    expect(dictionaryListQuerySchema.parse({ language: 'de' }).limit).toBe(50);
  });
  it('finds the last entry in a 10,000-entry dictionary regardless of order', () => {
    const entries = Array.from({ length: 9999 }, (_, i) => entry(`unused${i}`));
    const text =
      'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen target';
    for (const items of [
      [...entries, entry('target')],
      [entry('target'), ...entries],
    ]) {
      const result = complete(text, items);
      expect(result.matches.map((m) => m.entryId)).toEqual(['target']);
      expect(result.pages).toBeGreaterThan(1);
    }
  });
  it('returns more than 1,000 occurrences of a single form without loss or duplicates', () => {
    const result = complete('wort '.repeat(1501), [entry('wort')]);
    expect(result.matches).toHaveLength(1501);
    expect(new Set(result.matches.map((m) => m.ranges[0]!.start)).size).toBe(
      1501,
    );
  });
  it('resumes within branching gap patterns, preserving overlaps and exact offsets', () => {
    const entries = [
      { ...entry('pattern'), forms: [{ parts: ['a', 'a', 'a'], maxGap: 2 }] },
    ];
    const text = 'a a a a a a a a';
    const expected = [];
    for (let a = 0; a < 8; a++)
      for (let b = a + 1; b <= Math.min(7, a + 3); b++)
        for (let c = b + 1; c <= Math.min(7, b + 3); c++)
          expected.push([a * 2, b * 2, c * 2]);
    const result = complete(text, entries, { workLimit: 7, matchLimit: 2 });
    expect(result.matches.map((m) => m.ranges.map((r) => r.start))).toEqual(
      expected,
    );
  });
  it('retains individual and discontinuous matches but excludes gaps, sentence crossings and other languages', () => {
    const items = [
      entry('habe'),
      {
        ...entry('perfect'),
        parentId: 'sehen',
        forms: [{ parts: ['habe', 'gesehen'], maxGap: 1 }],
      },
      { ...entry('foreign', 'habe'), language: 'es' },
    ];
    const result = complete(
      'Ich habe es gesehen. Ich habe es nie gesehen. habe. gesehen',
      items,
      { workLimit: 5, matchLimit: 1 },
    );
    expect(
      result.matches
        .filter((m) => m.entryId === 'perfect')
        .map((m) => m.ranges),
    ).toEqual([
      [
        { start: 4, end: 8 },
        { start: 12, end: 19 },
      ],
    ]);
    expect(result.matches.filter((m) => m.entryId === 'habe')).toHaveLength(3);
    expect(result.matches.some((m) => m.entryId === 'foreign')).toBe(false);
    expect(
      result.matches.find((m) => m.entryId === 'perfect')!.sortKey,
    ).toEqual([0, 2]);
  });
});
