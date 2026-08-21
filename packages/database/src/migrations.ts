import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Sql } from 'postgres';

type AppliedMigration = {
  name: string;
  checksum: string;
};

const defaultMigrationsDirectory = fileURLToPath(
  new URL('../migrations/', import.meta.url),
);

export async function migrate(
  sql: Sql,
  migrationsDirectory = defaultMigrationsDirectory,
): Promise<string[]> {
  const names = (await readdir(migrationsDirectory))
    .filter((name) => /^\d+.*\.sql$/.test(name))
    .sort();

  return sql.begin(async (transaction) => {
    await transaction`SELECT pg_advisory_xact_lock(hashtext('language_learner_schema_migrations'))`;
    await transaction.unsafe(`
      CREATE TABLE IF NOT EXISTS app_schema_migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const applied = await transaction<AppliedMigration[]>`
      SELECT name, checksum
      FROM app_schema_migrations
      ORDER BY name
    `;
    const byName = new Map(applied.map((item) => [item.name, item.checksum]));
    const newlyApplied: string[] = [];

    for (const name of names) {
      const contents = await readFile(`${migrationsDirectory}/${name}`, 'utf8');
      const checksum = createHash('sha256').update(contents).digest('hex');
      const previousChecksum = byName.get(name);
      if (previousChecksum) {
        if (previousChecksum !== checksum) {
          throw new Error(`Applied migration has changed: ${name}`);
        }
        continue;
      }

      await transaction.unsafe(contents);
      await transaction`
        INSERT INTO app_schema_migrations (name, checksum)
        VALUES (${name}, ${checksum})
      `;
      newlyApplied.push(name);
    }

    return newlyApplied;
  });
}
