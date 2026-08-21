import { z } from 'zod';

const languageTag = z
  .string()
  .min(2)
  .max(35)
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);
const boundedText = (maximum: number) => z.string().min(1).max(maximum);
const timestampMs = z.number().int().nonnegative();
const evidenceTurnIds = z.array(z.string().uuid()).max(20);

export const hintUsedPayloadSchema = z.strictObject({
  hintType: z.enum([
    'lexical',
    'translation',
    'grammar',
    'comprehension',
    'pronunciation',
    'sentence_starter',
  ]),
  requestedBy: z.enum(['learner', 'tutor']),
  sourceLanguage: languageTag.nullable().default(null),
  sourceExpression: z.string().max(500).nullable().default(null),
  targetLanguage: languageTag.nullable().default(null),
  targetExpression: z.string().max(500).nullable().default(null),
  timestampMs: timestampMs.nullable().default(null),
});

export const learningCandidatePayloadSchema = z.strictObject({
  candidateType: z.enum([
    'grammar',
    'vocabulary_gap',
    'word_choice',
    'syntax',
    'comprehension',
    'fluency',
    'pronunciation',
  ]),
  observedText: z.string().max(2_000).nullable().default(null),
  suggestedText: z.string().max(2_000).nullable().default(null),
  concept: z.string().max(300).nullable().default(null),
  confidence: z.number().min(0).max(1),
  startTimestampMs: timestampMs.nullable().default(null),
  endTimestampMs: timestampMs.nullable().default(null),
  impact: z.enum(['non_blocking', 'blocking']).default('non_blocking'),
});

export const taskCriterionCompletedPayloadSchema = z.strictObject({
  criterionId: z.string().uuid(),
  evidenceTurnIds,
  confidence: z.number().min(0).max(1),
});

export const userSavedVocabularyPayloadSchema = z.strictObject({
  expression: boundedText(500),
  language: languageTag,
  context: z.string().max(2_000).nullable().default(null),
  reason: z.literal('explicit_user_save'),
});

export const taskCompletionRequestedPayloadSchema = z.strictObject({
  reason: z.enum(['natural_completion', 'learner_request', 'tutor_judgment']),
  evidenceTurnIds: evidenceTurnIds.default([]),
});

export const languageSwitchPayloadSchema = z.strictObject({
  fromLanguage: languageTag,
  toLanguage: languageTag,
  reason: z.enum(['learner_help', 'learner_choice', 'tutor_choice', 'unknown']),
  timestampMs: timestampMs.nullable().default(null),
});

export const sessionEventTypes = [
  'hint_used',
  'learning_candidate',
  'task_criterion_completed',
  'user_saved_vocabulary',
  'task_completion_requested',
  'language_switch',
] as const;
export type SessionEventType = (typeof sessionEventTypes)[number];

type EventBase = {
  id: string;
  turnId: string | null;
  createdAt: Date;
};

export type SessionEvent = EventBase &
  (
    | {
        type: 'hint_used';
        payload: z.infer<typeof hintUsedPayloadSchema>;
      }
    | {
        type: 'learning_candidate';
        payload: z.infer<typeof learningCandidatePayloadSchema>;
      }
    | {
        type: 'task_criterion_completed';
        payload: z.infer<typeof taskCriterionCompletedPayloadSchema>;
      }
    | {
        type: 'user_saved_vocabulary';
        payload: z.infer<typeof userSavedVocabularyPayloadSchema>;
      }
    | {
        type: 'task_completion_requested';
        payload: z.infer<typeof taskCompletionRequestedPayloadSchema>;
      }
    | {
        type: 'language_switch';
        payload: z.infer<typeof languageSwitchPayloadSchema>;
      }
  );

const storedEventIdentity = {
  id: z.string().min(1).max(200),
  createdAt: z.date(),
};

export const sessionEventSchema: z.ZodType<SessionEvent> = z.discriminatedUnion(
  'type',
  [
    z.strictObject({
      ...storedEventIdentity,
      type: z.literal('hint_used'),
      turnId: z.string().nullable(),
      payload: hintUsedPayloadSchema,
    }),
    z.strictObject({
      ...storedEventIdentity,
      type: z.literal('learning_candidate'),
      turnId: z.string(),
      payload: learningCandidatePayloadSchema,
    }),
    z.strictObject({
      ...storedEventIdentity,
      type: z.literal('task_criterion_completed'),
      turnId: z.string().nullable(),
      payload: taskCriterionCompletedPayloadSchema,
    }),
    z.strictObject({
      ...storedEventIdentity,
      type: z.literal('user_saved_vocabulary'),
      turnId: z.string().nullable(),
      payload: userSavedVocabularyPayloadSchema,
    }),
    z.strictObject({
      ...storedEventIdentity,
      type: z.literal('task_completion_requested'),
      turnId: z.null(),
      payload: taskCompletionRequestedPayloadSchema,
    }),
    z.strictObject({
      ...storedEventIdentity,
      type: z.literal('language_switch'),
      turnId: z.string().nullable(),
      payload: languageSwitchPayloadSchema,
    }),
  ],
);
