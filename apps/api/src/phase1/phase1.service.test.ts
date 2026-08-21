import { orderIceCreamEnDe } from '@language-learner/backend';
import { DatabaseConnection, migrate } from '@language-learner/database';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApplication } from '../application.js';
import { loadConfig } from '../config.js';
import { Phase1Repository } from './phase1.repository.js';
import { Phase1Service } from './phase1.service.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = testDatabaseUrl ? describe : describe.skip;
let connection: DatabaseConnection;
let app: NestFastifyApplication;
let server: FastifyInstance;

const learnerInput = {
  primaryLanguage: 'en',
  targetLanguage: 'de',
  approximateLevel: 'beginner',
  tutorSpeechSpeed: 'slow',
  correctionPreference: 'balanced',
} as const;

describeDatabase('Phase 1 HTTP and PostgreSQL integration', () => {
  beforeAll(async () => {
    const databaseName = new URL(testDatabaseUrl!).pathname.slice(1);
    if (!databaseName.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must name a database ending in _test');
    }
    connection = new DatabaseConnection(testDatabaseUrl!, {
      onnotice: () => undefined,
    });
    await migrate(connection.sql);
    app = await createApplication(
      loadConfig({
        NODE_ENV: 'test',
        AUTH_MODE: 'development',
        DEV_AUTH_SUBJECT: 'phase1-api-user',
        DATABASE_URL: testDatabaseUrl!,
      }),
      { logger: false },
    );
    await app.init();
    server = app.getHttpAdapter().getInstance() as FastifyInstance;
  });

  beforeEach(async () => {
    await connection.sql.unsafe(`
      TRUNCATE session_events, turns, sessions, learners, app_users
      RESTART IDENTITY CASCADE
    `);
  });

  afterAll(async () => {
    await app?.close();
    await connection?.close();
  });

  it('completes the provider-free Phase 1 flow through the HTTP API', async () => {
    const profile = await server.inject({
      method: 'PATCH',
      url: '/v1/me/learner-profile',
      payload: learnerInput,
    });
    expect(profile.statusCode).toBe(200);

    const tasks = await server.inject({ method: 'GET', url: '/v1/tasks' });
    expect(tasks.statusCode).toBe(200);
    expect(tasks.json().items).toHaveLength(1);

    const createCommand = {
      method: 'POST' as const,
      url: '/v1/sessions',
      headers: { 'idempotency-key': 'phase1-flow-session' },
      payload: { taskId: orderIceCreamEnDe.id },
    };
    const firstCreation = await server.inject(createCommand);
    const repeatedCreation = await server.inject(createCommand);
    expect(firstCreation.statusCode).toBe(201);
    expect(repeatedCreation.statusCode).toBe(201);
    expect(repeatedCreation.json().id).toBe(firstCreation.json().id);
    const sessionId = String(firstCreation.json().id);

    expect(
      (
        await server.inject({
          method: 'POST',
          url: `/v1/sessions/${sessionId}/activate`,
        })
      ).statusCode,
    ).toBe(201);

    const turnId = '30000000-0000-4000-8000-000000000001';
    expect(
      (
        await server.inject({
          method: 'POST',
          url: `/v1/sessions/${sessionId}/turns`,
          payload: {
            id: turnId,
            speaker: 'learner',
            startedAtMs: 100,
            endedAtMs: 1500,
            detectedLanguage: 'de',
            liveTranscript: 'Eine kleine Kugel Schokolade, bitte.',
            evaluationTranscript: null,
            audioReferenceId: null,
            metadata: {},
          },
        })
      ).statusCode,
    ).toBe(201);

    for (const [index, criterion] of orderIceCreamEnDe.criteria.entries()) {
      const event = {
        clientEventId: `40000000-0000-4000-8000-00000000000${index}`,
        type: 'task_criterion_completed',
        turnId,
        payload: {
          criterionId: criterion.id,
          evidenceTurnIds: [turnId],
          confidence: 0.9,
        },
      };
      const inserted = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${sessionId}/events`,
        payload: event,
      });
      expect(inserted.statusCode).toBe(201);
      expect(inserted.json()).toEqual({ inserted: true });
      if (index === 0) {
        const duplicate = await server.inject({
          method: 'POST',
          url: `/v1/sessions/${sessionId}/events`,
          payload: event,
        });
        expect(duplicate.json()).toEqual({ inserted: false });
      }
    }

    const turns = await server.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/turns`,
    });
    const events = await server.inject({
      method: 'GET',
      url: `/v1/sessions/${sessionId}/events`,
    });
    expect(turns.json().items).toHaveLength(1);
    expect(events.json().items).toHaveLength(4);

    const ended = await server.inject({
      method: 'POST',
      url: `/v1/sessions/${sessionId}/end`,
      payload: { reason: 'natural' },
    });
    expect(ended.statusCode).toBe(201);
    const endedSession = ended.json();
    expect(endedSession).toMatchObject({
      status: 'awaiting_evaluation',
      taskOutcome: 'completed',
    });
    expect(endedSession.completedCriterionIds).toHaveLength(4);
    expect(endedSession.completedCriterionIds).toEqual(
      expect.arrayContaining(orderIceCreamEnDe.criteria.map(({ id }) => id)),
    );

    const service = new Phase1Service(new Phase1Repository(connection));
    await expect(
      service.getSession('another-subject', sessionId),
    ).rejects.toThrow(/Session not found/);
  });

  it('returns a stable error envelope for a malformed event', async () => {
    await server.inject({
      method: 'PATCH',
      url: '/v1/me/learner-profile',
      payload: learnerInput,
    });
    const created = await server.inject({
      method: 'POST',
      url: '/v1/sessions',
      payload: { taskId: orderIceCreamEnDe.id },
    });
    const sessionId = String(created.json().id);
    await server.inject({
      method: 'POST',
      url: `/v1/sessions/${sessionId}/activate`,
    });

    const response = await server.inject({
      method: 'POST',
      url: `/v1/sessions/${sessionId}/events`,
      payload: {
        clientEventId: '40000000-0000-4000-8000-000000000001',
        type: 'learning_candidate',
        turnId: null,
        payload: { arbitrary: true },
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.json()).toMatchObject({
      error: {
        code: 'invalid_request',
        message: 'Request validation failed',
      },
    });
    expect(response.json().error.requestId).toBe(
      response.headers['x-request-id'],
    );
  });
});
