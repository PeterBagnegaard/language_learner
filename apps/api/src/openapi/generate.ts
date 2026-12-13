import {
  extendZodWithOpenApi,
  OpenApiGeneratorV31,
  OpenAPIRegistry,
} from '@asteasolutions/zod-to-openapi';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

extendZodWithOpenApi(z);
const {
  createSessionInputSchema,
  createTaskInputSchema,
  endSessionInputSchema,
  errorEnvelopeSchema,
  eventIngestionResponseSchema,
  idempotencyKeySchema,
  learnerInputSchema,
  learnerResponseSchema,
  sessionEventInputSchema,
  sessionEventResponseSchema,
  sessionListResponseSchema,
  sessionResponseSchema,
  taskResponseSchema,
  turnInputSchema,
  turnResponseSchema,
  updateTaskInputSchema,
} = await import('../phase1/phase1.contracts.js');
const {
  createMediaUploadInputSchema,
  finalizeMediaUploadInputSchema,
  mediaPlaybackResponseSchema,
  mediaReferenceResponseSchema,
  mediaUploadResponseSchema,
} = await import('../media/media.contracts.js');
const { realtimeToolCallInputSchema } = await import(
  '../realtime/realtime.controller.js'
);
const {
  evaluationFeedbackInputSchema,
  evaluationFeedbackResponseSchema,
  evaluationHumanReviewInputSchema,
  evaluationHumanReviewResponseSchema,
  evaluationPoliciesResponseSchema,
  evaluationRerunInputSchema,
  evaluationRerunResponseSchema,
  evaluationTutorInputSchema,
  evaluationTutorResponseSchema,
  evaluationVersionListResponseSchema,
  sessionEvaluationResponseSchema,
} = await import('../evaluation/evaluation.contracts.js');

const {
  keywordGenerationInputSchema,
  keywordAdditionSchema,
  keywordsResponseSchema,
} = await import('@language-learner/backend');

const {
  textStartInputSchema,
  textMessageInputSchema,
  textStateResponseSchema,
} = await import('../text-conversation/text-conversation.controller.js');
const registry = new OpenAPIRegistry();
const schemas = {
  learnerInput: registry.register('LearnerInput', learnerInputSchema),
  learner: registry.register('Learner', learnerResponseSchema),
  task: registry.register('Task', taskResponseSchema),
  createTaskInput: registry.register('CreateTaskInput', createTaskInputSchema),
  updateTaskInput: registry.register('UpdateTaskInput', updateTaskInputSchema),
  session: registry.register('Session', sessionResponseSchema),
  sessions: registry.register('Sessions', sessionListResponseSchema),
  turnInput: registry.register('TurnInput', turnInputSchema),
  turn: registry.register('Turn', turnResponseSchema),
  eventInput: registry.register('SessionEventInput', sessionEventInputSchema),
  event: registry.register('SessionEvent', sessionEventResponseSchema),
  eventResult: registry.register(
    'EventIngestionResult',
    eventIngestionResponseSchema,
  ),
  error: registry.register('ErrorEnvelope', errorEnvelopeSchema),
  media: registry.register('MediaReference', mediaReferenceResponseSchema),
  mediaUpload: registry.register('MediaUpload', mediaUploadResponseSchema),
  mediaPlayback: registry.register(
    'MediaPlayback',
    mediaPlaybackResponseSchema,
  ),
  realtimeToolCall: registry.register(
    'RealtimeToolCallInput',
    realtimeToolCallInputSchema,
  ),
  sessionEvaluation: registry.register(
    'SessionEvaluation',
    sessionEvaluationResponseSchema,
  ),
  evaluationRerun: registry.register(
    'EvaluationRerun',
    evaluationRerunResponseSchema,
  ),
  evaluationRerunInput: registry.register(
    'EvaluationRerunInput',
    evaluationRerunInputSchema,
  ),
  evaluationVersions: registry.register(
    'EvaluationVersions',
    evaluationVersionListResponseSchema,
  ),
  evaluationPolicies: registry.register(
    'EvaluationPolicies',
    evaluationPoliciesResponseSchema,
  ),
  evaluationFeedbackInput: registry.register(
    'EvaluationFeedbackInput',
    evaluationFeedbackInputSchema,
  ),
  evaluationFeedback: registry.register(
    'EvaluationFeedback',
    evaluationFeedbackResponseSchema,
  ),
  evaluationHumanReviewInput: registry.register(
    'EvaluationHumanReviewInput',
    evaluationHumanReviewInputSchema,
  ),
  evaluationHumanReview: registry.register(
    'EvaluationHumanReview',
    evaluationHumanReviewResponseSchema,
  ),
  evaluationTutorInput: registry.register(
    'EvaluationTutorInput',
    evaluationTutorInputSchema,
  ),
  evaluationTutor: registry.register(
    'EvaluationTutor',
    evaluationTutorResponseSchema,
  ),
};
const bearerAuth = registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
});
const json = (schema: z.ZodType) => ({
  'application/json': { schema },
});
const errorResponse = (description: string) => ({
  description,
  content: json(schemas.error),
});
const sessionIdParameters = z.strictObject({
  sessionId: z
    .string()
    .uuid()
    .openapi({
      param: { name: 'sessionId', in: 'path' },
    }),
});
const taskIdParameters = z.strictObject({
  taskId: z
    .string()
    .uuid()
    .openapi({ param: { name: 'taskId', in: 'path' } }),
});
const secured = [{ [bearerAuth.name]: [] }];

for (const route of [
  {
    method: 'get' as const,
    suffix: '',
    operationId: 'getTextConversation',
    input: null,
    output: textStateResponseSchema,
  },
  {
    method: 'post' as const,
    suffix: '/start',
    operationId: 'startTextConversation',
    input: textStartInputSchema,
    output: schemas.session,
  },
  {
    method: 'post' as const,
    suffix: '/messages',
    operationId: 'sendTextMessage',
    input: textMessageInputSchema,
    output: schemas.session,
  },
])
  registry.registerPath({
    method: route.method,
    path: `/v1/sessions/{sessionId}/text${route.suffix}`,
    operationId: route.operationId,
    summary: route.operationId,
    security: secured,
    request: {
      params: sessionIdParameters,
      ...(route.input ? { body: { content: json(route.input) } } : {}),
    },
    responses: {
      [route.method === 'post' ? 201 : 200]: {
        description: 'Written conversation',
        content: json(route.output),
      },
      400: errorResponse('Invalid message'),
      401: errorResponse('Authentication required'),
      404: errorResponse('Session not found'),
      409: errorResponse('Conversation changed or reply pending'),
      503: errorResponse('Tutor unavailable'),
    },
  });

registry.registerPath({
  method: 'post',
  path: '/v1/task-keywords/generate',
  operationId: 'generateTaskKeywords',
  summary: 'Generate optional keywords for a draft task',
  security: secured,
  request: { body: { content: json(keywordGenerationInputSchema) } },
  responses: {
    201: {
      description: 'Keyword pairs',
      content: json(keywordsResponseSchema),
    },
    400: errorResponse('Invalid request'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Learner not found'),
    503: errorResponse('Generation unavailable'),
  },
});
registry.registerPath({
  method: 'get',
  path: '/v1/tasks/{taskId}/keywords',
  operationId: 'getTaskKeywords',
  summary: 'Get keywords for an owned task',
  security: secured,
  request: { params: taskIdParameters },
  responses: {
    200: {
      description: 'Keyword pairs',
      content: json(keywordsResponseSchema),
    },
    401: errorResponse('Authentication required'),
    404: errorResponse('Task not found'),
  },
});
registry.registerPath({
  method: 'post',
  path: '/v1/tasks/{taskId}/keywords',
  operationId: 'addTaskKeywords',
  summary: 'Generate missing task keywords or translate one supplied meaning',
  security: secured,
  request: {
    params: taskIdParameters,
    body: { content: json(keywordAdditionSchema) },
  },
  responses: {
    201: {
      description: 'Updated keyword pairs',
      content: json(keywordsResponseSchema),
    },
    400: errorResponse('Invalid request'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Task not found'),
    503: errorResponse('Generation unavailable'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/health',
  operationId: 'getHealth',
  summary: 'Get service health and implementation phase',
  responses: {
    200: {
      description: 'Service is healthy',
      content: json(
        z.strictObject({
          status: z.literal('ok'),
          phase: z.number().int(),
        }),
      ),
    },
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/tasks',
  operationId: 'createTask',
  summary: 'Create a private roleplay task for the authenticated learner',
  security: secured,
  request: { body: { content: json(schemas.createTaskInput) } },
  responses: {
    201: { description: 'Created speaking task', content: json(schemas.task) },
    400: errorResponse('Invalid task definition'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Learner profile not found'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/me/learner-profile',
  operationId: 'getLearnerProfile',
  summary: 'Get the authenticated learner profile',
  security: secured,
  responses: {
    200: { description: 'Learner profile', content: json(schemas.learner) },
    401: errorResponse('Authentication required'),
    404: errorResponse('Learner profile not found'),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/v1/me/learner-profile',
  operationId: 'updateLearnerProfile',
  summary: 'Create or replace the authenticated learner profile',
  security: secured,
  request: { body: { content: json(schemas.learnerInput) } },
  responses: {
    200: {
      description: 'Updated learner profile',
      content: json(schemas.learner),
    },
    400: errorResponse('Invalid learner profile'),
    401: errorResponse('Authentication required'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/tasks',
  operationId: 'listTasks',
  summary: 'List published speaking tasks',
  security: secured,
  responses: {
    200: {
      description: 'Published tasks',
      content: json(z.strictObject({ items: z.array(schemas.task) })),
    },
    401: errorResponse('Authentication required'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/tasks/{taskId}',
  operationId: 'getTask',
  summary: 'Get one published speaking task',
  security: secured,
  request: { params: taskIdParameters },
  responses: {
    200: { description: 'Speaking task', content: json(schemas.task) },
    400: errorResponse('Invalid task ID'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Task not found'),
  },
});

registry.registerPath({
  method: 'patch',
  path: '/v1/tasks/{taskId}',
  operationId: 'updateTask',
  summary: 'Update a task using its current version',
  security: secured,
  request: {
    params: taskIdParameters,
    body: { content: json(schemas.updateTaskInput) },
  },
  responses: {
    200: { description: 'Updated speaking task', content: json(schemas.task) },
    400: errorResponse('Invalid task definition'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Task not found'),
    409: errorResponse('Task changed since it was loaded'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions',
  operationId: 'listSessions',
  summary: 'List recent sessions owned by the authenticated learner',
  security: secured,
  responses: {
    200: {
      description: 'Owned session summaries',
      content: json(schemas.sessions),
    },
    401: errorResponse('Authentication required'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions',
  operationId: 'createSession',
  summary: 'Create an idempotent learner task session',
  security: secured,
  request: {
    headers: z.strictObject({
      'Idempotency-Key': idempotencyKeySchema.optional().openapi({
        param: { name: 'Idempotency-Key', in: 'header' },
      }),
    }),
    body: { content: json(createSessionInputSchema) },
  },
  responses: {
    201: { description: 'Created session', content: json(schemas.session) },
    400: errorResponse('Invalid session command'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Learner profile or task not found'),
    409: errorResponse('Idempotency conflict'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}',
  operationId: 'getSession',
  summary: 'Get an owned session',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    200: { description: 'Session', content: json(schemas.session) },
    400: errorResponse('Invalid session ID'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}/evaluation/versions',
  operationId: 'listSessionEvaluationVersions',
  summary: 'List immutable evaluation versions for an owned session',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    200: {
      description: 'Evaluation version summaries',
      content: json(schemas.evaluationVersions),
    },
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}/evaluation/policies',
  operationId: 'listEvaluationPolicies',
  summary: 'List versioned evaluator policies available for experiments',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    200: {
      description: 'Available evaluation policies',
      content: json(schemas.evaluationPolicies),
    },
    401: errorResponse('Authentication required'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/activate',
  operationId: 'activateSession',
  summary: 'Activate a created session',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    201: { description: 'Activated session', content: json(schemas.session) },
    400: errorResponse('Invalid command or session state'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
    409: errorResponse('Concurrent session update'),
  },
});

const evaluationFeedbackParameters = sessionIdParameters.extend({
  evaluationId: z
    .string()
    .uuid()
    .openapi({
      param: { name: 'evaluationId', in: 'path' },
    }),
});
registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/evaluation/{evaluationId}/feedback',
  operationId: 'saveEvaluationFeedback',
  summary: 'Save developer quality feedback separately from evaluation truth',
  security: secured,
  request: {
    params: evaluationFeedbackParameters,
    body: { content: json(schemas.evaluationFeedbackInput) },
  },
  responses: {
    201: {
      description: 'Saved evaluation feedback',
      content: json(schemas.evaluationFeedback),
    },
    400: errorResponse('Invalid feedback'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Evaluation or proposal not found'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/evaluation/{evaluationId}/human-review',
  operationId: 'setEvaluationHumanReview',
  summary: 'Mark an evaluation version as reviewed or representative',
  security: secured,
  request: {
    params: evaluationFeedbackParameters,
    body: { content: json(schemas.evaluationHumanReviewInput) },
  },
  responses: {
    201: {
      description: 'Saved human review status',
      content: json(schemas.evaluationHumanReview),
    },
    400: errorResponse('Invalid human review status'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Evaluation not found'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}/turns',
  operationId: 'listSessionTurns',
  summary: 'List persisted turns for an owned session',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    200: {
      description: 'Session turns',
      content: json(z.strictObject({ items: z.array(schemas.turn) })),
    },
    400: errorResponse('Invalid session ID'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/turns',
  operationId: 'addSessionTurn',
  summary: 'Persist an idempotent session turn',
  security: secured,
  request: {
    params: sessionIdParameters,
    body: { content: json(schemas.turnInput) },
  },
  responses: {
    201: { description: 'Updated session', content: json(schemas.session) },
    400: errorResponse('Invalid turn or session state'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
    409: errorResponse('Concurrent session update'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}/events',
  operationId: 'listSessionEvents',
  summary: 'List persisted structured events for an owned session',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    200: {
      description: 'Session events',
      content: json(z.strictObject({ items: z.array(schemas.event) })),
    },
    400: errorResponse('Invalid session ID'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/events',
  operationId: 'ingestSessionEvent',
  summary: 'Validate and idempotently ingest a structured session event',
  security: secured,
  request: {
    params: sessionIdParameters,
    body: { content: json(schemas.eventInput) },
  },
  responses: {
    201: {
      description: 'Event ingestion result',
      content: json(schemas.eventResult),
    },
    400: errorResponse('Invalid event or session state'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
    409: errorResponse('Concurrent session update'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/end',
  operationId: 'endSession',
  summary: 'End a session and compute its deterministic task outcome',
  security: secured,
  request: {
    params: sessionIdParameters,
    body: { content: json(endSessionInputSchema) },
  },
  responses: {
    201: { description: 'Ended session', content: json(schemas.session) },
    400: errorResponse('Invalid command or session state'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
    409: errorResponse('Concurrent session update'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}/evaluation',
  operationId: 'getSessionEvaluation',
  summary: 'Poll the latest versioned evaluation for an owned session',
  security: secured,
  request: {
    params: sessionIdParameters,
    query: z.strictObject({
      version: z.coerce.number().int().positive().optional(),
    }),
  },
  responses: {
    200: {
      description: 'Latest evaluation state and result when available',
      content: json(schemas.sessionEvaluation),
    },
    400: errorResponse('Invalid session ID'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/evaluation/rerun',
  operationId: 'rerunSessionEvaluation',
  summary: 'Queue a new evaluation version without destroying prior results',
  security: secured,
  request: {
    params: sessionIdParameters,
    body: { content: json(schemas.evaluationRerunInput) },
  },
  responses: {
    201: {
      description: 'New evaluation version queued',
      content: json(schemas.evaluationRerun),
    },
    400: errorResponse('Evaluation cannot be rerun from the current state'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
    409: errorResponse('Evaluation rerun conflicted with another command'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/evaluation/tutor',
  operationId: 'askEvaluationTutor',
  summary: 'Ask about one transcript segment from a completed review',
  security: secured,
  request: {
    params: sessionIdParameters,
    body: { content: json(schemas.evaluationTutorInput) },
  },
  responses: {
    201: {
      description: 'Grounded post-task tutor answer',
      content: json(schemas.evaluationTutor),
    },
    400: errorResponse('Evaluation is incomplete or the question is invalid'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session or transcript segment not found'),
    503: errorResponse('Evaluation tutor is temporarily unavailable'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/realtime/connection',
  operationId: 'createRealtimeConnection',
  summary: 'Mint short-lived connection material for an owned task session',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    201: {
      description: 'Short-lived realtime connection material',
      content: json(
        z.strictObject({
          applicationSessionId: z.string().uuid(),
          clientSecret: z.string(),
          expiresAt: z.number().optional(),
        }),
      ),
    },
    400: errorResponse('Session cannot be connected'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/realtime/tools',
  operationId: 'submitRealtimeToolCall',
  summary: 'Validate and apply a realtime tutor tool request',
  security: secured,
  request: {
    params: sessionIdParameters,
    body: { content: json(schemas.realtimeToolCall) },
  },
  responses: {
    201: {
      description: 'Validated tool result',
      content: json(
        z.strictObject({
          accepted: z.literal(true),
          duplicate: z.boolean(),
          eventType: z.enum([
            'hint_used',
            'task_criterion_completed',
            'user_saved_vocabulary',
            'task_completion_requested',
            'language_switch',
          ]),
          completionRequested: z.boolean(),
          providerCallId: z.string(),
        }),
      ),
    },
    400: errorResponse('Invalid tool call or session state'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
    409: errorResponse('Concurrent session update'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}/media',
  operationId: 'listSessionMedia',
  summary: 'List private media references for an owned session',
  security: secured,
  request: { params: sessionIdParameters },
  responses: {
    200: {
      description: 'Session media references',
      content: json(z.strictObject({ items: z.array(schemas.media) })),
    },
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/media/uploads',
  operationId: 'createMediaUpload',
  summary: 'Create a private pending media reference and upload URL',
  security: secured,
  request: {
    params: sessionIdParameters,
    body: { content: json(createMediaUploadInputSchema) },
  },
  responses: {
    201: {
      description: 'Pending media reference and short-lived upload URL',
      content: json(schemas.mediaUpload),
    },
    400: errorResponse('Invalid media request or session state'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Session not found'),
  },
});

const mediaIdParameters = sessionIdParameters.extend({
  mediaId: z
    .string()
    .uuid()
    .openapi({ param: { name: 'mediaId', in: 'path' } }),
});
registry.registerPath({
  method: 'post',
  path: '/v1/sessions/{sessionId}/media/{mediaId}/finalize',
  operationId: 'finalizeMediaUpload',
  summary: 'Verify and finalize an uploaded media object',
  security: secured,
  request: {
    params: mediaIdParameters,
    body: { content: json(finalizeMediaUploadInputSchema) },
  },
  responses: {
    201: {
      description: 'Finalized media reference',
      content: json(schemas.media),
    },
    400: errorResponse('Invalid or unavailable media upload'),
    401: errorResponse('Authentication required'),
    404: errorResponse('Media reference not found'),
  },
});

registry.registerPath({
  method: 'get',
  path: '/v1/sessions/{sessionId}/media/{mediaId}/playback',
  operationId: 'getMediaPlayback',
  summary: 'Create a short-lived playback URL for owned retained media',
  security: secured,
  request: {
    params: mediaIdParameters,
    query: z.object({ variant: z.enum(['auto', 'original']).optional() }),
  },
  responses: {
    200: {
      description: 'Private media reference and short-lived playback URL',
      content: json(schemas.mediaPlayback),
    },
    401: errorResponse('Authentication required'),
    404: errorResponse('Media reference not found'),
    409: errorResponse('Media is unavailable or expired'),
  },
});

const {
  dictionaryInputSchema,
  dictionaryEntrySchema,
  dictionaryListItemSchema,
  dictionaryListQuerySchema,
  dictionaryLookupResultSchema,
  dictionaryMatchInputSchema,
  dictionaryMatchResultSchema,
} = await import('@language-learner/backend');
const { dictionaryUpdateSchema, dictionaryPreviewSchema } = await import(
  '../dictionary/dictionary.controller.js'
);
const dictionaryEntry = registry.register(
  'DictionaryEntry',
  dictionaryEntrySchema,
);
const dictionaryListItem = registry.register(
  'DictionaryListItem',
  dictionaryListItemSchema,
);
const dictionaryInput = registry.register(
  'DictionaryInput',
  dictionaryInputSchema,
);
const dictionaryMatches = registry.register(
  'DictionaryMatches',
  dictionaryMatchResultSchema,
);
const dictionaryLookup = registry.register(
  'DictionaryLookup',
  dictionaryLookupResultSchema,
);
const dictionaryId = z.object({
  id: z
    .string()
    .uuid()
    .openapi({ param: { name: 'id', in: 'path' } }),
});
for (const route of [
  {
    method: 'get' as const,
    path: '/v1/dictionary',
    operationId: 'listDictionary',
    response: z.object({
      items: z.array(dictionaryListItem),
      nextPage: z.number().int().nonnegative().nullable(),
    }),
    query: dictionaryListQuerySchema,
    status: 200,
  },
  {
    method: 'post' as const,
    path: '/v1/dictionary',
    operationId: 'createDictionaryEntry',
    input: dictionaryInput,
    response: dictionaryEntry,
    status: 201,
  },
  {
    method: 'put' as const,
    path: '/v1/dictionary/{id}',
    operationId: 'updateDictionaryEntry',
    input: dictionaryUpdateSchema,
    response: dictionaryEntry,
    params: dictionaryId,
    status: 200,
  },
  {
    method: 'delete' as const,
    path: '/v1/dictionary/{id}',
    operationId: 'deleteDictionaryEntry',
    response: z.object({ deleted: z.boolean() }),
    params: dictionaryId,
    status: 200,
  },
  {
    method: 'post' as const,
    path: '/v1/dictionary/matches',
    operationId: 'matchDictionaryText',
    input: dictionaryMatchInputSchema,
    response: dictionaryLookup,
    status: 201,
  },
  {
    method: 'post' as const,
    path: '/v1/dictionary/preview',
    operationId: 'previewDictionaryPattern',
    input: dictionaryPreviewSchema,
    response: dictionaryMatches,
    status: 201,
  },
])
  registry.registerPath({
    method: route.method,
    path: route.path,
    operationId: route.operationId,
    summary: route.operationId,
    security: secured,
    request: {
      ...(route.input ? { body: { content: json(route.input) } } : {}),
      ...(route.params ? { params: route.params } : {}),
      ...(route.query ? { query: route.query } : {}),
    },
    responses: {
      [route.status]: {
        description: 'Dictionary result',
        content: json(route.response),
      },
      400: errorResponse('Invalid dictionary input'),
      401: errorResponse('Authentication required'),
      404: errorResponse('Learner not found'),
      409: errorResponse('Entry changed; reload before editing'),
    },
  });

const document = new OpenApiGeneratorV31(registry.definitions).generateDocument(
  {
    openapi: '3.1.0',
    info: {
      title: 'Language Learner Platform API',
      version: '0.1.0',
      description:
        'Backend-owned durable API contracts. Realtime media transport is separate.',
    },
    servers: [{ url: 'http://localhost:3001' }],
  },
);

await writeFile(
  fileURLToPath(new URL('../../openapi.json', import.meta.url)),
  `${JSON.stringify(document, null, 2)}\n`,
  'utf8',
);
