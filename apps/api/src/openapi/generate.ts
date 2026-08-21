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
  endSessionInputSchema,
  errorEnvelopeSchema,
  eventIngestionResponseSchema,
  idempotencyKeySchema,
  learnerInputSchema,
  learnerResponseSchema,
  sessionEventInputSchema,
  sessionEventResponseSchema,
  sessionResponseSchema,
  taskResponseSchema,
  turnInputSchema,
  turnResponseSchema,
} = await import('../phase1/phase1.contracts.js');

const registry = new OpenAPIRegistry();
const schemas = {
  learnerInput: registry.register('LearnerInput', learnerInputSchema),
  learner: registry.register('Learner', learnerResponseSchema),
  task: registry.register('Task', taskResponseSchema),
  session: registry.register('Session', sessionResponseSchema),
  turnInput: registry.register('TurnInput', turnInputSchema),
  turn: registry.register('Turn', turnResponseSchema),
  eventInput: registry.register('SessionEventInput', sessionEventInputSchema),
  event: registry.register('SessionEvent', sessionEventResponseSchema),
  eventResult: registry.register(
    'EventIngestionResult',
    eventIngestionResponseSchema,
  ),
  error: registry.register('ErrorEnvelope', errorEnvelopeSchema),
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
