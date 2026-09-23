import { describe, expect, it } from 'vitest';
import { webRecordingAlignment } from './recording-alignment.js';

describe('web recording timeline alignment', () => {
  it('uses the midpoint between requesting and confirming recorder start', () => {
    expect(webRecordingAlignment(1_000, 1_100, 1_180)).toEqual({
      timelineStartMs: 140,
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'recorder_start_bounds',
      timelineUncertaintyMs: 40,
    });
  });

  it('falls back to the request timestamp when start confirmation is absent', () => {
    expect(webRecordingAlignment(1_000, 1_125, null)).toEqual({
      timelineStartMs: 125,
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'recorder_request',
      timelineUncertaintyMs: null,
    });
  });

  it('keeps alignment unknown without a session clock origin', () => {
    expect(webRecordingAlignment(0, 1_125, 1_150)).toEqual({
      timelineStartMs: null,
      timelineAlignment: 'unknown',
      timelineAlignmentMethod: null,
      timelineUncertaintyMs: null,
    });
  });
});
