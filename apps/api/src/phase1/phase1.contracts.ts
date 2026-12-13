import {
  hintUsedPayloadSchema,
  taskKeywordsSchema,
  languageSwitchPayloadSchema,
  learningCandidatePayloadSchema,
  taskCompletionRequestedPayloadSchema,
  taskCriterionCompletedPayloadSchema,
  userSavedVocabularyPayloadSchema,
} from '@language-learner/backend';
import { z } from 'zod';

export const learnerInputSchema = z.strictObject({
  primaryLanguage: z.string().min(2).max(35),
  targetLanguage: z.string().min(2).max(35),
  approximateLevel: z.enum([
    'beginner',
    'elementary',
    'intermediate',
    'upper_intermediate',
    'advanced',
  ]),
  tutorSpeechSpeed: z.enum(['slow', 'normal']),
  correctionPreference: z.enum(['minimal', 'balanced', 'frequent']),
});

export const createSessionInputSchema = z.strictObject({
  taskId: z.string().uuid(),
  conversationMode: z.enum(['speech', 'text']).default('speech'),
});

const approximateLevelSchema = z.enum([
  'beginner',
  'elementary',
  'intermediate',
  'upper_intermediate',
  'advanced',
]);

export const taskCriterionInputSchema = z.union([
  z.string().trim().min(3).max(300),
  z.strictObject({
    description: z.string().trim().min(3).max(300),
    required: z.boolean(),
  }),
]);

const taskCriteriaInputSchema = z
  .array(taskCriterionInputSchema)
  .min(1)
  .max(8)
  .refine(
    (items) =>
      new Set(
        items.map((item) =>
          typeof item === 'string' ? item : item.description,
        ),
      ).size === items.length,
    { message: 'Completion goals must be unique' },
  );

export const createTaskInputSchema = z.strictObject({
  keywords: taskKeywordsSchema.optional(),
  title: z.string().trim().min(3).max(120),
  scenario: z.string().trim().min(10).max(1_000),
  learnerRole: z.string().trim().min(2).max(120),
  tutorRole: z.string().trim().min(2).max(120),
  objective: z.string().trim().min(5).max(500),
  approximateLevel: approximateLevelSchema,
  criteria: taskCriteriaInputSchema,
});

export const updateTaskInputSchema = createTaskInputSchema.extend({
  version: z.number().int().positive(),
});

export const idempotencyKeySchema = z.string().min(1).max(200);

export const turnInputSchema = z.strictObject({
  id: z.string().uuid(),
  speaker: z.enum(['learner', 'tutor']),
  startedAtMs: z.number().int().nonnegative(),
  endedAtMs: z.number().int().nonnegative(),
  detectedLanguage: z.string().max(35).nullable(),
  liveTranscript: z.string().max(20_000),
  evaluationTranscript: z.string().max(20_000).nullable().default(null),
  audioReferenceId: z.string().uuid().nullable().default(null),
  metadata: z.record(z.string(), z.unknown()).default({}),
});

const eventIdentity = {
  clientEventId: z.string().uuid(),
};

export const sessionEventInputSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...eventIdentity,
    type: z.literal('hint_used'),
    turnId: z.string().uuid().nullable().default(null),
    payload: hintUsedPayloadSchema,
  }),
  z.strictObject({
    ...eventIdentity,
    type: z.literal('task_criterion_completed'),
    turnId: z.string().uuid().nullable().default(null),
    payload: taskCriterionCompletedPayloadSchema,
  }),
  z.strictObject({
    ...eventIdentity,
    type: z.literal('user_saved_vocabulary'),
    turnId: z.string().uuid().nullable().default(null),
    payload: userSavedVocabularyPayloadSchema,
  }),
  z.strictObject({
    ...eventIdentity,
    type: z.literal('task_completion_requested'),
    turnId: z.null().default(null),
    payload: taskCompletionRequestedPayloadSchema,
  }),
  z.strictObject({
    ...eventIdentity,
    type: z.literal('language_switch'),
    turnId: z.string().uuid().nullable().default(null),
    payload: languageSwitchPayloadSchema,
  }),
]);

export const endSessionInputSchema = z.strictObject({
  reason: z.enum(['natural', 'learner_exit', 'time_limit', 'failure']),
});

export const uuidPathParameterSchema = z.string().uuid();

export const learnerResponseSchema = learnerInputSchema.extend({
  id: z.string().uuid(),
  ownerUserId: z.string().uuid(),
});

export const taskCriterionResponseSchema = z.strictObject({
  id: z.string().uuid(),
  key: z.string(),
  description: z.string(),
  required: z.boolean(),
  position: z.number().int().positive(),
});

export const taskResponseSchema = z.strictObject({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  type: z.literal('roleplay'),
  title: z.string(),
  scenario: z.string(),
  primaryLanguage: z.string(),
  targetLanguage: z.string(),
  approximateLevel: z.string(),
  learnerRole: z.string(),
  tutorRole: z.string(),
  objective: z.string(),
  criteria: z.array(taskCriterionResponseSchema),
  targetConcepts: z.array(z.string()),
  keywords: taskKeywordsSchema.optional(),
  published: z.boolean(),
});

export const taskSnapshotResponseSchema = taskResponseSchema.omit({
  approximateLevel: true,
  targetConcepts: true,
  published: true,
});

export const turnResponseSchema = turnInputSchema.extend({
  sequence: z.number().int().nonnegative().nullable().optional(),
});
const eventResponseIdentity = {
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
};
export const sessionEventResponseSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...eventResponseIdentity,
    type: z.literal('hint_used'),
    turnId: z.string().uuid().nullable(),
    payload: hintUsedPayloadSchema,
  }),
  z.strictObject({
    ...eventResponseIdentity,
    type: z.literal('learning_candidate'),
    turnId: z.string().uuid(),
    payload: learningCandidatePayloadSchema,
  }),
  z.strictObject({
    ...eventResponseIdentity,
    type: z.literal('task_criterion_completed'),
    turnId: z.string().uuid().nullable(),
    payload: taskCriterionCompletedPayloadSchema,
  }),
  z.strictObject({
    ...eventResponseIdentity,
    type: z.literal('user_saved_vocabulary'),
    turnId: z.string().uuid().nullable(),
    payload: userSavedVocabularyPayloadSchema,
  }),
  z.strictObject({
    ...eventResponseIdentity,
    type: z.literal('task_completion_requested'),
    turnId: z.null(),
    payload: taskCompletionRequestedPayloadSchema,
  }),
  z.strictObject({
    ...eventResponseIdentity,
    type: z.literal('language_switch'),
    turnId: z.string().uuid().nullable(),
    payload: languageSwitchPayloadSchema,
  }),
]);

export const sessionResponseSchema = z.strictObject({
  id: z.string().uuid(),
  conversationMode: z.enum(['speech', 'text']).default('speech'),
  learnerId: z.string().uuid(),
  ownerUserId: z.string().uuid(),
  task: taskSnapshotResponseSchema,
  status: z.enum([
    'created',
    'active',
    'ending',
    'awaiting_evaluation',
    'evaluating',
    'review_ready',
    'completed',
    'failed',
  ]),
  version: z.number().int().positive(),
  startedAt: z.string().datetime().nullable(),
  endedAt: z.string().datetime().nullable(),
  taskOutcome: z
    .enum(['completed', 'partially_completed', 'abandoned', 'timed_out'])
    .nullable(),
  turns: z.array(turnResponseSchema),
  events: z.array(sessionEventResponseSchema),
  completedCriterionIds: z.array(z.string().uuid()),
});

export const sessionListItemResponseSchema = z.strictObject({
  id: z.string().uuid(),
  taskTitle: z.string(),
  conversationMode: z.enum(['speech', 'text']).default('speech'),
  status: sessionResponseSchema.shape.status,
  taskOutcome: sessionResponseSchema.shape.taskOutcome,
  startedAt: z.string().datetime().nullable(),
  endedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const sessionListResponseSchema = z.strictObject({
  items: z.array(sessionListItemResponseSchema),
});

export const eventIngestionResponseSchema = z.strictObject({
  inserted: z.boolean(),
});

export const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string(),
  }),
});
