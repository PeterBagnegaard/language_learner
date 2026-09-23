import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type {
  AudioEvidence,
  EvaluationAudioEvidenceProvider,
  EvaluationAudioSource,
} from '@language-learner/backend';
import {
  mediaReferences,
  type DatabaseConnection,
} from '@language-learner/database';
import { eq } from 'drizzle-orm';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import type { WorkerConfig } from './config.js';

const ffmpegPath = createRequire(import.meta.url)('ffmpeg-static') as
  | string
  | null;

export class S3EvaluationAudioEvidenceProvider
  implements EvaluationAudioEvidenceProvider
{
  private readonly client: S3Client;
  private readonly sourceCache = new Map<string, Promise<Uint8Array>>();

  constructor(
    private readonly connection: DatabaseConnection,
    private readonly config: WorkerConfig,
    private readonly segmentExtractors: readonly AudioSegmentExtractor[] = defaultSegmentExtractors(),
  ) {
    this.client = new S3Client({
      endpoint: config.OBJECT_STORAGE_ENDPOINT,
      region: config.OBJECT_STORAGE_REGION,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.OBJECT_STORAGE_ACCESS_KEY,
        secretAccessKey: config.OBJECT_STORAGE_SECRET_KEY,
      },
    });
  }

  async readComplete(source: EvaluationAudioSource): Promise<AudioEvidence> {
    const stored = await this.readStored(source);
    return {
      sourceId: source.id,
      mediaType: source.mediaType,
      bytes: stored,
      startMs: source.timelineStartMs ?? 0,
      endMs:
        source.durationMs === null
          ? null
          : (source.timelineStartMs ?? 0) + source.durationMs,
    };
  }

  async readSpan(
    source: EvaluationAudioSource,
    startMs: number,
    endMs: number,
  ): Promise<AudioEvidence | null> {
    const complete = await this.readStored(source);
    const span = sessionSpanToTrackSpan(source, startMs, endMs);
    if (!span) return null;
    const extractor = this.segmentExtractors.find((candidate) =>
      candidate.supports(source.mediaType, complete),
    );
    if (!extractor) return null;
    const sliced = await extractor.extract(
      complete,
      span.trackStartMs,
      span.trackEndMs,
    );
    if (!sliced) return null;
    return {
      sourceId: source.id,
      mediaType: 'audio/wav',
      bytes: sliced,
      startMs: span.sessionStartMs,
      endMs: span.sessionEndMs,
    };
  }

  private async readStored(source: EvaluationAudioSource): Promise<Uint8Array> {
    const cached = this.sourceCache.get(source.id);
    if (cached) return cached;
    const pending = this.downloadStored(source);
    this.sourceCache.set(source.id, pending);
    try {
      return await pending;
    } catch (error) {
      this.sourceCache.delete(source.id);
      throw error;
    }
  }

  private async downloadStored(
    source: EvaluationAudioSource,
  ): Promise<Uint8Array> {
    const [row] = await this.connection.database
      .select({
        objectKey: mediaReferences.objectKey,
        storageBucket: mediaReferences.storageBucket,
        status: mediaReferences.status,
      })
      .from(mediaReferences)
      .where(eq(mediaReferences.id, source.id))
      .limit(1);
    if (!row || row.status !== 'available') {
      throw new Error('Evaluation audio is unavailable');
    }
    const object = await this.client.send(
      new GetObjectCommand({ Bucket: row.storageBucket, Key: row.objectKey }),
    );
    if (!object.Body) throw new Error('Evaluation audio object is empty');
    return object.Body.transformToByteArray();
  }
}

export function sessionSpanToTrackSpan(
  source: EvaluationAudioSource,
  requestedSessionStartMs: number,
  requestedSessionEndMs: number,
): {
  sessionStartMs: number;
  sessionEndMs: number;
  trackStartMs: number;
  trackEndMs: number;
} | null {
  const timelineStartMs = source.timelineStartMs ?? 0;
  const timelineEndMs =
    source.durationMs === null
      ? Number.POSITIVE_INFINITY
      : timelineStartMs + source.durationMs;
  const sessionStartMs = Math.max(requestedSessionStartMs, timelineStartMs);
  const sessionEndMs = Math.min(requestedSessionEndMs, timelineEndMs);
  if (sessionEndMs <= sessionStartMs) return null;
  return {
    sessionStartMs,
    sessionEndMs,
    trackStartMs: sessionStartMs - timelineStartMs,
    trackEndMs: sessionEndMs - timelineStartMs,
  };
}

export interface AudioSegmentExtractor {
  supports(mediaType: string, bytes: Uint8Array): boolean;
  extract(
    bytes: Uint8Array,
    startMs: number,
    endMs: number,
  ): Promise<Uint8Array | null>;
}

export class PcmWavAudioSegmentExtractor implements AudioSegmentExtractor {
  supports(mediaType: string, bytes: Uint8Array): boolean {
    return (
      mediaType.includes('wav') &&
      bytes.byteLength >= 12 &&
      ascii(bytes, 0, 4) === 'RIFF' &&
      ascii(bytes, 8, 4) === 'WAVE'
    );
  }

  async extract(
    bytes: Uint8Array,
    startMs: number,
    endMs: number,
  ): Promise<Uint8Array | null> {
    return slicePcmWav(bytes, startMs, endMs);
  }
}

export class FfmpegAudioSegmentExtractor implements AudioSegmentExtractor {
  constructor(private readonly executable: string) {}

  supports(mediaType: string, bytes: Uint8Array): boolean {
    return mediaType.toLowerCase().startsWith('audio/') && bytes.length > 0;
  }

  async extract(
    bytes: Uint8Array,
    startMs: number,
    endMs: number,
  ): Promise<Uint8Array | null> {
    if (endMs <= startMs) return null;
    try {
      return await transcodeAudioExcerpt(
        this.executable,
        bytes,
        startMs,
        endMs,
      );
    } catch (error) {
      console.error('evaluation_audio_excerpt_failed', {
        errorType: error instanceof Error ? error.name : 'unknown',
      });
      return null;
    }
  }
}

function defaultSegmentExtractors(): AudioSegmentExtractor[] {
  return [
    new PcmWavAudioSegmentExtractor(),
    ...(ffmpegPath ? [new FfmpegAudioSegmentExtractor(ffmpegPath)] : []),
  ];
}

async function transcodeAudioExcerpt(
  executable: string,
  bytes: Uint8Array,
  startMs: number,
  endMs: number,
): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    const process = spawn(
      executable,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        '-ss',
        (startMs / 1_000).toFixed(3),
        '-t',
        ((endMs - startMs) / 1_000).toFixed(3),
        '-map',
        '0:a:0',
        '-vn',
        '-c:a',
        'pcm_s16le',
        '-f',
        'wav',
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const output: Buffer[] = [];
    let diagnostic = '';
    process.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    process.stderr.setEncoding('utf8');
    process.stderr.on('data', (chunk: string) => {
      diagnostic = `${diagnostic}${chunk}`.slice(-2_000);
    });
    process.once('error', reject);
    process.stdin.on('error', (error: NodeJS.ErrnoException) => {
      // FFmpeg may stop reading as soon as the requested excerpt is complete,
      // while Node is still flushing the remainder of the source track.
      if (error.code !== 'EPIPE') reject(error);
    });
    process.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`FFmpeg exited with code ${code}: ${diagnostic}`));
        return;
      }
      const result = Buffer.concat(output);
      if (result.length === 0) {
        reject(new Error('FFmpeg produced an empty audio excerpt'));
        return;
      }
      resolve(result);
    });
    process.stdin.end(Buffer.from(bytes));
  });
}

export async function transcodeToRealtimePcm(
  bytes: Uint8Array,
): Promise<Uint8Array> {
  if (!ffmpegPath) {
    throw new Error('FFmpeg is unavailable for realtime audio conversion');
  }
  return transcodeAudio(ffmpegPath, bytes, [
    '-map',
    '0:a:0',
    '-vn',
    '-ac',
    '1',
    '-ar',
    '24000',
    '-c:a',
    'pcm_s16le',
    '-f',
    's16le',
    'pipe:1',
  ]);
}

async function transcodeAudio(
  executable: string,
  bytes: Uint8Array,
  outputArguments: readonly string[],
): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    const process = spawn(
      executable,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        'pipe:0',
        ...outputArguments,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    const output: Buffer[] = [];
    let diagnostic = '';
    process.stdout.on('data', (chunk: Buffer) => output.push(chunk));
    process.stderr.setEncoding('utf8');
    process.stderr.on('data', (chunk: string) => {
      diagnostic = `${diagnostic}${chunk}`.slice(-2_000);
    });
    process.once('error', reject);
    process.stdin.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') reject(error);
    });
    process.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`FFmpeg exited with code ${code}: ${diagnostic}`));
        return;
      }
      const result = Buffer.concat(output);
      if (result.length === 0) {
        reject(new Error('FFmpeg produced empty realtime PCM audio'));
        return;
      }
      resolve(result);
    });
    process.stdin.end(Buffer.from(bytes));
  });
}

export function slicePcmWav(
  bytes: Uint8Array,
  requestedStartMs: number,
  requestedEndMs: number,
): Uint8Array | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE') {
    return null;
  }
  let offset = 12;
  let format: { channels: number; sampleRate: number; bits: number } | null =
    null;
  let dataOffset = -1;
  let dataLength = 0;
  while (offset + 8 <= bytes.byteLength) {
    const id = ascii(bytes, offset, 4);
    const length = view.getUint32(offset + 4, true);
    const bodyOffset = offset + 8;
    if (bodyOffset + length > bytes.byteLength) return null;
    if (id === 'fmt ' && length >= 16) {
      if (view.getUint16(bodyOffset, true) !== 1) return null;
      format = {
        channels: view.getUint16(bodyOffset + 2, true),
        sampleRate: view.getUint32(bodyOffset + 4, true),
        bits: view.getUint16(bodyOffset + 14, true),
      };
    }
    if (id === 'data') {
      dataOffset = bodyOffset;
      dataLength = length;
      break;
    }
    offset = bodyOffset + length + (length % 2);
  }
  if (!format || dataOffset < 0 || format.bits !== 16) return null;
  const blockAlign = format.channels * (format.bits / 8);
  const bytesPerMs = (format.sampleRate * blockAlign) / 1_000;
  const startByte = Math.min(
    dataLength,
    Math.max(
      0,
      Math.floor((requestedStartMs * bytesPerMs) / blockAlign) * blockAlign,
    ),
  );
  const endByte = Math.min(
    dataLength,
    Math.max(
      startByte,
      Math.ceil((requestedEndMs * bytesPerMs) / blockAlign) * blockAlign,
    ),
  );
  const pcm = bytes.subarray(dataOffset + startByte, dataOffset + endByte);
  const output = new Uint8Array(44 + pcm.byteLength);
  const outputView = new DataView(output.buffer);
  writeAscii(output, 0, 'RIFF');
  outputView.setUint32(4, 36 + pcm.byteLength, true);
  writeAscii(output, 8, 'WAVE');
  writeAscii(output, 12, 'fmt ');
  outputView.setUint32(16, 16, true);
  outputView.setUint16(20, 1, true);
  outputView.setUint16(22, format.channels, true);
  outputView.setUint32(24, format.sampleRate, true);
  outputView.setUint32(28, format.sampleRate * blockAlign, true);
  outputView.setUint16(32, blockAlign, true);
  outputView.setUint16(34, format.bits, true);
  writeAscii(output, 36, 'data');
  outputView.setUint32(40, pcm.byteLength, true);
  output.set(pcm, 44);
  return output;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function writeAscii(bytes: Uint8Array, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    bytes[offset + index] = value.charCodeAt(index);
  }
}
