export type MobileRecordingTimelineAlignment = {
  timelineStartMs: number | null;
  timelineAlignment: 'estimated' | 'unknown';
  timelineAlignmentMethod:
    | 'recorder_request'
    | 'recorder_stop_duration_bounds'
    | 'native_sample_clock'
    | null;
  timelineUncertaintyMs: number | null;
};

export function nativeSampleAlignment(
  sessionStartedAtEpochMs: number,
  captureStartedAtEpochMs: number,
  captureStartUncertaintyMs: number | null,
): MobileRecordingTimelineAlignment {
  if (
    !Number.isFinite(sessionStartedAtEpochMs) ||
    !Number.isFinite(captureStartedAtEpochMs) ||
    sessionStartedAtEpochMs <= 0 ||
    captureStartedAtEpochMs <= 0
  ) {
    return unknownAlignment();
  }
  return {
    timelineStartMs: captureStartedAtEpochMs - sessionStartedAtEpochMs,
    timelineAlignment: 'estimated',
    timelineAlignmentMethod: 'native_sample_clock',
    timelineUncertaintyMs:
      captureStartUncertaintyMs !== null &&
      Number.isFinite(captureStartUncertaintyMs)
        ? Math.max(0, captureStartUncertaintyMs)
        : null,
  };
}

export function stopDurationAlignment(
  sessionStartedAtEpochMs: number,
  recorderRequestedAtEpochMs: number,
  stopRequestedAtEpochMs: number,
  stopConfirmedAtEpochMs: number,
  recordedDurationMs: number,
): MobileRecordingTimelineAlignment {
  if (!Number.isFinite(sessionStartedAtEpochMs) || sessionStartedAtEpochMs <= 0)
    return unknownAlignment();
  if (
    recordedDurationMs > 0 &&
    stopRequestedAtEpochMs > 0 &&
    stopConfirmedAtEpochMs >= stopRequestedAtEpochMs
  ) {
    const stopIntervalMs = stopConfirmedAtEpochMs - stopRequestedAtEpochMs;
    return {
      timelineStartMs: Math.round(
        stopRequestedAtEpochMs +
          stopIntervalMs / 2 -
          recordedDurationMs -
          sessionStartedAtEpochMs,
      ),
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'recorder_stop_duration_bounds',
      timelineUncertaintyMs: Math.ceil(stopIntervalMs / 2),
    };
  }
  if (recorderRequestedAtEpochMs > 0) {
    return {
      timelineStartMs: recorderRequestedAtEpochMs - sessionStartedAtEpochMs,
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'recorder_request',
      timelineUncertaintyMs: null,
    };
  }
  return unknownAlignment();
}

function unknownAlignment(): MobileRecordingTimelineAlignment {
  return {
    timelineStartMs: null,
    timelineAlignment: 'unknown',
    timelineAlignmentMethod: null,
    timelineUncertaintyMs: null,
  };
}
