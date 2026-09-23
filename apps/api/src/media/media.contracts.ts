import { z } from 'zod';

export const createMediaUploadInputSchema = z.strictObject({
  trackKind: z.enum(['learner_audio', 'tutor_audio']),
  mediaType: z
    .enum(['audio/webm', 'audio/mp4', 'audio/m4a', 'audio/ogg'])
    .or(z.string().regex(/^audio\/[a-z0-9.+-]+$/)),
});

export const finalizeMediaUploadInputSchema = z
  .strictObject({
    byteLength: z
      .number()
      .int()
      .nonnegative()
      .max(100 * 1024 * 1024),
    durationMs: z
      .number()
      .int()
      .nonnegative()
      .max(2 * 60 * 60 * 1_000),
    checksumSha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable()
      .default(null),
    timelineStartMs: z.number().int().min(-600_000).max(7_200_000).nullable(),
    timelineAlignment: z.enum(['exact', 'estimated', 'unknown']),
    timelineAlignmentMethod: z
      .enum([
        'legacy_client_clock',
        'recorder_request',
        'recorder_start_bounds',
        'recorder_stop_duration_bounds',
        'native_sample_clock',
      ])
      .nullable(),
    timelineUncertaintyMs: z.number().int().min(0).max(60_000).nullable(),
  })
  .refine(
    ({
      timelineAlignment,
      timelineAlignmentMethod,
      timelineStartMs,
      timelineUncertaintyMs,
    }) =>
      (timelineAlignment === 'unknown' &&
        timelineStartMs === null &&
        timelineAlignmentMethod === null &&
        timelineUncertaintyMs === null) ||
      (timelineAlignment !== 'unknown' &&
        timelineStartMs !== null &&
        timelineAlignmentMethod !== null),
    {
      message:
        'Unknown alignment requires a null start; aligned media requires a start',
      path: ['timelineStartMs'],
    },
  );

export const mediaReferenceResponseSchema = z.strictObject({
  id: z.string().uuid(),
  sessionId: z.string().uuid(),
  trackKind: z.enum(['learner_audio', 'tutor_audio']),
  mediaType: z.string(),
  byteLength: z.number().int().nonnegative().nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  timelineStartMs: z.number().int().nullable(),
  timelineAlignment: z.enum(['exact', 'estimated', 'unknown']),
  timelineAlignmentMethod: z
    .enum([
      'legacy_client_clock',
      'recorder_request',
      'recorder_start_bounds',
      'recorder_stop_duration_bounds',
      'native_sample_clock',
    ])
    .nullable(),
  timelineUncertaintyMs: z.number().int().nonnegative().nullable(),
  playbackStatus: z.enum(['not_required', 'pending', 'available', 'failed']),
  checksumSha256: z.string().nullable(),
  status: z.enum(['pending', 'available', 'failed', 'deleted']),
  expiresAt: z.string().datetime(),
  finalizedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const mediaPlaybackResponseSchema = z.strictObject({
  media: mediaReferenceResponseSchema,
  playback: z.strictObject({
    method: z.literal('GET'),
    url: z.string().url(),
    mediaType: z.string(),
    normalized: z.boolean(),
    expiresAt: z.string().datetime(),
  }),
});

export const mediaUploadResponseSchema = z.strictObject({
  media: mediaReferenceResponseSchema,
  upload: z.strictObject({
    method: z.literal('PUT'),
    url: z.string().url(),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.string().datetime(),
  }),
});
