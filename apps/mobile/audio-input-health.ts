export type AudioInputHealthSnapshot = {
  captureStarted: boolean;
  sampleCount: number;
  durationMs: number;
  sampleRate: number;
  channelCount: number;
  rmsLevel: number;
  peakLevel: number;
  positiveZeroCrossingsPerSecond: number;
  toneConsistency: number;
  completedWindows: number;
};

export type AudioInputHealth = {
  status: 'healthy' | 'no_capture' | 'no_samples' | 'silent' | 'monotone';
  message: string;
};

export function assessAudioInputHealth(
  snapshot: AudioInputHealthSnapshot,
): AudioInputHealth {
  if (!snapshot.captureStarted) {
    return {
      status: 'no_capture',
      message: 'Input audio warning: WebRTC microphone capture did not start',
    };
  }
  if (snapshot.sampleCount === 0) {
    return {
      status: 'no_samples',
      message:
        'Input audio warning: microphone connected but recorded no samples',
    };
  }
  if (snapshot.rmsLevel < 0.002) {
    return {
      status: 'silent',
      message: `Input audio warning: first ${seconds(snapshot.durationMs)} contained no audible signal`,
    };
  }

  const sustainedHighLevelTone =
    snapshot.durationMs >= 1_500 &&
    snapshot.completedWindows >= 4 &&
    snapshot.rmsLevel >= 0.3 &&
    snapshot.peakLevel >= 0.8 &&
    snapshot.positiveZeroCrossingsPerSecond >= 80 &&
    snapshot.positiveZeroCrossingsPerSecond <= 1_000 &&
    snapshot.toneConsistency >= 0.98;
  if (sustainedHighLevelTone) {
    return {
      status: 'monotone',
      message: `Input audio warning: persistent ${Math.round(snapshot.positiveZeroCrossingsPerSecond)} Hz tone detected; check emulator Host Microphone Access`,
    };
  }

  return {
    status: 'healthy',
    message: `Input audio healthy: capture active, ${seconds(snapshot.durationMs)} sampled`,
  };
}

function seconds(durationMs: number): string {
  return `${Math.max(0, durationMs) / 1_000}s`;
}
