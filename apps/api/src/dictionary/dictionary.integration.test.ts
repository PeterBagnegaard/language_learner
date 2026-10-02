import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { DatabaseConnection, migrate } from '@language-learner/database';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApplication } from '../application.js';
import { loadConfig } from '../config.js';
import { AUTHENTICATOR } from '../auth/auth.guard.js';

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;
run('dictionary HTTP and persistence', () => {
  let connection: DatabaseConnection;
  let app: NestFastifyApplication;
  let server: FastifyInstance;
  const owner = `dictionary-${randomUUID()}`;
  let subject = owner;
  let id: string;
  const input = {
    language: 'de',
    name: 'sehen',
    description: 'to see',
    forms: [{ parts: ['habe', 'gesehen'], maxGap: 8 }],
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
      await connection.sql`DELETE FROM app_users WHERE external_subject IN (${owner}, ${owner + '-other'})`;
      await connection.close();
    }
  });
  it('migrates legacy examples without losing notes or order', async () => {
    const migration = await readFile(
      new URL(
        '../../../../packages/database/migrations/0027_dictionary_examples_in_description.sql',
        import.meta.url,
      ),
      'utf8',
    );
    await connection.sql.begin(async (tx) => {
      await tx.unsafe(
        'CREATE TEMP TABLE dictionary_entries (id integer, description text, examples jsonb, revision integer, updated_at timestamptz) ON COMMIT DROP',
      );
      await tx.unsafe(
        `INSERT INTO dictionary_entries VALUES (1, 'to see', '["Sehe", "habe ... gesehen"]', 2, now()), (2, '', '["Ich habe etwas gegessen"]', 1, now()), (3, 'Keep this', '[]', 4, now())`,
      );
      await tx.unsafe(migration);
      const rows = await tx.unsafe(
        'SELECT * FROM dictionary_entries ORDER BY id',
      );
      expect(rows).toHaveLength(3);
      expect(rows[0]!.description).toBe(
        'to see\n\nExample: Sehe\n\nExample: habe ... gesehen',
      );
      expect(rows[0]!.revision).toBe(3);
      expect(rows[1]!.description).toBe('Example: Ich habe etwas gegessen');
      expect(rows[2]!.description).toBe('Keep this');
      expect(rows[2]!.revision).toBe(4);
      expect(rows[0]).not.toHaveProperty('examples');
    });
  });
  it('creates durable shared notes, matches separated tokens, and rejects stale edits', async () => {
    const created = await server.inject({
      method: 'POST',
      url: '/v1/dictionary',
      payload: input,
    });
    expect(created.statusCode).toBe(201);
    id = created.json().id;
    expect(
      (await server.inject('/v1/dictionary?language=de')).json().items[0]
        .description,
    ).toBe('to see');
    const matched = await server.inject({
      method: 'POST',
      url: '/v1/dictionary/matches',
      payload: { language: 'de', text: 'Ich habe es gesehen' },
    });
    expect(matched.json().matches[0].ranges).toEqual([
      { start: 4, end: 8 },
      { start: 12, end: 19 },
    ]);
    const updated = await server.inject({
      method: 'PUT',
      url: `/v1/dictionary/${id}`,
      payload: { ...input, description: 'updated notes', revision: 1 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().revision).toBe(2);
    expect(
      (
        await server.inject({
          method: 'PUT',
          url: `/v1/dictionary/${id}`,
          payload: { ...input, revision: 1 },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/v1/dictionary/matches',
          payload: { language: 'es', text: 'habe gesehen' },
        })
      ).json().matches,
    ).toEqual([]);
  });
  it('isolates another learner for reads, updates, matches, and deletes', async () => {
    subject = `${owner}-other`;
    expect(
      (await server.inject('/v1/dictionary?language=de')).json().items,
    ).toEqual([]);
    expect(
      (
        await server.inject({
          method: 'PUT',
          url: `/v1/dictionary/${id}`,
          payload: { ...input, revision: 2 },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/v1/dictionary/matches',
          payload: { language: 'de', text: 'habe gesehen' },
        })
      ).json().matches,
    ).toEqual([]);
    await server.inject({ method: 'DELETE', url: `/v1/dictionary/${id}` });
    subject = owner;
    expect(
      (await server.inject('/v1/dictionary?language=de')).json().items,
    ).toHaveLength(1);
  });
  it('supports children, rejects invalid hierarchies, and requires detaching before deletion', async () => {
    subject = owner;
    const create = async (payload: object) =>
      server.inject({ method: 'POST', url: '/v1/dictionary', payload });
    const root = (
      await create({
        ...input,
        name: 'haben',
        forms: [{ parts: ['haben'], maxGap: 8 }],
      })
    ).json();
    const child = (
      await create({
        ...input,
        name: 'habe',
        parentId: root.id,
        forms: [{ parts: ['habe'], maxGap: 8 }],
      })
    ).json();
    expect(child.parentId).toBe(root.id);
    const childrenUrl = `/v1/dictionary?language=de&parentId=${root.id}`;
    const children = await server.inject(childrenUrl);
    expect(children.statusCode).toBe(200);
    expect(
      children.json().items.map((item: { id: string }) => item.id),
    ).toEqual([child.id]);
    expect(
      (
        await server.inject(`/v1/dictionary?language=es&parentId=${root.id}`)
      ).json().items,
    ).toEqual([]);
    expect(
      (await server.inject('/v1/dictionary?language=de&parentId=invalid'))
        .statusCode,
    ).toBe(400);
    const search = await server.inject('/v1/dictionary?language=de&q=habe');
    expect(search.statusCode).toBe(200);
    expect(
      search.json().items.some((item: { id: string }) => item.id === child.id),
    ).toBe(true);
    subject = `${owner}-other`;
    expect((await server.inject(childrenUrl)).json().items).toEqual([]);
    subject = owner;

    expect((await create({ ...input, parentId: child.id })).statusCode).toBe(
      400,
    );
    expect(
      (await create({ ...input, language: 'es', parentId: root.id }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await server.inject({
          method: 'PUT',
          url: `/v1/dictionary/${root.id}`,
          payload: { ...input, parentId: child.id, revision: 1 },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await server.inject({
          method: 'DELETE',
          url: `/v1/dictionary/${root.id}`,
        })
      ).statusCode,
    ).toBe(409);
    subject = `${owner}-other`;
    expect((await create({ ...input, parentId: root.id })).statusCode).toBe(
      400,
    );
    subject = owner;
    expect(
      (
        await server.inject({
          method: 'PUT',
          url: `/v1/dictionary/${child.id}`,
          payload: { ...input, name: 'habe', parentId: null, revision: 1 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await server.inject({
          method: 'DELETE',
          url: `/v1/dictionary/${root.id}`,
        })
      ).statusCode,
    ).toBe(200);
    await server.inject({
      method: 'DELETE',
      url: `/v1/dictionary/${child.id}`,
    });
  });
  it('validates preview and allows browser editing methods', async () => {
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/v1/dictionary/preview',
          payload: {
            language: 'de',
            text: 'habe es gesehen',
            forms: input.forms,
          },
        })
      ).json().matches,
    ).toHaveLength(1);
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/v1/dictionary',
          payload: { ...input, description: '' },
        })
      ).statusCode,
    ).toBe(400);
    const cors = await server.inject({
      method: 'OPTIONS',
      url: `/v1/dictionary/${id}`,
      headers: {
        origin: 'http://localhost:3000',
        'access-control-request-method': 'PUT',
      },
    });
    expect(cors.headers['access-control-allow-methods']).toContain('PUT');
    expect(
      (await server.inject({ method: 'DELETE', url: `/v1/dictionary/${id}` }))
        .statusCode,
    ).toBe(200);
    expect(
      (await server.inject('/v1/dictionary?language=de')).json().items,
    ).toEqual([]);
  });
  it('requires language and resumes all occurrences with user, language and revision isolation', async () => {
    subject = owner;
    expect((await server.inject('/v1/dictionary')).statusCode).toBe(400);
    const created = await server.inject({
      method: 'POST',
      url: '/v1/dictionary',
      payload: { ...input, name: 'wort', forms: [] },
    });
    const word = created.json();
    expect(created.statusCode).toBe(201);
    const spanish = await server.inject({
      method: 'POST',
      url: '/v1/dictionary',
      payload: { ...input, language: 'es', name: 'wort', forms: [] },
    });
    expect(spanish.statusCode).toBe(201);
    expect(
      (await server.inject('/v1/dictionary?language=de'))
        .json()
        .items.map((item: { id: string }) => item.id),
    ).toEqual([word.id]);
    const body = { language: 'de', text: 'wort '.repeat(1201) };
    const first = await server.inject({
      method: 'POST',
      url: '/v1/dictionary/matches',
      payload: body,
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().continuation).toEqual(expect.any(String));
    const matches = [...first.json().matches];
    let continuation = first.json().continuation;
    while (continuation) {
      const page = await server.inject({
        method: 'POST',
        url: '/v1/dictionary/matches',
        payload: { ...body, continuation },
      });
      expect(page.statusCode).toBe(201);
      expect(
        page
          .json()
          .entries.every((item: { id: string }) => item.id === word.id),
      ).toBe(true);
      matches.push(...page.json().matches);
      continuation = page.json().continuation;
    }
    expect(matches).toHaveLength(1201);
    expect(new Set(matches.map((match) => match.ranges[0].start)).size).toBe(
      1201,
    );
    continuation = first.json().continuation;
    for (const changed of [
      { ...body, language: 'es' },
      { ...body, text: 'different' },
    ]) {
      expect(
        (
          await server.inject({
            method: 'POST',
            url: '/v1/dictionary/matches',
            payload: { ...changed, continuation },
          })
        ).statusCode,
      ).toBe(409);
    }
    subject = `${owner}-other`;
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/v1/dictionary/matches',
          payload: { ...body, continuation },
        })
      ).statusCode,
    ).toBe(409);
    subject = owner;
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/v1/dictionary/matches',
          payload: { ...body, continuation: 'invalid' },
        })
      ).statusCode,
    ).toBe(400);
    await server.inject({
      method: 'PUT',
      url: `/v1/dictionary/${word.id}`,
      payload: {
        ...input,
        name: 'wort',
        forms: [],
        description: 'changed',
        revision: 1,
      },
    });
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/v1/dictionary/matches',
          payload: { ...body, continuation },
        })
      ).statusCode,
    ).toBe(409);
    for (const id of [word.id, spanish.json().id])
      await server.inject({ method: 'DELETE', url: `/v1/dictionary/${id}` });
  });
});
