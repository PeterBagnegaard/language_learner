import { describe, expect, it } from 'vitest';
import {
  assessAudioInputHealth,
  type AudioInputHealthSnapshot,
} from './audio-input-health';

const healthy: AudioInputHealthSnapshot = {
  captureStarted: true,
  sampleCount: 16_000,
  durationMs: 2_000,
  sampleRate: 8_000,
  channelCount: 1,
  rmsLevel: 0.08,
  peakLevel: 0.6,
  positiveZeroCrossingsPerSecond: 380,
  toneConsistency: 0.42,
  completedWindows: 8,
};

describe('audio input health', () => {
  it('distinguishes capture and sample failures', () => {
    expect(
      assessAudioInputHealth({ ...healthy, captureStarted: false }).status,
    ).toBe('no_capture');
    expect(assessAudioInputHealth({ ...healthy, sampleCount: 0 }).status).toBe(
      'no_samples',
    );
  });

  it('reports silence without mistaking it for a disconnected microphone', () => {
    expect(assessAudioInputHealth({ ...healthy, rmsLevel: 0.001 }).status).toBe(
      'silent',
    );
  });

  it('detects the sustained full-level emulator tone', () => {
    const result = assessAudioInputHealth({
      ...healthy,
      rmsLevel: 0.707,
      peakLevel: 1,
      positiveZeroCrossingsPerSecond: 220,
      toneConsistency: 1,
    });

    expect(result.status).toBe('monotone');
    expect(result.message).toContain('220 Hz');
  });

  it('does not classify ordinary varying speech as a monotone', () => {
    expect(assessAudioInputHealth(healthy).status).toBe('healthy');
  });
});
