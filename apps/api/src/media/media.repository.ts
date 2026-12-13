import { DomainError } from '@language-learner/backend';
import {
  appUsers,
  type DatabaseConnection,
  jobOutbox,
  mediaReferences,
  sessions,
} from '@language-learner/database';
import { and, asc, eq } from 'drizzle-orm';

export type MediaReference = typeof mediaReferences.$inferSelect;

export class MediaRepository {
  constructor(private readonly connection: DatabaseConnection) {}

  async createPending(
    externalSubject: string,
    input: Omit<typeof mediaReferences.$inferInsert, 'ownerUserId'>,
  ): Promise<MediaReference> {
    return this.connection.database.transaction(async (transaction) => {
      const [owned] = await transaction
        .select({
          ownerUserId: sessions.ownerUserId,
          status: sessions.status,
          conversationMode: sessions.conversationMode,
        })
        .from(sessions)
        .innerJoin(appUsers, eq(appUsers.id, sessions.ownerUserId))
        .where(
          and(
            eq(sessions.id, input.sessionId),
            eq(appUsers.externalSubject, externalSubject),
          ),
        )
        .limit(1)
        .for('update');
      if (!owned) throw new DomainError('not_found', 'Session not found');
      if (owned.conversationMode === 'text')
        throw new DomainError(
          'invalid_command',
          'Written conversations do not accept audio uploads',
        );
      if (owned.status !== 'active') {
        throw new DomainError(
          'invalid_state',
          'Media uploads require an active session',
        );
      }
      const [created] = await transaction
        .insert(mediaReferences)
        .values({ ...input, ownerUserId: owned.ownerUserId })
        .returning();
      if (!created) throw new Error('Failed to create media reference');
      return created;
    });
  }

  async getOwned(
    externalSubject: string,
    sessionId: string,
    mediaId: string,
  ): Promise<MediaReference> {
    const [row] = await this.connection.database
      .select({ media: mediaReferences })
      .from(mediaReferences)
      .innerJoin(appUsers, eq(appUsers.id, mediaReferences.ownerUserId))
      .where(
        and(
          eq(mediaReferences.id, mediaId),
          eq(mediaReferences.sessionId, sessionId),
          eq(appUsers.externalSubject, externalSubject),
        ),
      )
      .limit(1);
    if (!row) throw new DomainError('not_found', 'Media reference not found');
    return row.media;
  }

  async listOwned(
    externalSubject: string,
    sessionId: string,
  ): Promise<MediaReference[]> {
    const rows = await this.connection.database
      .select({ media: mediaReferences })
      .from(mediaReferences)
      .innerJoin(appUsers, eq(appUsers.id, mediaReferences.ownerUserId))
      .where(
        and(
          eq(mediaReferences.sessionId, sessionId),
          eq(appUsers.externalSubject, externalSubject),
        ),
      )
      .orderBy(asc(mediaReferences.createdAt));
    return rows.map(({ media }) => media);
  }

  async finalize(
    externalSubject: string,
    sessionId: string,
    mediaId: string,
    input: {
      byteLength: number;
      durationMs: number;
      checksumSha256: string | null;
      timelineStartMs: number | null;
      timelineAlignment: 'exact' | 'estimated' | 'unknown';
      timelineAlignmentMethod:
        | 'legacy_client_clock'
        | 'recorder_request'
        | 'recorder_start_bounds'
        | 'recorder_stop_duration_bounds'
        | 'native_sample_clock'
        | null;
      timelineUncertaintyMs: number | null;
    },
  ): Promise<MediaReference> {
    return this.connection.database.transaction(async (transaction) => {
      const [owned] = await transaction
        .select({ media: mediaReferences })
        .from(mediaReferences)
        .innerJoin(appUsers, eq(appUsers.id, mediaReferences.ownerUserId))
        .where(
          and(
            eq(mediaReferences.id, mediaId),
            eq(mediaReferences.sessionId, sessionId),
            eq(appUsers.externalSubject, externalSubject),
          ),
        )
        .limit(1)
        .for('update');
      if (!owned) {
        throw new DomainError('not_found', 'Media reference not found');
      }
      if (owned.media.status === 'available') return owned.media;
      if (owned.media.status !== 'pending') {
        throw new DomainError('invalid_state', 'Media upload is not pending');
      }
      const [updated] = await transaction
        .update(mediaReferences)
        .set({
          ...input,
          status: 'available',
          finalizedAt: new Date(),
        })
        .where(eq(mediaReferences.id, mediaId))
        .returning();
      if (!updated) throw new Error('Failed to finalize media reference');
      if (updated.playbackStatus === 'pending') {
        await transaction
          .insert(jobOutbox)
          .values({
            jobType: 'normalize_media',
            aggregateId: updated.id,
            dedupeKey: `normalize_media:${updated.id}`,
            payload: { mediaId: updated.id },
          })
          .onConflictDoNothing({ target: jobOutbox.dedupeKey });
      }
      return updated;
    });
  }
}
