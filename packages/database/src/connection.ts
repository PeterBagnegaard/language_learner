import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import * as schema from './schema.js';

export type Database = PostgresJsDatabase<typeof schema>;

export class DatabaseConnection {
  readonly sql: Sql;
  readonly database: Database;

  constructor(
    url: string,
    options: postgres.Options<Record<string, never>> = {},
  ) {
    this.sql = postgres(url, { max: 10, ...options });
    this.database = drizzle(this.sql, { schema });
  }

  async close(): Promise<void> {
    await this.sql.end();
  }
}
