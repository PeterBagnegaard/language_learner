import { z } from 'zod';
import { DomainError } from '../shared/domain-error.js';

export const dictionaryLanguageSchema = z
  .string()
  .min(2)
  .max(64)
  .refine((value) => {
    try {
      return Intl.getCanonicalLocales(value).length === 1;
    } catch {
      return false;
    }
  }, 'Use a valid language tag, such as de or es')
  .transform((value) => Intl.getCanonicalLocales(value)[0]!);
export const dictionaryFormSchema = z
  .strictObject({
    parts: z.array(z.string().trim().min(1).max(200)).min(1).max(8),
    maxGap: z.number().int().min(0).max(20).default(8),
  })
  .refine(
    (form) =>
      form.parts.every(
        (part) => !/…|\.\.\./u.test(part) && /[\p{L}\p{N}]/u.test(part),
      ),
    'Each part must contain words; separate gap parts with an ellipsis',
  );
export const dictionaryInputSchema = z.strictObject({
  parentId: z.string().uuid().nullable().default(null),
  language: dictionaryLanguageSchema,
  name: z.string().trim().min(1).max(200),
  description: z
    .string()
    .trim()
    .min(1, 'Please fill in this field.')
    .max(100000),
  forms: z.array(dictionaryFormSchema).max(100),
});
export type DictionaryInput = z.infer<typeof dictionaryInputSchema>;
export const dictionaryEntrySchema = dictionaryInputSchema.extend({
  // Older entries may have an empty description; new writes must provide one.
  description: z.string().max(100000),
  id: z.string().uuid(),
  revision: z.number().int().positive(),
});
export type DictionaryEntry = z.infer<typeof dictionaryEntrySchema>;
export const dictionaryListQuerySchema = z.strictObject({
  q: z.string().trim().max(200).default(''),
  page: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  language: dictionaryLanguageSchema,
  rootOnly: z.enum(['true', 'false']).default('false'),
  parentId: z.string().uuid().optional(),
});
export type DictionaryListQuery = z.infer<typeof dictionaryListQuerySchema>;
export const dictionaryListItemSchema = dictionaryEntrySchema.extend({
  parentName: z.string().nullable(),
  childCount: z.number().int().nonnegative(),
});
export type DictionaryListItem = z.infer<typeof dictionaryListItemSchema>;
export const dictionaryListResultSchema = z.strictObject({
  items: z.array(dictionaryListItemSchema),
  nextPage: z.number().int().nonnegative().nullable(),
});
export const dictionaryTokenSchema = z.strictObject({
  text: z.string(),
  start: z.number().int(),
  end: z.number().int(),
  sentence: z.number().int(),
});
export const dictionaryMatchSchema = z.strictObject({
  entryId: z.string(),
  sortKey: z.tuple([z.number(), z.number()]),
  formIndex: z.number().int(),
  ranges: z.array(
    z.strictObject({ start: z.number().int(), end: z.number().int() }),
  ),
});
export type DictionaryMatch = z.infer<typeof dictionaryMatchSchema>;
export const dictionaryMatchInputSchema = z.strictObject({
  language: dictionaryLanguageSchema,
  text: z.string().max(20000),
  continuation: z.string().max(100000).optional(),
});
export const dictionaryMatchResultSchema = z.strictObject({
  sentences: z.array(
    z.strictObject({ start: z.number().int(), end: z.number().int() }),
  ),
  tokens: z.array(dictionaryTokenSchema),
  matches: z.array(dictionaryMatchSchema),
  truncated: z.boolean(),
});
export const dictionaryLookupResultSchema = dictionaryMatchResultSchema.extend({
  entries: z.array(dictionaryListItemSchema),
  continuation: z.string().nullable(),
});

export function dictionaryTokens(text: string, language: string) {
  const tokens: z.infer<typeof dictionaryTokenSchema>[] = [];
  let sentence = 0;
  for (const chunk of new Intl.Segmenter(language, {
    granularity: 'sentence',
  }).segment(text)) {
    for (const word of new Intl.Segmenter(language, {
      granularity: 'word',
    }).segment(chunk.segment)) {
      if (word.isWordLike)
        tokens.push({
          text: word.segment,
          start: chunk.index + word.index,
          end: chunk.index + word.index + word.segment.length,
          sentence,
        });
    }
    sentence++;
  }
  return tokens;
}

// A continuation stores the next candidate at each depth, not a count of results
// to replay. Even a single highly ambiguous pattern can resume without rescanning.
export const dictionaryMatchPositionSchema = z.strictObject({
  entry: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  form: z.number().int().min(0).max(100),
  stack: z
    .array(
      z.strictObject({
        next: z.number().int().min(0).max(20000),
        indices: z.array(z.number().int().min(0).max(20000)).max(1600),
      }),
    )
    .max(8)
    .nullable(),
});
export type DictionaryMatchPosition = z.infer<
  typeof dictionaryMatchPositionSchema
>;
export type DictionaryMatchingEntry = Pick<
  DictionaryEntry,
  'id' | 'language' | 'name' | 'forms' | 'parentId'
>;

/** Offsets are UTF-16 indices into the unchanged source string, shared with JS clients. */
export function matchDictionary(
  text: string,
  language: string,
  entries: DictionaryMatchingEntry[],
  options: {
    position?: DictionaryMatchPosition;
    workLimit?: number;
    matchLimit?: number;
  } = {},
) {
  const tokens = dictionaryTokens(text, language);
  const normalize = (value: string) =>
    value.normalize('NFC').toLocaleLowerCase(language);
  const values = tokens.map((token) => normalize(token.text));
  const positions = new Map<string, number[]>();
  values.forEach((value, index) => {
    const occurrences = positions.get(value) ?? [];
    occurrences.push(index);
    positions.set(value, occurrences);
  });
  const lowerBound = (items: number[], value: number) => {
    let low = 0,
      high = items.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (items[mid]! < value) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  const matches: DictionaryMatch[] = [];
  const state: DictionaryMatchPosition = options.position
    ? {
        ...options.position,
        stack:
          options.position.stack?.map((frame) => ({
            next: frame.next,
            indices: [...frame.indices],
          })) ?? null,
      }
    : { entry: 0, form: 0, stack: null };
  let budget = options.workLimit ?? 10000;
  const matchLimit = options.matchLimit ?? 100;
  if (budget < 2 || matchLimit < 1) throw new Error('Invalid matcher limits');
  while (state.entry < entries.length) {
    if (budget-- <= 0 || matches.length >= matchLimit) break;
    const entry = entries[state.entry]!;
    if (entry.language.toLowerCase() !== language.toLowerCase()) {
      state.entry++;
      state.form = 0;
      state.stack = null;
      continue;
    }
    const patterns = [
      { formIndex: -1, parts: [entry.name], maxGap: 0 },
      ...entry.forms.map((form, formIndex) => ({ ...form, formIndex })),
    ];
    if (state.form >= patterns.length) {
      state.entry++;
      state.form = 0;
      state.stack = null;
      continue;
    }
    const form = patterns[state.form]!;
    const compiled: { values: string[]; literal: string }[] = form.parts.map(
      (part) => {
        const words = dictionaryTokens(part, language);
        return {
          values: words.map((token) => normalize(token.text)),
          literal: words.length
            ? normalize(part.slice(words[0]!.start, words.at(-1)!.end)).replace(
                /\s+/gu,
                ' ',
              )
            : '',
        };
      },
    );
    state.stack ??= [{ next: 0, indices: [] }];
    while (state.stack.length && budget > 0 && matches.length < matchLimit) {
      budget--;
      const depth: number = state.stack.length - 1;
      const frame: NonNullable<DictionaryMatchPosition['stack']>[number] =
        state.stack[depth]!;
      const part: { values: string[]; literal: string } | undefined =
        compiled[depth];
      // Cursor state is untrusted: never use it to index outside this input.
      if (!part || frame.indices.some((index) => !tokens[index]))
        throw new DomainError(
          'invalid_command',
          'Invalid dictionary continuation. Retry lookup.',
        );
      const candidates: number[] = positions.get(part.values[0] ?? '') ?? [];
      const start: number | undefined = candidates[frame.next];
      const previous = frame.indices.at(-1);
      const maxStart =
        previous === undefined ? tokens.length - 1 : previous + 1 + form.maxGap;
      if (start === undefined || start > maxStart) {
        state.stack.pop();
        continue;
      }
      frame.next++;
      const end = start + part.values.length - 1;
      if (
        !tokens[end] ||
        (previous !== undefined && start <= previous) ||
        tokens[end]!.sentence !== tokens[frame.indices[0] ?? start]!.sentence ||
        !part.values.every((value, offset) => values[start + offset] === value)
      )
        continue;
      if (
        normalize(text.slice(tokens[start]!.start, tokens[end]!.end)).replace(
          /\s+/gu,
          ' ',
        ) !== part.literal
      )
        continue;
      if (
        previous !== undefined &&
        /[.!?。！？\r\n]/u.test(
          text.slice(tokens[previous]!.end, tokens[start]!.start),
        )
      )
        continue;
      const indices = [
        ...frame.indices,
        ...part.values.map((_, offset) => start + offset),
      ];
      if (depth + 1 < compiled.length) {
        const nextCandidates =
          positions.get(compiled[depth + 1]!.values[0] ?? '') ?? [];
        state.stack.push({
          next: lowerBound(nextCandidates, end + 1),
          indices,
        });
      } else {
        matches.push({
          entryId: entry.id,
          formIndex: form.formIndex,
          sortKey: [Number(!entry.parentId), indices.length],
          ranges: indices.map((index) => ({
            start: tokens[index]!.start,
            end: tokens[index]!.end,
          })),
        });
      }
    }
    if (state.stack.length) break;
    state.stack = null;
    state.form++;
  }
  matches.sort(
    (a, b) => a.sortKey[0] - b.sortKey[0] || a.sortKey[1] - b.sortKey[1],
  );
  const sentences = [
    ...new Intl.Segmenter(language, { granularity: 'sentence' }).segment(text),
  ].map((sentence) => ({
    start: sentence.index,
    end: sentence.index + sentence.segment.length,
  }));
  const nextPosition = state.entry < entries.length ? state : null;
  return {
    tokens,
    matches,
    truncated: nextPosition !== null,
    sentences,
    nextPosition,
  };
}

/** Validate a two-level, same-language hierarchy inside the owner transaction. */
export function validateDictionaryParent(
  input: DictionaryInput,
  id: string | null,
  entries: DictionaryEntry[],
) {
  const children = entries.filter(
    (entry) => entry.parentId === id && id !== null,
  );
  if (input.parentId) {
    const parent = entries.find((entry) => entry.id === input.parentId);
    if (
      !parent ||
      parent.id === id ||
      parent.parentId ||
      parent.language !== input.language
    )
      throw new DomainError(
        'invalid_command',
        'Choose a main entry in the same language. An entry cannot be its own parent.',
      );
    if (children.length)
      throw new DomainError(
        'conflict',
        'Reassign or make the children independent before turning this main entry into a child.',
      );
  }
  if (children.some((child) => child.language !== input.language))
    throw new DomainError(
      'conflict',
      'A main entry must keep the same language as its children.',
    );
}
