import { DatabaseConnection } from '@language-learner/database';
import { PgBoss } from 'pg-boss';
import { loadWorkerConfig } from './config.js';
import {
  EvaluationRepository,
  type EvaluationJobPayload,
} from './evaluation.repository.js';
import { EvaluationJobService } from './evaluation.service.js';
import { createEvaluationStrategy } from './evaluation-strategy.js';
import { MediaNormalizationService } from './media-normalization.js';
import { evaluationJobPayload } from './evaluation-job-payload.js';

const evaluationQueueName = 'evaluate-session';
const mediaQueueName = 'normalize-media';

async function bootstrap(): Promise<void> {
  const config = loadWorkerConfig();
  const connection = new DatabaseConnection(config.DATABASE_URL);
  const repository = new EvaluationRepository(connection);
  const evaluations = new EvaluationJobService(repository, (strategyKey) =>
    createEvaluationStrategy(config, connection, strategyKey),
  );
  const media = new MediaNormalizationService(connection, config);
  const boss = new PgBoss(config.DATABASE_URL);
  boss.on('error', (error) => {
    console.error('evaluation_queue_error', { errorType: error.name });
  });
  await boss.start();
  await boss.createQueue(evaluationQueueName, {
    policy: 'singleton',
    retryLimit: 3,
    retryDelay: 15,
    retryBackoff: true,
  });
  await boss.createQueue(mediaQueueName, {
    policy: 'singleton',
    retryLimit: 3,
    retryDelay: 15,
    retryBackoff: true,
  });
  await boss.work<EvaluationJobPayload>(evaluationQueueName, async ([job]) => {
    if (!job) return;
    console.info('evaluation_job_started', {
      jobId: job.id,
      sessionId: job.data.sessionId,
      evaluationVersion: job.data.evaluationVersion,
    });
    try {
      await evaluations.run(job.data);
      console.info('evaluation_job_completed', {
        jobId: job.id,
        sessionId: job.data.sessionId,
        evaluationVersion: job.data.evaluationVersion,
      });
    } catch (error) {
      console.error('evaluation_job_failed', {
        jobId: job.id,
        sessionId: job.data.sessionId,
        evaluationVersion: job.data.evaluationVersion,
        errorType: error instanceof Error ? error.name : 'unknown',
        message: error instanceof Error ? error.message.slice(0, 2_000) : null,
      });
      throw error;
    }
  });
  await boss.work<{ mediaId: string }>(mediaQueueName, async ([job]) => {
    if (!job) return;
    console.info('media_normalization_job_started', {
      jobId: job.id,
      mediaId: job.data.mediaId,
    });
    try {
      const normalized = await media.normalizeMedia(job.data.mediaId);
      console.info('media_normalization_job_completed', {
        jobId: job.id,
        mediaId: job.data.mediaId,
        normalized,
      });
    } catch (error) {
      console.error('media_normalization_job_failed', {
        jobId: job.id,
        mediaId: job.data.mediaId,
        errorType: error instanceof Error ? error.name : 'unknown',
      });
      throw error;
    }
  });

  let dispatching = false;
  const dispatch = async () => {
    if (dispatching) return;
    dispatching = true;
    try {
      for (const outbox of await repository.pendingOutbox()) {
        if (outbox.jobType === 'evaluate_session') {
          const payload = evaluationJobPayload(outbox.payload);
          await boss.send(evaluationQueueName, payload, {
            singletonKey: `${payload.sessionId}:${payload.evaluationVersion}`,
          });
        } else if (outbox.jobType === 'normalize_media') {
          const payload = mediaJobPayload(outbox.payload);
          await boss.send(mediaQueueName, payload, {
            singletonKey: payload.mediaId,
          });
        } else {
          throw new Error(`Unsupported outbox job type: ${outbox.jobType}`);
        }
        await repository.markOutboxProcessed(outbox.id);
      }
    } finally {
      dispatching = false;
    }
  };
  await dispatch();
  const interval = setInterval(
    () =>
      void dispatch().catch((error) => {
        console.error('evaluation_outbox_dispatch_failed', {
          errorType: error instanceof Error ? error.name : 'unknown',
        });
      }),
    config.EVALUATION_OUTBOX_POLL_MS,
  );
  console.info('evaluation_worker_ready', {
    outboxPollMs: config.EVALUATION_OUTBOX_POLL_MS,
  });

  const shutdown = async () => {
    clearInterval(interval);
    await boss.stop({ graceful: true, timeout: 30_000 });
    await connection.close();
  };
  process.once('SIGINT', () => void shutdown().then(() => process.exit(0)));
  process.once('SIGTERM', () => void shutdown().then(() => process.exit(0)));
}

function mediaJobPayload(value: Record<string, unknown>): { mediaId: string } {
  if (typeof value.mediaId !== 'string') {
    throw new Error('Invalid media normalization outbox payload');
  }
  return { mediaId: value.mediaId };
}

void bootstrap().catch((error) => {
  console.error('evaluation_worker_start_failed', {
    errorType: error instanceof Error ? error.name : 'unknown',
  });
  process.exitCode = 1;
});
