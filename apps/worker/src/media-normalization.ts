import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  mediaReferences,
  type DatabaseConnection,
} from '@language-learner/database';
import { and, asc, eq } from 'drizzle-orm';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import type { WorkerConfig } from './config.js';

const ffmpegPath = createRequire(import.meta.url)('ffmpeg-static') as
  | string
  | null;

type MediaReference = typeof mediaReferences.$inferSelect;

export class MediaNormalizationService {
  private readonly storage: S3Client;

  constructor(
    private readonly connection: DatabaseConnection,
    private readonly config: WorkerConfig,
  ) {
    this.storage = new S3Client({
      endpoint: config.OBJECT_STORAGE_ENDPOINT,
      region: config.OBJECT_STORAGE_REGION,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.OBJECT_STORAGE_ACCESS_KEY,
        secretAccessKey: config.OBJECT_STORAGE_SECRET_KEY,
      },
    });
  }

  async normalizeSession(sessionId: string): Promise<{
    normalized: number;
    skipped: number;
  }> {
    const rows = await this.connection.database
      .select()
      .from(mediaReferences)
      .where(
        and(
          eq(mediaReferences.sessionId, sessionId),
          eq(mediaReferences.status, 'available'),
        ),
      )
      .orderBy(asc(mediaReferences.createdAt));
    if (rows.length === 0) throw new Error('No available session media found');

    let normalized = 0;
    let skipped = 0;
    for (const row of rows) {
      const didNormalize = await this.normalizeReference(row);
      if (didNormalize) normalized += 1;
      else skipped += 1;
    }
    return { normalized, skipped };
  }

  async normalizeMedia(mediaId: string): Promise<boolean> {
    const [row] = await this.connection.database
      .select()
      .from(mediaReferences)
      .where(eq(mediaReferences.id, mediaId))
      .limit(1);
    if (!row || row.status !== 'available') {
      throw new Error('Available media reference not found');
    }
    return this.normalizeReference(row);
  }

  private async normalizeReference(row: MediaReference): Promise<boolean> {
    if (row.playbackStatus === 'available') return false;
    if (!requiresPlaybackDerivative(row.mediaType)) {
      await this.markNotRequired(row.id);
      return false;
    }
    await this.normalize(row);
    return true;
  }

  private async normalize(row: MediaReference): Promise<void> {
    if (!ffmpegPath) throw new Error('FFmpeg binary is unavailable');
    const directory = await mkdtemp(join(tmpdir(), 'language-learner-media-'));
    const inputPath = join(directory, 'input.webm');
    const outputPath = join(directory, 'playback.m4a');
    try {
      const object = await this.storage.send(
        new GetObjectCommand({
          Bucket: row.storageBucket,
          Key: row.objectKey,
        }),
      );
      if (!object.Body) throw new Error('Retained media object is empty');
      await writeFile(inputPath, await object.Body.transformToByteArray());
      await runFfmpeg(ffmpegPath, inputPath, outputPath);
      const derivative = await readFile(outputPath);
      const playbackObjectKey = `${row.objectKey}.playback.m4a`;
      await this.storage.send(
        new PutObjectCommand({
          Bucket: row.storageBucket,
          Key: playbackObjectKey,
          Body: derivative,
          ContentType: 'audio/mp4',
        }),
      );
      await this.connection.database
        .update(mediaReferences)
        .set({
          playbackStatus: 'available',
          playbackObjectKey,
          playbackMediaType: 'audio/mp4',
          playbackByteLength: derivative.byteLength,
          playbackFailureCode: null,
        })
        .where(eq(mediaReferences.id, row.id));
    } catch (error) {
      await this.connection.database
        .update(mediaReferences)
        .set({
          playbackStatus: 'failed',
          playbackObjectKey: null,
          playbackMediaType: null,
          playbackByteLength: null,
          playbackFailureCode: normalizationFailureCode(error),
        })
        .where(eq(mediaReferences.id, row.id));
      throw error;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async markNotRequired(mediaId: string): Promise<void> {
    await this.connection.database
      .update(mediaReferences)
      .set({
        playbackStatus: 'not_required',
        playbackObjectKey: null,
        playbackMediaType: null,
        playbackByteLength: null,
        playbackFailureCode: null,
      })
      .where(eq(mediaReferences.id, mediaId));
  }
}

export function requiresPlaybackDerivative(mediaType: string): boolean {
  return !['audio/mp4', 'audio/m4a', 'audio/wav'].includes(
    mediaType.toLowerCase(),
  );
}

async function runFfmpeg(
  executable: string,
  inputPath: string,
  outputPath: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const process = spawn(
      executable,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputPath,
        '-map',
        '0:a:0',
        '-vn',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        outputPath,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let diagnostic = '';
    process.stderr.setEncoding('utf8');
    process.stderr.on('data', (chunk: string) => {
      diagnostic = `${diagnostic}${chunk}`.slice(-2_000);
    });
    process.once('error', reject);
    process.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}: ${diagnostic}`));
    });
  });
}

function normalizationFailureCode(error: unknown): string {
  if (!(error instanceof Error)) return 'unknown_failure';
  if (error.message.includes('FFmpeg binary')) return 'ffmpeg_unavailable';
  if (error.message.includes('Retained media object')) return 'source_empty';
  if (error.message.includes('FFmpeg exited')) return 'transcode_failed';
  return 'storage_or_runtime_failure';
}
