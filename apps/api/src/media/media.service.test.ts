import type { AppConfig } from '../config.js';
import { describe, expect, it, vi } from 'vitest';
import type { MediaReference, MediaRepository } from './media.repository.js';
import { MediaService } from './media.service.js';
import type { S3ObjectStorageProvider } from './object-storage.js';

const media: MediaReference = {
  id: '10000000-0000-4000-8000-000000000001',
  sessionId: '20000000-0000-4000-8000-000000000001',
  ownerUserId: '30000000-0000-4000-8000-000000000001',
  trackKind: 'learner_audio',
  storageProvider: 's3',
  storageBucket: 'private',
  objectKey: 'sessions/private/object',
  mediaType: 'audio/webm',
  byteLength: 100,
  durationMs: 2_000,
  timelineStartMs: null,
  timelineAlignment: 'unknown',
  timelineAlignmentMethod: null,
  timelineUncertaintyMs: null,
  playbackStatus: 'pending',
  playbackObjectKey: null,
  playbackMediaType: null,
  playbackByteLength: null,
  playbackFailureCode: null,
  checksumSha256: null,
  status: 'available',
  expiresAt: new Date(Date.now() + 60_000),
  finalizedAt: new Date(),
  createdAt: new Date(),
};

describe('media playback', () => {
  it('authorizes through the repository and returns no storage location', async () => {
    const repository = {
      getOwned: vi.fn(async () => media),
    } as unknown as MediaRepository;
    const storage = {
      createPlaybackUrl: vi.fn(async () => ({
        url: 'http://localhost:9000/signed',
        expiresAt: new Date(Date.now() + 60_000),
      })),
    } as unknown as S3ObjectStorageProvider;
    const service = new MediaService(repository, storage, {
      AUDIO_RETENTION_DAYS: 30,
    } as AppConfig);

    const result = await service.playback(
      'clerk-subject',
      media.sessionId,
      media.id,
    );

    expect(repository.getOwned).toHaveBeenCalledWith(
      'clerk-subject',
      media.sessionId,
      media.id,
    );
    expect(result.playback.url).toContain('signed');
    expect(result.playback.normalized).toBe(false);
    expect(result.media).not.toHaveProperty('objectKey');
    expect(result.media).not.toHaveProperty('storageBucket');
  });

  it('prefers a normalized playback derivative while keeping storage details private', async () => {
    const normalized = {
      ...media,
      playbackStatus: 'available' as const,
      playbackObjectKey: 'sessions/private/object.playback.m4a',
      playbackMediaType: 'audio/mp4',
      playbackByteLength: 80,
    };
    const repository = {
      getOwned: vi.fn(async () => normalized),
    } as unknown as MediaRepository;
    const storage = {
      createPlaybackUrl: vi.fn(async () => ({
        url: 'http://localhost:9000/normalized-signed',
        expiresAt: new Date(Date.now() + 60_000),
      })),
    } as unknown as S3ObjectStorageProvider;
    const service = new MediaService(repository, storage, {
      AUDIO_RETENTION_DAYS: 30,
    } as AppConfig);

    const result = await service.playback(
      'clerk-subject',
      media.sessionId,
      media.id,
    );

    expect(storage.createPlaybackUrl).toHaveBeenCalledWith({
      objectKey: normalized.playbackObjectKey,
    });
    expect(result.playback).toMatchObject({
      mediaType: 'audio/mp4',
      normalized: true,
    });
    expect(result.media).not.toHaveProperty('playbackObjectKey');
    const original = await service.playback(
      'clerk-subject',
      media.sessionId,
      media.id,
      'original',
    );
    expect(storage.createPlaybackUrl).toHaveBeenLastCalledWith({
      objectKey: media.objectKey,
    });
    expect(original.playback).toMatchObject({
      mediaType: 'audio/webm',
      normalized: false,
    });
    expect(repository.getOwned).toHaveBeenLastCalledWith(
      'clerk-subject',
      media.sessionId,
      media.id,
    );
  });

  it('does not sign expired retained media', async () => {
    const repository = {
      getOwned: vi.fn(async () => ({
        ...media,
        expiresAt: new Date(Date.now() - 1),
      })),
    } as unknown as MediaRepository;
    const storage = {
      createPlaybackUrl: vi.fn(),
    } as unknown as S3ObjectStorageProvider;
    const service = new MediaService(repository, storage, {
      AUDIO_RETENTION_DAYS: 30,
    } as AppConfig);

    await expect(
      service.playback('clerk-subject', media.sessionId, media.id),
    ).rejects.toThrow('Media retention has expired');
    expect(storage.createPlaybackUrl).not.toHaveBeenCalled();
  });
});
