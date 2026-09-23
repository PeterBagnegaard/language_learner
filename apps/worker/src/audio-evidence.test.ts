import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import {
  FfmpegAudioSegmentExtractor,
  PcmWavAudioSegmentExtractor,
  sessionSpanToTrackSpan,
  slicePcmWav,
} from './audio-evidence.js';

const ffmpegPath = createRequire(import.meta.url)('ffmpeg-static') as string;

describe('PCM WAV targeting', () => {
  it('extracts a valid time-bounded WAV clip', () => {
    const source = pcmWav(16_000, 2_000);
    const clip = slicePcmWav(source, 500, 1_250);
    expect(clip).not.toBeNull();
    const view = new DataView(clip!.buffer);
    expect(String.fromCharCode(...clip!.subarray(0, 4))).toBe('RIFF');
    expect(view.getUint32(40, true)).toBe(16_000 * 2 * 0.75);
  });

  it('refuses unsupported data instead of pretending it was targeted', () => {
    expect(slicePcmWav(new Uint8Array([1, 2, 3]), 0, 1_000)).toBeNull();
  });

  it('keeps codec selection behind the extractor boundary', () => {
    const extractor = new PcmWavAudioSegmentExtractor();
    expect(extractor.supports('audio/wav', pcmWav(16_000, 100))).toBe(true);
    expect(extractor.supports('audio/webm', new Uint8Array([1, 2, 3, 4]))).toBe(
      false,
    );
  });

  it('translates session timestamps into track-relative offsets', () => {
    expect(
      sessionSpanToTrackSpan(
        {
          id: '20000000-0000-4000-8000-000000000001',
          trackKind: 'learner_audio',
          mediaType: 'audio/webm',
          durationMs: 93_240,
          timelineStartMs: -2_202,
        },
        75_006,
        78_990,
      ),
    ).toEqual({
      sessionStartMs: 75_006,
      sessionEndMs: 78_990,
      trackStartMs: 77_208,
      trackEndMs: 81_192,
    });
  });

  it('clips requested evidence to the available track boundaries', () => {
    expect(
      sessionSpanToTrackSpan(
        {
          id: '20000000-0000-4000-8000-000000000001',
          trackKind: 'learner_audio',
          mediaType: 'audio/wav',
          durationMs: 2_000,
          timelineStartMs: 500,
        },
        0,
        3_000,
      ),
    ).toEqual({
      sessionStartMs: 500,
      sessionEndMs: 2_500,
      trackStartMs: 0,
      trackEndMs: 2_000,
    });
  });

  it('uses FFmpeg to produce a WAV excerpt from a supported audio source', async () => {
    const extractor = new FfmpegAudioSegmentExtractor(ffmpegPath);
    const clip = await extractor.extract(pcmWav(16_000, 2_000), 500, 1_250);
    expect(clip).not.toBeNull();
    expect(String.fromCharCode(...clip!.subarray(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...clip!.subarray(8, 12))).toBe('WAVE');
  });
});

function pcmWav(sampleRate: number, durationMs: number): Uint8Array {
  const dataLength = (sampleRate * durationMs * 2) / 1_000;
  const output = new Uint8Array(44 + dataLength);
  const view = new DataView(output.buffer);
  write(output, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  write(output, 8, 'WAVE');
  write(output, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(output, 36, 'data');
  view.setUint32(40, dataLength, true);
  return output;
}

function write(output: Uint8Array, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    output[offset + index] = value.charCodeAt(index);
  }
}
