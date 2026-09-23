export type RecordingTimelineAlignment = {
  timelineStartMs: number | null;
  timelineAlignment: 'estimated' | 'unknown';
  timelineAlignmentMethod: 'recorder_request' | 'recorder_start_bounds' | null;
  timelineUncertaintyMs: number | null;
};

export function webRecordingAlignment(
  sessionStartedAt: number,
  recorderRequestedAt: number,
  recorderConfirmedAt: number | null,
): RecordingTimelineAlignment {
  if (
    !Number.isFinite(sessionStartedAt) ||
    !Number.isFinite(recorderRequestedAt) ||
    sessionStartedAt <= 0 ||
    recorderRequestedAt <= 0
  ) {
    return unknownAlignment();
  }
  if (
    recorderConfirmedAt !== null &&
    recorderConfirmedAt >= recorderRequestedAt
  ) {
    const intervalMs = recorderConfirmedAt - recorderRequestedAt;
    return {
      timelineStartMs: Math.round(
        recorderRequestedAt + intervalMs / 2 - sessionStartedAt,
      ),
      timelineAlignment: 'estimated',
      timelineAlignmentMethod: 'recorder_start_bounds',
      timelineUncertaintyMs: Math.ceil(intervalMs / 2),
    };
  }
  return {
    timelineStartMs: Math.round(recorderRequestedAt - sessionStartedAt),
    timelineAlignment: 'estimated',
    timelineAlignmentMethod: 'recorder_request',
    timelineUncertaintyMs: null,
  };
}

function unknownAlignment(): RecordingTimelineAlignment {
  return {
    timelineStartMs: null,
    timelineAlignment: 'unknown',
    timelineAlignmentMethod: null,
    timelineUncertaintyMs: null,
  };
}
