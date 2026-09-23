import { describe, expect, it } from 'vitest';
import { finalizeMediaUploadInputSchema } from './media.contracts.js';

describe('media timeline contract', () => {
  const base = {
    byteLength: 100,
    durationMs: 2_000,
    checksumSha256: null,
  };

  it('accepts aligned media with a signed timeline offset', () => {
    expect(
      finalizeMediaUploadInputSchema.parse({
        ...base,
        timelineStartMs: -350,
        timelineAlignment: 'estimated',
        timelineAlignmentMethod: 'recorder_start_bounds',
        timelineUncertaintyMs: 24,
      }),
    ).toMatchObject({ timelineStartMs: -350 });
  });

  it('requires unknown historical alignment to have no offset', () => {
    expect(() =>
      finalizeMediaUploadInputSchema.parse({
        ...base,
        timelineStartMs: 0,
        timelineAlignment: 'unknown',
        timelineAlignmentMethod: null,
        timelineUncertaintyMs: null,
      }),
    ).toThrow();
    expect(
      finalizeMediaUploadInputSchema.parse({
        ...base,
        timelineStartMs: null,
        timelineAlignment: 'unknown',
        timelineAlignmentMethod: null,
        timelineUncertaintyMs: null,
      }),
    ).toMatchObject({ timelineStartMs: null });
  });

  it('requires an evidence method for an estimated offset', () => {
    expect(() =>
      finalizeMediaUploadInputSchema.parse({
        ...base,
        timelineStartMs: 100,
        timelineAlignment: 'estimated',
        timelineAlignmentMethod: null,
        timelineUncertaintyMs: 25,
      }),
    ).toThrow();
  });
});
