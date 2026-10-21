import { z } from 'zod';
import { DomainError } from '../shared/domain-error.js';

export const taskKeywordSchema = z.strictObject({
  target: z.string().trim().min(1).max(300),
  meaning: z.string().trim().min(1).max(300),
});
export const taskKeywordsSchema = z.array(taskKeywordSchema).max(50);
export type TaskKeyword = z.infer<typeof taskKeywordSchema>;
export const keywordGenerationInputSchema = z.strictObject({
  title: z.string().trim().max(120),
  scenario: z.string().trim().min(10).max(1_000),
  objective: z.string().trim().max(500),
  learnerRole: z.string().trim().max(120),
  tutorRole: z.string().trim().max(120),
  meaning: z.string().trim().min(1).max(300).optional(),
});
export const keywordAdditionSchema = z.strictObject({
  meaning: taskKeywordSchema.shape.meaning.optional(),
});
export const keywordsResponseSchema = z.strictObject({
  items: taskKeywordsSchema,
});
export type KeywordGenerationContext = z.infer<
  typeof keywordGenerationInputSchema
> & {
  primaryLanguage: string;
  targetLanguage: string;
};
export interface TaskKeywordProvider {
  generate(context: KeywordGenerationContext): Promise<TaskKeyword[]>;
}

export function mergeTaskKeywords(
  current: TaskKeyword[],
  additions: TaskKeyword[],
): TaskKeyword[] {
  const result = [...current];
  for (const item of additions) {
    if (
      !result.some(
        (existing) =>
          existing.target === item.target && existing.meaning === item.meaning,
      )
    )
      result.push(item);
  }
  if (result.length > 50)
    throw new DomainError(
      'invalid_command',
      'A task can have at most 50 keywords',
    );
  return taskKeywordsSchema.parse(result);
}
