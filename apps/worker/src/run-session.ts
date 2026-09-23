import { DatabaseConnection } from '@language-learner/database';
import { z } from 'zod';
import { loadWorkerConfig } from './config.js';
import { EvaluationRepository } from './evaluation.repository.js';
import { EvaluationJobService } from './evaluation.service.js';
import { createEvaluationStrategy } from './evaluation-strategy.js';
import { evaluationJobPayload } from './evaluation-job-payload.js';

async function main(): Promise<void> {
  const arguments_ = process.argv.slice(2).filter((value) => value !== '--');
  if (arguments_.length !== 2) {
    throw new Error(
      'Usage: pnpm evaluation:run-session -- <session-id> <evaluation-version>',
    );
  }
  const sessionId = z.string().uuid().parse(arguments_[0]);
  const evaluationVersion = z.coerce
    .number()
    .int()
    .positive()
    .parse(arguments_[1]);
  const config = loadWorkerConfig();
  const connection = new DatabaseConnection(config.DATABASE_URL);
  try {
    const repository = new EvaluationRepository(connection);
    const outbox = await repository.pendingSessionEvaluationOutbox(
      sessionId,
      evaluationVersion,
    );
    if (!outbox) {
      throw new Error(
        `No pending evaluation job exists for session ${sessionId} version ${evaluationVersion}`,
      );
    }
    const payload = evaluationJobPayload(outbox.payload);
    const service = new EvaluationJobService(repository, (strategyKey) =>
      createEvaluationStrategy(config, connection, strategyKey),
    );
    console.info('selected_evaluation_started', {
      sessionId,
      evaluationVersion,
    });
    await service.run(payload);
    await repository.markOutboxProcessed(outbox.id);
    console.info('selected_evaluation_completed', {
      sessionId,
      evaluationVersion,
    });
  } finally {
    await connection.close();
  }
}

void main().catch((error) => {
  console.error('selected_evaluation_failed', {
    errorType: error instanceof Error ? error.name : 'unknown',
    message: error instanceof Error ? error.message.slice(0, 2_000) : null,
  });
  process.exitCode = 1;
});
