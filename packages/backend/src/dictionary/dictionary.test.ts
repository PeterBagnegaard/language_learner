import { describe, expect, it } from 'vitest';
import {
  validateDictionaryParent,
  dictionaryInputSchema,
  matchDictionary,
  type DictionaryEntry,
} from './dictionary.js';
const entry = (
  language: string,
  name: string,
  patterns: string[],
  id = name,
): DictionaryEntry => ({
  id,
  language,
  name,
  revision: 1,
  parentId: null,
  description: 'Shared notes',
  forms: patterns
    .filter((pattern) => pattern !== name)
    .map((pattern) => ({
      parts: pattern.split(' … '),
      maxGap: 8,
    })),
});
const words = (
  text: string,
  match: ReturnType<typeof matchDictionary>['matches'][number],
) => match.ranges.map((range) => text.slice(range.start, range.end));
describe('personal dictionary matching', () => {
  it('shares Danish notes across whole-word forms without matching substrings', () => {
    const item = entry('da', 'skole', [
      'skole',
      'skolen',
      'skoler',
      'skolerne',
    ]);
    const result = matchDictionary(
      'Jeg går ikke i skole. Skolen og skolerne, ikke højskole.',
      'da',
      [item],
    );
    expect(result.matches.map((match) => match.entryId)).toEqual([
      'skole',
      'skole',
      'skole',
    ]);
  });
  it('retains Spanish phrase and individual matches', () => {
    const text = 'Voy a ser médico';
    const result = matchDictionary(text, 'es', [
      entry('es', 'ser', ['voy a ser', 'ser']),
      entry('es', 'ir', ['voy']),
      entry('es', 'a', ['a']),
    ]);
    expect(
      result.matches
        .filter((match) => match.ranges.some((range) => range.start === 0))
        .map((match) => match.entryId),
    ).toEqual(['ir', 'ser']);
    expect(
      words(text, result.matches.find((match) => match.ranges.length > 1)!),
    ).toEqual(['Voy', 'a', 'ser']);
  });
  it('excludes gap words while retaining German individual matches', () => {
    const text = 'Ich habe es gesehen';
    const result = matchDictionary(text, 'de', [
      entry('de', 'sehen', ['habe … gesehen', 'gesehen']),
      entry('de', 'haben', ['habe']),
    ]);
    expect(
      words(text, result.matches.find((match) => match.ranges.length > 1)!),
    ).toEqual(['habe', 'gesehen']);
    expect(
      result.matches.some((match) =>
        match.ranges.some((range) => range.start === 9),
      ),
    ).toBe(false);
    expect(result.matches).toHaveLength(3);
  });
  it('bounds gaps and sentence crossings, including lowercase and newlines', () => {
    const item = entry('de', 'sehen', ['habe … gesehen']);
    item.forms[0]!.maxGap = 1;
    for (const text of [
      'habe es nie gesehen',
      'habe. gesehen',
      'habe\ngesehen',
    ])
      expect(matchDictionary(text, 'de', [item]).matches).toHaveLength(0);
    expect(matchDictionary('habe gesehen', 'de', [item]).matches).toHaveLength(
      1,
    );
  });
  it('retains original Unicode offsets and accents', () => {
    const text = '😀 cafe\u0301 café cafe';
    const result = matchDictionary(text, 'es', [entry('es', 'café', ['café'])]);
    expect(result.matches.map((match) => words(text, match))).toEqual([
      ['cafe\u0301'],
      ['café'],
    ]);
  });
  it('keeps ambiguous and repeated occurrences and separates languages', () => {
    const result = matchDictionary('fui fui', 'es', [
      entry('es', 'ser', ['fui']),
      entry('es', 'ir', ['fui']),
      entry('de', 'other', ['fui']),
    ]);
    expect(result.matches).toHaveLength(4);
  });
  it('honors internal literal punctuation instead of interpreting regex', () => {
    const item = entry('en', 'phrase', ['a-b']);
    expect(matchDictionary('a-b a b axb', 'en', [item]).matches).toHaveLength(
      1,
    );
  });
  it('rejects invalid forms and language tags', () => {
    const valid = {
      language: 'de',
      name: 'sehen',
      description: 'to see',
      forms: [{ parts: ['habe', 'gesehen'], maxGap: 8 }],
    };
    expect(dictionaryInputSchema.safeParse(valid).success).toBe(true);
    expect(
      dictionaryInputSchema.safeParse({ ...valid, language: 'not_a_tag' })
        .success,
    ).toBe(false);
    expect(
      dictionaryInputSchema.safeParse({
        ...valid,
        forms: [{ parts: [''], maxGap: 100 }],
      }).success,
    ).toBe(false);
  });
  it('bounds combinatorial matching and discloses truncation', () => {
    const result = matchDictionary('a '.repeat(300), 'en', [
      entry('en', 'a', ['a … a … a … a']),
    ]);
    expect(result.truncated).toBe(true);
    expect(result.matches.length).toBeLessThanOrEqual(1000);
  });
});

describe('dictionary hierarchy', () => {
  it('validates ownership-scoped parents, same language, no grandchildren or cycles', () => {
    const root = entry('de', 'haben', ['haben']);
    const child = { ...entry('de', 'habe', ['habe']), parentId: root.id };
    expect(() =>
      validateDictionaryParent(child, child.id, [root]),
    ).not.toThrow();
    expect(() => validateDictionaryParent(child, child.id, [])).toThrow();
    expect(() =>
      validateDictionaryParent({ ...child, language: 'es' }, child.id, [root]),
    ).toThrow();
    expect(() =>
      validateDictionaryParent({ ...child, parentId: child.id }, child.id, [
        root,
        child,
      ]),
    ).toThrow();
    expect(() =>
      validateDictionaryParent({ ...root, parentId: child.id }, root.id, [
        root,
        child,
      ]),
    ).toThrow();
    expect(() =>
      validateDictionaryParent(
        { ...entry('de', 'other', ['other']), parentId: child.id },
        null,
        [root, child],
      ),
    ).toThrow();
  });
  it('puts children before roots, then shorter matches first', () => {
    const roots = [
      entry('de', 'haben', ['habe']),
      entry('de', 'sehen', ['gesehen']),
    ];
    const children = [
      { ...entry('de', 'habe', ['habe']), parentId: 'haben' },
      { ...entry('de', 'perfect', ['habe … gesehen']), parentId: 'sehen' },
    ];
    expect(
      matchDictionary('Ich habe es gesehen', 'de', [
        ...roots,
        ...children,
      ]).matches.map((match) => match.entryId),
    ).toEqual(['habe', 'perfect', 'haben', 'sehen']);
  });
});
