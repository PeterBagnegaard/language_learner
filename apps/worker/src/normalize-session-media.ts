import { DatabaseConnection } from '@language-learner/database';
import { loadWorkerConfig } from './config.js';
import { MediaNormalizationService } from './media-normalization.js';

const sessionId = process.argv.at(-1);
if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
  throw new Error('Usage: normalize-session-media <session-id>');
}

const config = loadWorkerConfig();
const connection = new DatabaseConnection(config.DATABASE_URL);

try {
  const result = await new MediaNormalizationService(
    connection,
    config,
  ).normalizeSession(sessionId);
  console.info('session_media_normalization_completed', {
    sessionId,
    normalized: result.normalized,
    skipped: result.skipped,
  });
} finally {
  await connection.close();
}
