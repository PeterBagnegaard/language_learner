import { DomainError } from '@language-learner/backend';
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../config.js';
import { MediaRepository, type MediaReference } from './media.repository.js';
import { S3ObjectStorageProvider } from './object-storage.js';

@Injectable()
export class MediaService {
  constructor(
    @Inject(MediaRepository) private readonly repository: MediaRepository,
    @Inject(S3ObjectStorageProvider)
    private readonly storage: S3ObjectStorageProvider,
    @Inject('APP_CONFIG') private readonly config: AppConfig,
  ) {}

  async createUpload(
    externalSubject: string,
    sessionId: string,
    input: {
      trackKind: 'learner_audio' | 'tutor_audio';
      mediaType: string;
    },
  ) {
    const id = randomUUID();
    const objectKey = `sessions/${sessionId}/${id}`;
    const expiresAt = new Date(
      Date.now() + this.config.AUDIO_RETENTION_DAYS * 24 * 60 * 60 * 1_000,
    );
    const media = await this.repository.createPending(externalSubject, {
      id,
      sessionId,
      trackKind: input.trackKind,
      storageProvider: 's3',
      storageBucket: this.config.OBJECT_STORAGE_BUCKET,
      objectKey,
      mediaType: input.mediaType,
      playbackStatus: requiresPlaybackDerivative(input.mediaType)
        ? 'pending'
        : 'not_required',
      expiresAt,
      status: 'pending',
    });
    const upload = await this.storage.createUploadUrl({
      objectKey,
      mediaType: input.mediaType,
    });
    return {
      media: this.response(media),
      upload: {
        method: 'PUT' as const,
        url: upload.url,
        headers: { 'Content-Type': input.mediaType },
        expiresAt: upload.expiresAt.toISOString(),
      },
    };
  }

  async finalizeUpload(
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
  ) {
    const pending = await this.repository.getOwned(
      externalSubject,
      sessionId,
      mediaId,
    );
    if (pending.status === 'available') return this.response(pending);
    if (pending.status !== 'pending') {
      throw new DomainError('invalid_state', 'Media upload is not pending');
    }
    const object = await this.storage.inspectObject(pending.objectKey);
    if (object.byteLength !== null && object.byteLength !== input.byteLength) {
      throw new DomainError(
        'invalid_command',
        'Uploaded media length does not match finalization metadata',
      );
    }
    if (object.mediaType && object.mediaType !== pending.mediaType) {
      throw new DomainError(
        'invalid_command',
        'Uploaded media type does not match the pending reference',
      );
    }
    return this.response(
      await this.repository.finalize(
        externalSubject,
        sessionId,
        mediaId,
        input,
      ),
    );
  }

  async playback(
    externalSubject: string,
    sessionId: string,
    mediaId: string,
    variant: 'auto' | 'original' = 'auto',
  ) {
    const media = await this.repository.getOwned(
      externalSubject,
      sessionId,
      mediaId,
    );
    if (media.status !== 'available') {
      throw new DomainError('invalid_state', 'Media is not available');
    }
    if (media.expiresAt.getTime() <= Date.now()) {
      throw new DomainError('invalid_state', 'Media retention has expired');
    }
    const usesDerivative =
      variant !== 'original' &&
      media.playbackStatus === 'available' &&
      media.playbackObjectKey !== null &&
      media.playbackMediaType !== null;
    const playbackMediaType = usesDerivative
      ? media.playbackMediaType!
      : media.mediaType;
    const playback = await this.storage.createPlaybackUrl({
      objectKey: usesDerivative ? media.playbackObjectKey! : media.objectKey,
    });
    return {
      media: this.response(media),
      playback: {
        method: 'GET' as const,
        url: playback.url,
        mediaType: playbackMediaType,
        normalized: usesDerivative,
        expiresAt: playback.expiresAt.toISOString(),
      },
    };
  }

  async list(externalSubject: string, sessionId: string) {
    return {
      items: (await this.repository.listOwned(externalSubject, sessionId)).map(
        (media) => this.response(media),
      ),
    };
  }

  private response(media: MediaReference) {
    return {
      id: media.id,
      sessionId: media.sessionId,
      trackKind: media.trackKind,
      mediaType: media.mediaType,
      byteLength: media.byteLength,
      durationMs: media.durationMs,
      timelineStartMs: media.timelineStartMs,
      timelineAlignment: media.timelineAlignment,
      timelineAlignmentMethod: media.timelineAlignmentMethod,
      timelineUncertaintyMs: media.timelineUncertaintyMs,
      playbackStatus: media.playbackStatus,
      checksumSha256: media.checksumSha256,
      status: media.status,
      expiresAt: media.expiresAt.toISOString(),
      finalizedAt: media.finalizedAt?.toISOString() ?? null,
      createdAt: media.createdAt.toISOString(),
    };
  }
}

function requiresPlaybackDerivative(mediaType: string): boolean {
  return !['audio/mp4', 'audio/m4a', 'audio/wav'].includes(
    mediaType.toLowerCase(),
  );
}
