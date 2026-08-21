import { DatabaseConnection } from './connection.js';
import { migrate } from './migrations.js';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgres://language_learner:local-development-only@localhost:5432/language_learner';
const connection = new DatabaseConnection(databaseUrl, {
  max: 1,
  onnotice: () => undefined,
});

try {
  const applied = await migrate(connection.sql);
  console.info(
    applied.length === 0
      ? 'Database is up to date.'
      : `Applied migrations: ${applied.join(', ')}`,
  );
} finally {
  await connection.close();
}
