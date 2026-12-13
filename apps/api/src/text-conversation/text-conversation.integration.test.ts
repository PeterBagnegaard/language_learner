import { randomUUID } from 'node:crypto';
import { DatabaseConnection, migrate } from '@language-learner/database';
import type {
  TextConversationProvider,
  TextTutorReply,
} from '@language-learner/backend';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApplication } from '../application.js';
import { loadConfig } from '../config.js';
import { AUTHENTICATOR } from '../auth/auth.guard.js';
import { TEXT_CONVERSATION_PROVIDER } from './text-conversation.service.js';
import { EvaluationRepository } from '../../../worker/src/evaluation.repository.js';
import { EvaluationJobService } from '../../../worker/src/evaluation.service.js';
import { WrittenTextEvaluationStrategy } from '@language-learner/backend';
import { OpenAIEvaluationTutorProvider } from '../evaluation/openai-evaluation-tutor.provider.js';
import { Phase1Service } from '../phase1/phase1.service.js';

const url = process.env.TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  'written conversation HTTP and persistence',
  () => {
    let connection: DatabaseConnection;
    let app: NestFastifyApplication;
    let server: FastifyInstance;
    const owner = `written-${randomUUID()}`;
    let subject = owner;
    let taskId: string;
    const reply = vi.fn<TextConversationProvider['reply']>();
    const opening: TextTutorReply = {
      reply: 'Guten Tag!',
      completedCriteria: [],
      completionRequested: false,
    };
    const ordinary: TextTutorReply = {
      reply: 'Welche Größe?',
      completedCriteria: [{ criterionNumber: 1, confidence: 0.9 }],
      completionRequested: false,
    };
    beforeAll(async () => {
      if (!new URL(url!).pathname.endsWith('_test'))
        throw new Error('Use an isolated _test database');
      connection = new DatabaseConnection(url!, { onnotice: () => undefined });
      await migrate(connection.sql);
      app = await createApplication(
        loadConfig({
          NODE_ENV: 'test',
          AUTH_MODE: 'development',
          DATABASE_URL: url!,
          DEV_AUTH_SUBJECT: owner,
        }),
        { logger: false },
      );
      vi.spyOn(app.get(AUTHENTICATOR), 'authenticate').mockImplementation(
        async () => ({ externalSubject: subject }),
      );
      vi.spyOn(
        app.get<TextConversationProvider>(TEXT_CONVERSATION_PROVIDER),
        'reply',
      ).mockImplementation(reply);
      await app.init();
      server = app.getHttpAdapter().getInstance();
      const phase1 = app.get(Phase1Service);
      await phase1.updateLearner(owner, {
        primaryLanguage: 'en',
        targetLanguage: 'de',
        approximateLevel: 'beginner',
        tutorSpeechSpeed: 'normal',
        correctionPreference: 'balanced',
      });
      const task = await phase1.createTask(owner, {
        title: 'Order a treat',
        scenario: 'I order ice cream from a vendor.',
        learnerRole: 'customer',
        tutorRole: 'vendor',
        objective: 'Buy ice cream',
        approximateLevel: 'beginner',
        criteria: [
          { description: 'Choose flavour', required: true },
          { description: 'Ask for a spoon', required: false },
        ],
      });
      taskId = task.id;
    });
    afterAll(async () => {
      await app?.close();
      if (connection) {
        // Delete only this suite's disposable records, never other tests' data.
        await connection.sql`DELETE FROM job_outbox WHERE aggregate_id IN (SELECT s.id FROM sessions s JOIN app_users u ON u.id=s.owner_user_id WHERE u.external_subject=${owner})`;
        await connection.sql`DELETE FROM sessions WHERE owner_user_id IN (SELECT id FROM app_users WHERE external_subject=${owner})`;
        await connection.sql`DELETE FROM tasks WHERE owner_user_id IN (SELECT id FROM app_users WHERE external_subject=${owner})`;
        await connection.sql`DELETE FROM learners WHERE owner_user_id IN (SELECT id FROM app_users WHERE external_subject=${owner})`;
        await connection.sql`DELETE FROM app_users WHERE external_subject=${owner}`;
        await connection.close();
      }
    });
    async function create() {
      const result = await server.inject({
        method: 'POST',
        url: '/v1/sessions',
        payload: { taskId, conversationMode: 'text' },
      });
      expect(result.statusCode).toBe(201);
      return result.json();
    }
    async function start(id: string) {
      reply.mockResolvedValueOnce(opening);
      const result = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${id}/text/start`,
        payload: { requestId: randomUUID() },
      });
      expect(result.statusCode).toBe(201);
      return result.json();
    }
    it('preserves exact text, completes only required goals, commits final reply and one evaluation job, and serves retry after end', async () => {
      const session = await create();
      const active = await start(session.id);
      reply.mockResolvedValueOnce({
        ...ordinary,
        reply: 'Auf Wiedersehen!',
        completionRequested: true,
      });
      const command = {
        requestId: randomUUID(),
        text: '  Ich möchte ein große Eis.\nBitte. ',
        expectedSessionVersion: active.version,
      };
      const send = () =>
        server.inject({
          method: 'POST',
          url: `/v1/sessions/${session.id}/text/messages`,
          payload: command,
        });
      const first = await send();
      expect(first.statusCode).toBe(201);
      expect(first.json()).toMatchObject({
        taskOutcome: 'completed',
        status: 'awaiting_evaluation',
        conversationMode: 'text',
      });
      expect(
        first
          .json()
          .turns.map((t: { liveTranscript: string }) => t.liveTranscript),
      ).toEqual(['Guten Tag!', command.text, 'Auf Wiedersehen!']);
      const calls = reply.mock.calls.length;
      const repeated = await send();
      expect(repeated.statusCode).toBe(201);
      expect(repeated.json().turns).toHaveLength(3);
      expect(reply).toHaveBeenCalledTimes(calls);
      const jobs =
        await connection.sql`SELECT * FROM job_outbox WHERE aggregate_id=${session.id} AND job_type='evaluate_session'`;
      expect(jobs).toHaveLength(1);
      expect(jobs[0]!.payload.strategyKey).toBe('written_text_v1');
      const runs =
        await connection.sql`SELECT * FROM evaluations WHERE session_id=${session.id}`;
      expect(runs[0]).toMatchObject({
        measurement_eligible: false,
        publication_eligible: true,
      });
      const audio =
        await connection.sql`SELECT * FROM media_references WHERE session_id=${session.id}`;
      expect(audio).toHaveLength(0);
      expect(
        (await server.inject(`/v1/sessions/${session.id}/text`)).json()
          .pendingRequest,
      ).toBeNull();
      const strategy = new WrittenTextEvaluationStrategy(
        {
          describe: () => ({ model: 'fake' }),
          analyze: async (input) => ({
            findings: [
              {
                turnId: input.messages.find((m) => m.speaker === 'learner')!
                  .turnId,
                quote: 'ein große Eis',
                explanation: 'Adjective agreement',
                suggestedCorrection: 'ein großes Eis',
                status: 'supported',
                reason: 'Neuter noun',
              },
            ],
          }),
        },
        randomUUID,
      );
      const worker = new EvaluationJobService(
        new EvaluationRepository(connection),
        () => strategy,
      );
      await worker.run({
        sessionId: session.id,
        evaluationVersion: 1,
        strategyKey: 'written_text_v1',
        purpose: 'learner',
      });
      const published = (
        await server.inject(`/v1/sessions/${session.id}/evaluation`)
      ).json().evaluation;
      expect(published).toMatchObject({
        version: 1,
        status: 'completed',
        measurementEligible: false,
        observations: [],
        writtenFindings: [{ quote: 'ein große Eis' }],
      });
      expect(published.transcript.map((s: { text: string }) => s.text)).toEqual(
        ['Guten Tag!', command.text, 'Auf Wiedersehen!'],
      );
      const tutor = vi
        .spyOn(app.get(OpenAIEvaluationTutorProvider), 'answer')
        .mockResolvedValueOnce('Use the neuter adjective ending.');
      const tutoring = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/evaluation/tutor`,
        payload: {
          segmentId: published.transcript.find(
            (s: { speaker: string }) => s.speaker === 'learner',
          ).id,
          messages: [{ role: 'user', content: 'Why?' }],
        },
      });
      expect(tutoring.statusCode).toBe(201);
      expect(tutor.mock.calls[0]![0]).toMatchObject({
        conversationMode: 'text',
        primaryLanguage: 'en',
        targetLanguage: 'de',
        writtenFindings: [{ quote: 'ein große Eis' }],
      });
      tutor.mockRestore();
      const diagnostic = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/evaluation/rerun`,
        payload: { strategyKey: 'written_text_v1' },
      });
      expect(diagnostic.statusCode).toBe(201);
      await worker.run({
        sessionId: session.id,
        evaluationVersion: diagnostic.json().evaluationVersion,
        strategyKey: 'written_text_v1',
        purpose: 'diagnostic',
      });
      expect(
        (await server.inject(`/v1/sessions/${session.id}/evaluation`)).json()
          .evaluation.version,
      ).toBe(1);
    });
    it('preserves the historical speech evaluation evidence shape for saved replays', async () => {
      const created = await server.inject({
        method: 'POST',
        url: '/v1/sessions',
        payload: { taskId },
      });
      const id = created.json().id;
      expect(created.json().conversationMode).toBe('speech');
      await server.inject({
        method: 'POST',
        url: `/v1/sessions/${id}/activate`,
      });
      await server.inject({
        method: 'POST',
        url: `/v1/sessions/${id}/turns`,
        payload: {
          id: randomUUID(),
          speaker: 'learner',
          startedAtMs: 1,
          endedAtMs: 2,
          detectedLanguage: null,
          liveTranscript: 'Hallo',
          metadata: {},
        },
      });
      await server.inject({
        method: 'POST',
        url: `/v1/sessions/${id}/end`,
        payload: { reason: 'learner_exit' },
      });
      const claim = await new EvaluationRepository(connection).claim({
        sessionId: id,
        evaluationVersion: 1,
        strategyKey: 'simple_audio_text_v1',
        purpose: 'learner',
      });
      expect(claim.alreadyCompleted).toBe(false);
      if (!claim.alreadyCompleted) {
        expect(claim.input).not.toHaveProperty('conversationMode');
        expect(claim.input.turns[0]).not.toHaveProperty('sequence');
      }
    });

    it('rejects overlapping sends, retains a failed message, recovers on retry, and rejects request ID reuse', async () => {
      const session = await create();
      const active = await start(session.id);
      let rejectReply!: (error: Error) => void;
      reply.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectReply = reject;
          }),
      );
      const command = {
        requestId: randomUUID(),
        text: 'Schokolade',
        expectedSessionVersion: active.version,
      };
      const pending = server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/text/messages`,
        payload: command,
      });
      const promise = Promise.resolve(pending);
      await vi.waitFor(() => expect(rejectReply).toBeTypeOf('function'));
      const state = (
        await server.inject(`/v1/sessions/${session.id}/text`)
      ).json();
      expect(state.pendingRequest).toMatchObject({
        requestId: command.requestId,
        retryable: false,
      });
      const conflict = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/text/messages`,
        payload: { ...command, requestId: randomUUID() },
      });
      expect(conflict.statusCode).toBe(409);
      rejectReply(new Error('simulated provider failure'));
      expect((await promise).statusCode).toBe(500);
      expect(
        (await server.inject(`/v1/sessions/${session.id}/text`)).json()
          .pendingRequest.retryable,
      ).toBe(true);
      reply.mockResolvedValueOnce(ordinary);
      const retried = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/text/messages`,
        payload: command,
      });
      expect(retried.statusCode).toBe(201);
      expect(retried.json().turns).toHaveLength(3);
      expect(
        retried
          .json()
          .turns.filter((t: { speaker: string }) => t.speaker === 'learner'),
      ).toHaveLength(1);
      const mismatch = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/text/messages`,
        payload: { ...command, text: 'Different message' },
      });
      expect(mismatch.statusCode).toBe(409);
      await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/end`,
        payload: { reason: 'learner_exit' },
      });
    });
    it('reclaims an expired attempt and discards a late provider response without duplicating evidence', async () => {
      const session = await create();
      const active = await start(session.id);
      let resolveOld!: (value: TextTutorReply) => void;
      reply.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      );
      const command = {
        requestId: randomUUID(),
        text: 'Vanille bitte.',
        expectedSessionVersion: active.version,
      };
      const oldAttempt = Promise.resolve(
        server.inject({
          method: 'POST',
          url: `/v1/sessions/${session.id}/text/messages`,
          payload: command,
        }),
      );
      await vi.waitFor(() => expect(resolveOld).toBeTypeOf('function'));
      await connection.sql`UPDATE text_conversation_requests SET lease_until=now()-interval '1 second' WHERE session_id=${session.id} AND request_id=${command.requestId}`;
      reply.mockResolvedValueOnce(ordinary);
      const replacement = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/text/messages`,
        payload: command,
      });
      expect(replacement.statusCode).toBe(201);
      resolveOld({ ...ordinary, reply: 'Late duplicate reply' });
      expect((await oldAttempt).statusCode).toBe(409);
      const restored = (
        await server.inject(`/v1/sessions/${session.id}/text`)
      ).json();
      expect(restored.pendingRequest).toBeNull();
      expect(restored.session.turns).toHaveLength(3);
      expect(restored.session.turns.at(-1).liveTranscript).toBe(ordinary.reply);
      await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/end`,
        payload: { reason: 'learner_exit' },
      });
    });
    it('rejects foreign access and speech/media/evidence entrypoints for text sessions', async () => {
      const session = await create();
      const active = await start(session.id);
      subject = `${owner}-other`;
      try {
        expect(
          (await server.inject(`/v1/sessions/${session.id}/text`)).statusCode,
        ).toBe(404);
      } finally {
        subject = owner;
      }
      const rejected = [
        { url: 'activate', payload: {} },
        { url: 'realtime/connection', payload: {} },
        {
          url: 'media/uploads',
          payload: { trackKind: 'learner_audio', mediaType: 'audio/webm' },
        },
        {
          url: 'turns',
          payload: {
            id: randomUUID(),
            speaker: 'tutor',
            liveTranscript: 'Injected',
            startedAtMs: 1,
            endedAtMs: 1,
            detectedLanguage: null,
          },
        },
      ];
      for (const attempt of rejected) {
        const result = await server.inject({
          method: 'POST',
          url: `/v1/sessions/${session.id}/${attempt.url}`,
          payload: attempt.payload,
        });
        expect([400, 409]).toContain(result.statusCode);
      }
      expect(
        (
          await server.inject({
            method: 'POST',
            url: `/v1/sessions/${session.id}/end`,
            payload: { reason: 'learner_exit' },
          })
        ).json().taskOutcome,
      ).toBe('abandoned');
      const rerun = await server.inject({
        method: 'POST',
        url: `/v1/sessions/${session.id}/evaluation/rerun`,
        payload: { strategyKey: 'simple_audio_text_v1' },
      });
      expect(rerun.statusCode).toBe(400);
      expect(active.conversationMode).toBe('text');
    });
  },
);
