import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  dictionaryEntrySchema,
  dictionaryMatchPositionSchema,
  dictionaryMatchInputSchema,
  validateDictionaryParent,
  DomainError,
  matchDictionary,
  type DictionaryListItem,
  type DictionaryListQuery,
  type DictionaryInput,
} from '@language-learner/backend';
import {
  DatabaseConnection,
  dictionaryEntries,
} from '@language-learner/database';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { APP_DATABASE } from '../database.js';
import { Phase1Service } from '../phase1/phase1.service.js';

@Injectable()
export class DictionaryService {
  constructor(
    @Inject(APP_DATABASE) private readonly connection: DatabaseConnection,
    @Inject(Phase1Service) private readonly profiles: Phase1Service,
  ) {}
  private async learner(subject: string) {
    const learner = await this.profiles.getLearner(subject);
    if (!learner)
      throw new DomainError('not_found', 'Learner profile not found');
    return learner.id;
  }
  private async withRelationships(
    learnerId: string,
    rows: (typeof dictionaryEntries.$inferSelect)[],
    database: Pick<DatabaseConnection['database'], 'select'> = this.connection
      .database,
  ): Promise<DictionaryListItem[]> {
    const ids = rows.map((row) => row.id);
    const parentIds = rows.flatMap((row) =>
      row.parentId ? [row.parentId] : [],
    );
    const [children, parents] = await Promise.all([
      ids.length
        ? database
            .select({ parentId: dictionaryEntries.parentId })
            .from(dictionaryEntries)
            .where(
              and(
                eq(dictionaryEntries.learnerId, learnerId),
                inArray(dictionaryEntries.parentId, ids),
              ),
            )
        : [],
      parentIds.length
        ? database
            .select({ id: dictionaryEntries.id, name: dictionaryEntries.name })
            .from(dictionaryEntries)
            .where(
              and(
                eq(dictionaryEntries.learnerId, learnerId),
                inArray(dictionaryEntries.id, parentIds),
              ),
            )
        : [],
    ]);
    const childCounts = new Map<string, number>();
    for (const child of children) {
      if (child.parentId)
        childCounts.set(
          child.parentId,
          (childCounts.get(child.parentId) ?? 0) + 1,
        );
    }
    const parentNames = new Map(
      parents.map((parent) => [parent.id, parent.name]),
    );
    return rows.map((row) => ({
      ...dictionaryEntrySchema.parse(publicEntry(row)),
      parentName: row.parentId ? (parentNames.get(row.parentId) ?? null) : null,
      childCount: childCounts.get(row.id) ?? 0,
    }));
  }
  async list(subject: string, query: DictionaryListQuery) {
    const learnerId = await this.learner(subject);
    const filters = [
      eq(dictionaryEntries.learnerId, learnerId),
      eq(dictionaryEntries.language, query.language),
    ];
    if (query.rootOnly === 'true')
      filters.push(isNull(dictionaryEntries.parentId));
    if (query.parentId)
      filters.push(eq(dictionaryEntries.parentId, query.parentId));
    if (query.q) {
      const pattern = `%${query.q}%`;
      filters.push(
        or(
          ilike(dictionaryEntries.name, pattern),
          ilike(dictionaryEntries.description, pattern),
          ilike(sql`${dictionaryEntries.forms}::text`, pattern),
        )!,
      );
    }
    const rows = await this.connection.database
      .select()
      .from(dictionaryEntries)
      .where(and(...filters))
      .orderBy(asc(dictionaryEntries.name), asc(dictionaryEntries.id))
      .limit(query.limit + 1)
      .offset(query.page * query.limit);
    const hasMore = rows.length > query.limit;
    const pageRows = rows.slice(0, query.limit);
    return {
      items: await this.withRelationships(learnerId, pageRows),
      nextPage: hasMore ? query.page + 1 : null,
    };
  }
  async create(subject: string, input: DictionaryInput) {
    const learnerId = await this.learner(subject);
    return this.connection.database.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${learnerId}))`,
      );
      const entries = await tx
        .select()
        .from(dictionaryEntries)
        .where(eq(dictionaryEntries.learnerId, learnerId));
      validateDictionaryParent(
        input,
        null,
        entries.map((row) => dictionaryEntrySchema.parse(publicEntry(row))),
      );
      const [row] = await tx
        .insert(dictionaryEntries)
        .values({ ...input, learnerId })
        .returning();
      return dictionaryEntrySchema.parse(publicEntry(row!));
    });
  }
  async update(
    subject: string,
    id: string,
    input: DictionaryInput,
    revision: number,
  ) {
    const learnerId = await this.learner(subject);
    return this.connection.database.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${learnerId}))`,
      );
      const rows = await tx
        .select()
        .from(dictionaryEntries)
        .where(eq(dictionaryEntries.learnerId, learnerId));
      if (!rows.some((row) => row.id === id && row.revision === revision))
        throw new DomainError(
          'conflict',
          'Entry changed or was removed. Reload before editing.',
        );
      validateDictionaryParent(
        input,
        id,
        rows.map((row) => dictionaryEntrySchema.parse(publicEntry(row))),
      );
      const [row] = await tx
        .update(dictionaryEntries)
        .set({ ...input, revision: revision + 1, updatedAt: new Date() })
        .where(
          and(
            eq(dictionaryEntries.id, id),
            eq(dictionaryEntries.learnerId, learnerId),
            eq(dictionaryEntries.revision, revision),
          ),
        )
        .returning();
      return dictionaryEntrySchema.parse(publicEntry(row!));
    });
  }
  async remove(subject: string, id: string) {
    const learnerId = await this.learner(subject);
    return this.connection.database.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${learnerId}))`,
      );
      const children = await tx
        .select()
        .from(dictionaryEntries)
        .where(
          and(
            eq(dictionaryEntries.parentId, id),
            eq(dictionaryEntries.learnerId, learnerId),
          ),
        );
      if (children.length)
        throw new DomainError(
          'conflict',
          'This main entry has children. Edit each child to reassign it or choose Independent main entry before deleting.',
        );
      await tx
        .delete(dictionaryEntries)
        .where(
          and(
            eq(dictionaryEntries.id, id),
            eq(dictionaryEntries.learnerId, learnerId),
          ),
        );
      return { deleted: true };
    });
  }
  async match(
    subject: string,
    input: z.infer<typeof dictionaryMatchInputSchema>,
  ) {
    const learnerId = await this.learner(subject);
    return this.connection.database.transaction(
      async (tx) => {
        const scope = and(
          eq(dictionaryEntries.learnerId, learnerId),
          eq(dictionaryEntries.language, input.language),
        );
        // Notes can be large. Only matching metadata is read for the whole dictionary.
        const items = await tx
          .select({
            id: dictionaryEntries.id,
            parentId: dictionaryEntries.parentId,
            language: dictionaryEntries.language,
            name: dictionaryEntries.name,
            forms: dictionaryEntries.forms,
            revision: dictionaryEntries.revision,
          })
          .from(dictionaryEntries)
          .where(scope)
          .orderBy(asc(dictionaryEntries.id));
        const binding = createHash('sha256')
          .update(
            JSON.stringify([
              1,
              learnerId,
              input.language,
              input.text,
              items.map((item) => [item.id, item.revision]),
            ]),
          )
          .digest('hex');
        let position;
        if (input.continuation) {
          let cursor;
          try {
            cursor = continuationSchema.parse(
              JSON.parse(
                Buffer.from(input.continuation, 'base64url').toString('utf8'),
              ),
            );
          } catch {
            throw new DomainError(
              'invalid_command',
              'Invalid dictionary continuation. Retry lookup.',
            );
          }
          if (cursor.binding !== binding)
            throw new DomainError(
              'conflict',
              'The dictionary or lookup changed. Retry lookup.',
            );
          if (cursor.position.entry > items.length)
            throw new DomainError(
              'invalid_command',
              'Invalid dictionary continuation. Retry lookup.',
            );
          position = cursor.position;
        }
        const { nextPosition, ...result } = matchDictionary(
          input.text,
          input.language,
          items,
          position ? { position } : {},
        );
        const byId = new Map(items.map((item) => [item.id, item]));
        const neededIds = new Set(
          result.matches.flatMap((match) => {
            const entry = byId.get(match.entryId)!;
            return [entry.id, ...(entry.parentId ? [entry.parentId] : [])];
          }),
        );
        const rows = neededIds.size
          ? await tx
              .select()
              .from(dictionaryEntries)
              .where(and(scope, inArray(dictionaryEntries.id, [...neededIds])))
          : [];
        return {
          ...result,
          entries: await this.withRelationships(learnerId, rows, tx),
          continuation: nextPosition
            ? Buffer.from(
                JSON.stringify({
                  version: 1,
                  binding,
                  position: nextPosition,
                }),
              ).toString('base64url')
            : null,
        };
      },
      { isolationLevel: 'repeatable read' },
    );
  }
}

function publicEntry(row: typeof dictionaryEntries.$inferSelect) {
  const { id, parentId, language, name, description, forms, revision } = row;
  return {
    id,
    parentId,
    language,
    name,
    description,
    forms,
    revision,
  };
}

// A cursor is a validated traversal position, not an authorization credential.
// Every request independently scopes reads to the authenticated learner/language.
const continuationSchema = z.strictObject({
  version: z.literal(1),
  binding: z.string().regex(/^[a-f0-9]{64}$/u),
  position: dictionaryMatchPositionSchema,
});
