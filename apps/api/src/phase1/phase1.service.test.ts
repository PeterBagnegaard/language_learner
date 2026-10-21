import { orderIceCreamEnDe } from '@language-learner/backend';
import { DatabaseConnection, migrate } from '@language-learner/database';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { createApplication } from '../application.js';
import { loadConfig } from '../config.js';
import { EvaluationQueryRepository } from '../evaluation/evaluation.repository.js';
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
  afterEach(() => vi.unstubAllGlobals());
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
        OPENAI_API_KEY: 'test-openai-key',
      }),
      { logger: false },
    );
    await app.init();
    server = app.getHttpAdapter().getInstance() as FastifyInstance;
  });

  beforeEach(async () => {
    await connection.sql.unsafe(`
      TRUNCATE job_outbox, media_references, session_events, turns, sessions
      RESTART IDENTITY CASCADE;
      DELETE FROM app_users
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

    const sessions = await server.inject({
      method: 'GET',
      url: '/v1/sessions',
    });
    expect(sessions.statusCode).toBe(200);
    expect(sessions.json().items).toEqual([
      expect.objectContaining({
        id: sessionId,
        taskTitle: 'Order an ice cream',
        status: 'created',
      }),
    ]);

    const providerFetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ value: 'short-lived-secret', expires_at: 12345 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', providerFetch);
    const connectionMaterial = await server.inject({
      method: 'POST',
      url: `/v1/sessions/${sessionId}/realtime/connection`,
    });
    expect(connectionMaterial.statusCode).toBe(201);
    expect(connectionMaterial.json()).toMatchObject({
      applicationSessionId: sessionId,
      clientSecret: 'short-lived-secret',
    });
    const providerRequest = providerFetch.mock.calls[0] as [
      string,
      RequestInit,
    ];
    const providerBody = JSON.parse(String(providerRequest[1].body));
    expect(providerBody.session.instructions).toContain(
      'Order an ice cream in German',
    );
    expect(providerBody.session.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'mark_task_criterion_complete' }),
      ]),
    );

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
        providerCallId: `provider-call-${index}`,
        name: 'mark_task_criterion_complete',
        arguments: {
          criterionId: criterion.id,
          confidence: 0.9,
        },
      };
      const inserted = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${sessionId}/realtime/tools`,
        payload: event,
      });
      expect(inserted.statusCode).toBe(201);
      expect(inserted.json()).toMatchObject({
        accepted: true,
        duplicate: false,
        eventType: 'task_criterion_completed',
      });
      if (index === 0) {
        const duplicate = await server.inject({
          method: 'POST',
          url: `/v1/sessions/${sessionId}/realtime/tools`,
          payload: event,
        });
        expect(duplicate.json()).toMatchObject({ duplicate: true });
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
    const queuedJobs = await connection.sql<
      Array<{
        job_type: string;
        aggregate_id: string;
        payload: Record<string, unknown>;
      }>
    >`SELECT job_type, aggregate_id, payload FROM job_outbox`;
    expect(queuedJobs).toEqual([
      {
        job_type: 'evaluate_session',
        aggregate_id: sessionId,
        payload: {
          sessionId,
          evaluationVersion: 1,
          strategyKey: 'simple_audio_text_v1',
          purpose: 'learner',
        },
      },
    ]);
    const [evaluation] = await connection.sql<
      Array<{
        strategy_key: string;
        purpose: string;
        publication_eligible: boolean;
        measurement_eligible: boolean;
        policy_key: string;
      }>
    >`SELECT strategy_key, purpose, publication_eligible, measurement_eligible, policy_key FROM evaluations WHERE session_id = ${sessionId} AND version = 1`;
    expect(evaluation).toEqual({
      strategy_key: 'simple_audio_text_v1',
      purpose: 'learner',
      publication_eligible: true,
      measurement_eligible: false,
      policy_key: 'balanced_v1',
    });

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

  it('creates a private roleplay task using the learner language pair', async () => {
    await server.inject({
      method: 'PATCH',
      url: '/v1/me/learner-profile',
      payload: learnerInput,
    });
    const created = await server.inject({
      method: 'POST',
      url: '/v1/tasks',
      payload: {
        title: 'Check in at a hotel',
        scenario: 'The learner arrives at a hotel and speaks to reception.',
        learnerRole: 'hotel guest',
        tutorRole: 'hotel receptionist',
        objective: 'Check in and ask about breakfast',
        approximateLevel: 'beginner',
        criteria: [
          { description: 'Confirm the reservation', required: true },
          { description: 'Ask about breakfast', required: false },
        ],
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      type: 'roleplay',
      primaryLanguage: 'en',
      targetLanguage: 'de',
      title: 'Check in at a hotel',
      scenario: 'The learner arrives at a hotel and speaks to reception.',
      published: true,
    });
    expect(created.json().criteria).toHaveLength(2);
    expect(
      created
        .json()
        .criteria.map(({ required }: { required: boolean }) => required),
    ).toEqual([true, false]);

    const listed = await server.inject({ method: 'GET', url: '/v1/tasks' });
    expect(listed.json().items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: created.json().id }),
        expect.objectContaining({ id: orderIceCreamEnDe.id }),
      ]),
    );
    expect(listed.json().items[0].id).toBe(created.json().id);

    const session = await server.inject({
      method: 'POST',
      url: '/v1/sessions',
      payload: { taskId: created.json().id },
    });
    expect(session.statusCode).toBe(201);
    expect(session.json().task).toMatchObject({
      id: created.json().id,
      scenario: created.json().scenario,
    });

    const service = new Phase1Service(new Phase1Repository(connection));
    await service.updateLearner('different-task-owner', learnerInput);
    const otherLearnerTasks = await service.listTasks('different-task-owner');
    expect(otherLearnerTasks.map(({ id }) => id)).not.toContain(
      created.json().id,
    );
    expect(otherLearnerTasks.map(({ id }) => id)).toContain(
      orderIceCreamEnDe.id,
    );
  });

  it('edits a task by creating a revision and preserves session criterion references', async () => {
    await server.inject({
      method: 'PATCH',
      url: '/v1/me/learner-profile',
      payload: learnerInput,
    });
    const created = await server.inject({
      method: 'POST',
      url: '/v1/tasks',
      payload: {
        title: 'Check in at a hotel',
        scenario: 'The learner arrives at a hotel and speaks to reception.',
        learnerRole: 'hotel guest',
        tutorRole: 'hotel receptionist',
        objective: 'Check in and ask about breakfast',
        approximateLevel: 'beginner',
        criteria: [
          { description: 'Confirm the reservation', required: true },
          { description: 'Ask about breakfast', required: false },
        ],
      },
    });
    const original = created.json();
    const session = await server.inject({
      method: 'POST',
      url: '/v1/sessions',
      payload: { taskId: original.id },
    });
    const firstCriterionId = original.criteria[0].id;
    await connection.sql`
      INSERT INTO session_events
        (session_id, client_event_id, event_type, criterion_id, confidence, event_payload)
      VALUES
        (${session.json().id}, 'goal-completed', 'task_criterion_completed',
         ${firstCriterionId}, 0.9, '{}'::jsonb)
    `;

    const updated = await server.inject({
      method: 'PATCH',
      url: `/v1/tasks/${original.id}`,
      payload: {
        version: original.version,
        title: 'Check into a hotel',
        scenario: original.scenario,
        learnerRole: original.learnerRole,
        tutorRole: original.tutorRole,
        objective: original.objective,
        approximateLevel: original.approximateLevel,
        criteria: [
          { description: 'Confirm the reservation', required: true },
          { description: 'Ask about breakfast', required: false },
        ],
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      version: original.version + 1,
      title: 'Check into a hotel',
    });
    expect(updated.json().id).not.toBe(original.id);
    expect(updated.json().criteria[0].id).not.toBe(firstCriterionId);
    expect(
      updated
        .json()
        .criteria.map(({ required }: { required: boolean }) => required),
    ).toEqual([true, false]);

    const [preserved] = await connection.sql`
      SELECT COUNT(*)::int AS count
      FROM session_events AS event
      JOIN task_criteria AS criterion ON criterion.id = event.criterion_id
      WHERE event.session_id = ${session.json().id}
        AND criterion.task_id = ${original.id}
    `;
    expect(preserved?.count).toBe(1);
    const listed = await server.inject({ method: 'GET', url: '/v1/tasks' });
    expect(
      listed.json().items.map((task: { id: string }) => task.id),
    ).toContain(updated.json().id);
    expect(
      listed.json().items.map((task: { id: string }) => task.id),
    ).not.toContain(original.id);
  });

  it('keeps diagnostic reruns out of learner review selection and session state', async () => {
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
    await connection.sql`
      UPDATE sessions SET status = 'review_ready' WHERE id = ${sessionId}
    `;
    const [published] = await connection.sql<Array<{ id: string }>>`
      INSERT INTO evaluations (
        session_id, version, status, strategy_key, purpose,
        publication_eligible, policy_key, policy_snapshot, completed_at
      ) VALUES (
        ${sessionId}, 1, 'completed', 'transcript_first_v1', 'learner',
        true, 'balanced_v1', '{}'::jsonb, now()
      ) RETURNING id
    `;
    const repository = new EvaluationQueryRepository(connection);
    const queued = await repository.queueRerun('phase1-api-user', sessionId, {
      strategyKey: 'realtime_audio_v1',
      policyKey: 'balanced_v1',
      promptOverlay: null,
      transcriptOverride: null,
      replaySourceVersion: null,
    });

    expect(queued.evaluationVersion).toBe(2);
    const [session] = await connection.sql<
      Array<{ status: string }>
    >`SELECT status FROM sessions WHERE id = ${sessionId}`;
    const [diagnostic] = await connection.sql<
      Array<{
        purpose: string;
        publication_eligible: boolean;
        measurement_eligible: boolean;
        strategy_key: string;
      }>
    >`SELECT purpose, publication_eligible, measurement_eligible, strategy_key FROM evaluations WHERE session_id = ${sessionId} AND version = 2`;
    expect(session?.status).toBe('review_ready');
    expect(diagnostic).toEqual({
      purpose: 'diagnostic',
      publication_eligible: false,
      measurement_eligible: false,
      strategy_key: 'realtime_audio_v1',
    });
    const sourceProposalId = '70000000-0000-4000-8000-000000000001';
    const sourceAnnotationId = '71000000-0000-4000-8000-000000000001';
    await connection.sql`
      UPDATE evaluations
      SET provider_metadata = ${JSON.stringify({
        diagnosticObservations: [
          {
            sourceProposalId,
            sourceAnnotationId,
            type: 'syntax',
            classification: {
              taxonomyId: 'linguistic-phenomena-v1',
              taxonomyVersion: 1,
              targetLanguage: 'de',
              phenomenon: {
                status: 'classified',
                primaryId: 'syntax.word_order',
                relatedIds: [],
              },
              affectedUnit: {
                surface: 'du hast',
                lemma: null,
                upos: null,
                dependencyRelation: null,
                headLemma: null,
              },
              repair: {
                operation: 'reordering',
                observedForm: 'du hast',
                expectedForms: ['hast du'],
                intendedMeaning: null,
              },
              featureComparisons: [],
              context: {
                governingLemma: null,
                governingRelation: null,
                communicativeFunction: 'question',
                description: null,
              },
              learningTargetIds: [],
              confidence: { existence: 0.95, classification: 0.95 },
              uncertaintyReasons: [],
            },
            annotations: [],
            utterance: 'Welche Eis du hast?',
            intendedMeaning: 'Which ice cream do you have?',
            observedForm: 'du hast',
            expectedForm: 'hast du',
            explanation: 'The question uses statement word order.',
            confidence: 0.95,
            importance: 'high',
            evidence: [],
            recommendedForReview: true,
            priorityRank: 1,
          },
        ],
      })}::jsonb
      WHERE session_id = ${sessionId} AND version = 2
    `;
    expect(
      (await repository.getLatestOwned('phase1-api-user', sessionId)).evaluation
        ?.id,
    ).toBe(published!.id);
    const explicitDiagnostic = await repository.getLatestOwned(
      'phase1-api-user',
      sessionId,
      2,
    );
    expect(explicitDiagnostic.evaluation?.purpose).toBe('diagnostic');
    expect(explicitDiagnostic.evaluation?.observations).toEqual([
      expect.objectContaining({
        id: sourceAnnotationId,
        sourceProposalId,
        type: 'syntax',
        observedForm: 'du hast',
        expectedForm: 'hast du',
      }),
    ]);
  });
});
