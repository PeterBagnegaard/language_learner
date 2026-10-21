import { randomUUID } from 'node:crypto';
import { DatabaseConnection, migrate } from '@language-learner/database';
import type { TaskKeywordProvider } from '@language-learner/backend';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApplication } from '../application.js';
import { loadConfig } from '../config.js';
import { AUTHENTICATOR } from '../auth/auth.guard.js';
import { TASK_KEYWORD_PROVIDER } from './task-keyword.service.js';

const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)('task keywords HTTP and persistence', () => {
  let connection: DatabaseConnection;
  let app: NestFastifyApplication;
  let server: FastifyInstance;
  const owner = `keywords-${randomUUID()}`;
  let subject = owner;
  const generate = vi.fn<TaskKeywordProvider['generate']>();
  const iceCream = { target: 'das Eis / die Eiscreme', meaning: 'ice cream' };
  const taskInput = {
    title: 'Buy ice cream',
    scenario: 'I am buying ice cream at a shop.',
    objective: 'Order an ice cream.',
    learnerRole: 'Customer',
    tutorRole: 'Vendor',
    approximateLevel: 'beginner',
    criteria: ['Choose a flavour'],
  };
  beforeAll(async () => {
    if (!new URL(url!).pathname.endsWith('_test'))
      throw new Error('Use a dedicated _test database');
    connection = new DatabaseConnection(url!, { onnotice: () => undefined });
    await migrate(connection.sql);
    app = await createApplication(
      loadConfig({
        NODE_ENV: 'test',
        AUTH_MODE: 'development',
        DEV_AUTH_SUBJECT: owner,
        DATABASE_URL: url!,
      }),
      { logger: false },
    );
    vi.spyOn(app.get(AUTHENTICATOR), 'authenticate').mockImplementation(
      async () => ({ externalSubject: subject }),
    );
    vi.spyOn(
      app.get<TaskKeywordProvider>(TASK_KEYWORD_PROVIDER),
      'generate',
    ).mockImplementation(generate);
    await app.init();
    server = app.getHttpAdapter().getInstance();
    for (const user of [owner, `${owner}-other`]) {
      subject = user;
      expect(
        (
          await server.inject({
            method: 'PATCH',
            url: '/v1/me/learner-profile',
            payload: {
              primaryLanguage: 'en',
              targetLanguage: 'de',
              approximateLevel: 'beginner',
              tutorSpeechSpeed: 'slow',
              correctionPreference: 'balanced',
            },
          })
        ).statusCode,
      ).toBe(200);
    }
    subject = owner;
  });
  afterAll(async () => {
    await app?.close();
    if (connection) {
      await connection.sql`DELETE FROM sessions WHERE owner_user_id IN (SELECT id FROM app_users WHERE external_subject IN (${owner}, ${owner + '-other'}))`;
      await connection.sql`DELETE FROM app_users WHERE external_subject IN (${owner}, ${owner + '-other'})`;
      await connection.close();
    }
  });
  it('generates optional pairs, stores additions on the task and rejects other owners', async () => {
    generate.mockResolvedValue([iceCream]);
    const {
      approximateLevel: _level,
      criteria: _criteria,
      ...draft
    } = taskInput;
    const generated = await server.inject({
      method: 'POST',
      url: '/v1/task-keywords/generate',
      payload: draft,
    });
    expect(generated.statusCode).toBe(201);
    expect(generated.json().items).toEqual([iceCream]);
    expect(generate).toHaveBeenLastCalledWith({
      ...draft,
      primaryLanguage: 'en',
      targetLanguage: 'de',
    });
    const create = await server.inject({
      method: 'POST',
      url: '/v1/tasks',
      payload: { ...taskInput, keywords: generated.json().items },
    });
    expect(create.statusCode).toBe(201);
    const task = create.json();
    const start = () =>
      server.inject({
        method: 'POST',
        url: '/v1/sessions',
        payload: { taskId: task.id },
      });
    const first = (await start()).json();
    const second = (await start()).json();
    expect(first.task.keywords).toEqual([iceCream]);
    const path = `/v1/tasks/${task.id}/keywords`;
    expect(
      (await server.inject({ method: 'GET', url: path })).json().items,
    ).toEqual([iceCream]);
    generate.mockImplementation(async (context) => [
      {
        target: context.meaning === 'cup' ? 'der Becher' : 'die Waffel',
        meaning: context.meaning!,
      },
    ]);
    const results = await Promise.all(
      ['cup', 'cone'].map((meaning) =>
        server.inject({ method: 'POST', url: path, payload: { meaning } }),
      ),
    );
    expect(results.map((result) => result.statusCode)).toEqual([201, 201]);
    expect(
      (await server.inject({ method: 'GET', url: path })).json().items,
    ).toEqual(
      expect.arrayContaining([
        iceCream,
        { target: 'der Becher', meaning: 'cup' },
        { target: 'die Waffel', meaning: 'cone' },
      ]),
    );
    expect(
      (
        await server.inject({
          method: 'GET',
          url: `/v1/sessions/${second.id}`,
        })
      ).json().task.keywords,
    ).toEqual([iceCream]);
    expect(
      (
        await server.inject({ method: 'GET', url: `/v1/tasks/${task.id}` })
      ).json().keywords,
    ).toEqual(
      expect.arrayContaining([
        iceCream,
        { target: 'der Becher', meaning: 'cup' },
        { target: 'die Waffel', meaning: 'cone' },
      ]),
    );
    const calls = generate.mock.calls.length;
    await server.inject({ method: 'POST', url: path, payload: {} });
    expect(generate).toHaveBeenCalledTimes(calls);
    subject = `${owner}-other`;
    expect((await server.inject({ method: 'GET', url: path })).statusCode).toBe(
      404,
    );
    expect(
      (
        await server.inject({
          method: 'POST',
          url: path,
          payload: { meaning: 'cup' },
        })
      ).statusCode,
    ).toBe(404);
    expect(generate).toHaveBeenCalledTimes(calls);
    subject = owner;
  });
  it('allows creation without keywords and later adds generated keywords to the task', async () => {
    const task = (
      await server.inject({
        method: 'POST',
        url: '/v1/tasks',
        payload: taskInput,
      })
    ).json();
    const session = (
      await server.inject({
        method: 'POST',
        url: '/v1/sessions',
        payload: { taskId: task.id },
      })
    ).json();
    generate.mockResolvedValue([iceCream]);
    const result = await server.inject({
      method: 'POST',
      url: `/v1/tasks/${task.id}/keywords`,
      payload: {},
    });
    expect(result.statusCode).toBe(201);
    expect(result.json().items).toEqual([iceCream]);
    expect(
      (
        await server.inject({ method: 'GET', url: `/v1/tasks/${task.id}` })
      ).json().keywords,
    ).toEqual([iceCream]);
    const read = (
      await server.inject({ method: 'GET', url: `/v1/sessions/${session.id}` })
    ).json();
    expect(read.status).toBe(session.status);
    expect(read.version).toBe(session.version);
    expect(read.task.keywords).toEqual([]);
  });
});
