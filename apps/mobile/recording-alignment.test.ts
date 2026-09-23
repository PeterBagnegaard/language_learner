import { describe, expect, it } from 'vitest';
import {
  nativeSampleAlignment,
  stopDurationAlignment,
} from './recording-alignment';

describe('mobile recording timeline alignment', () => {
  it('uses the native first-sample clock on Android', () => {
    expect(nativeSampleAlignment(10_000, 10_125, 10)).toEqual({
      timelineStartMs: 125,
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'native_sample_clock',
      timelineUncertaintyMs: 10,
    });
  });

  it('anchors a recording from its duration and bounded stop time', () => {
    expect(
      stopDurationAlignment(10_000, 10_100, 20_000, 20_080, 9_850),
    ).toEqual({
      timelineStartMs: 190,
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'recorder_stop_duration_bounds',
      timelineUncertaintyMs: 40,
    });
  });

  it('falls back to the recorder request when duration is unavailable', () => {
    expect(stopDurationAlignment(10_000, 10_120, 20_000, 20_030, 0)).toEqual({
      timelineStartMs: 120,
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'recorder_request',
      timelineUncertaintyMs: null,
    });
  });

  it('keeps alignment unknown when an older native module has no sample clock', () => {
    expect(
      nativeSampleAlignment(10_000, undefined as unknown as number, null),
    ).toEqual({
      timelineStartMs: null,
      timelineAlignment: 'unknown',
      timelineAlignmentMethod: null,
      timelineUncertaintyMs: null,
    });
  });
});
