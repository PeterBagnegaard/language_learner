import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from './config.js';

describe('worker configuration', () => {
  it('uses GPT-Transcribe for evaluation transcription by default', () => {
    expect(
      loadWorkerConfig({ OPENAI_API_KEY: 'test-key' })
        .OPENAI_EVALUATION_TRANSCRIPTION_MODEL,
    ).toBe('gpt-transcribe');
  });

  it('uses simple evaluation by default while preserving selectable baselines', () => {
    expect(
      loadWorkerConfig({ OPENAI_API_KEY: 'test-key' }).EVALUATION_STRATEGY,
    ).toBe('simple_audio_text_v1');
    expect(
      loadWorkerConfig({
        OPENAI_API_KEY: 'test-key',
        EVALUATION_STRATEGY: 'realtime_audio_v1',
      }).OPENAI_REALTIME_EVALUATION_MODEL,
    ).toBe('gpt-realtime-2.1-mini');
    const hybrid = loadWorkerConfig({
      OPENAI_API_KEY: 'test-key',
      EVALUATION_STRATEGY: 'hybrid_audio_text_v1',
    });
    expect(hybrid.EVALUATION_STRATEGY).toBe('hybrid_audio_text_v1');
    expect(hybrid.OPENAI_HYBRID_ADJUDICATION_MODEL).toBe('gpt-5.4-2026-03-05');
    expect(hybrid.HYBRID_ADJUDICATION_CONCURRENCY).toBe(3);
  });
});
