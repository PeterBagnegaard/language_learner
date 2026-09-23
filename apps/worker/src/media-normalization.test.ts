import { describe, expect, it } from 'vitest';
import { requiresPlaybackDerivative } from './media-normalization.js';

describe('playback media normalization', () => {
  it('normalizes retained formats that are not portable across supported browsers', () => {
    expect(requiresPlaybackDerivative('audio/webm')).toBe(true);
    expect(requiresPlaybackDerivative('audio/ogg')).toBe(true);
  });

  it('does not duplicate already portable playback formats', () => {
    expect(requiresPlaybackDerivative('audio/mp4')).toBe(false);
    expect(requiresPlaybackDerivative('audio/m4a')).toBe(false);
    expect(requiresPlaybackDerivative('audio/wav')).toBe(false);
  });
});
