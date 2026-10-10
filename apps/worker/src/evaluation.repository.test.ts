import { describe, expect, it } from 'vitest';
import {
  evaluationEligibility,
  structurallyEqual,
} from './evaluation.repository.js';

describe('evaluation execution snapshot comparison', () => {
  it('treats reordered JSON object keys as equivalent', () => {
    expect(
      structurallyEqual(
        { strategy: { key: 'hybrid', config: { a: 1, b: 2 } } },
        { strategy: { config: { b: 2, a: 1 }, key: 'hybrid' } },
      ),
    ).toBe(true);
  });

  it('rejects a genuine snapshot change while preserving array order', () => {
    expect(structurallyEqual({ windows: [1, 2] }, { windows: [2, 1] })).toBe(
      false,
    );
    expect(structurallyEqual({ model: 'a' }, { model: 'b' })).toBe(false);
  });
});

describe('evaluation publication and measurement eligibility', () => {
  it('publishes learner hybrid reviews without using them for progress measurement', () => {
    expect(
      evaluationEligibility({
        purpose: 'learner',
        strategyKey: 'hybrid_audio_text_v1',
      }),
    ).toEqual({ publicationEligible: true, measurementEligible: false });
  });

  it('allows simple learner review but never progress measurement', () => {
    expect(
      evaluationEligibility({
        purpose: 'learner',
        strategyKey: 'simple_audio_text_v1',
      }),
    ).toEqual({ publicationEligible: true, measurementEligible: false });
    expect(
      evaluationEligibility({
        purpose: 'diagnostic',
        strategyKey: 'simple_audio_text_v1',
      }),
    ).toEqual({ publicationEligible: false, measurementEligible: false });
  });

  it('keeps diagnostic runs isolated and permits trusted learner baselines', () => {
    expect(
      evaluationEligibility({
        purpose: 'diagnostic',
        strategyKey: 'transcript_first_v1',
      }),
    ).toEqual({ publicationEligible: false, measurementEligible: false });
    expect(
      evaluationEligibility({
        purpose: 'learner',
        strategyKey: 'transcript_first_v1',
      }),
    ).toEqual({ publicationEligible: true, measurementEligible: true });
    expect(
      evaluationEligibility({
        purpose: 'learner',
        strategyKey: 'realtime_audio_v1',
      }),
    ).toEqual({ publicationEligible: true, measurementEligible: false });
  });
});
