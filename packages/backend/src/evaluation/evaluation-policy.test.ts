import { describe, expect, it } from 'vitest';
import {
  evaluationPolicy,
  evaluationRunOptionsSchema,
} from './evaluation-policy.js';

describe('evaluation policy', () => {
  it('defaults historical and ordinary runs to the balanced policy', () => {
    expect(evaluationRunOptionsSchema.parse({})).toEqual({
      policyKey: 'balanced_v1',
      promptOverlay: null,
      transcriptOverride: null,
      hybridReplayArtifact: null,
    });
  });

  it('makes communication-first tolerance explicit without disabling grammar', () => {
    const policy = evaluationPolicy('communication_first_v1');
    expect(policy.proposalInstructions).toContain('word choice');
    expect(policy.proposalInstructions).toContain(
      'Case, grammatical gender, article',
    );
    expect(policy.proposalInstructions).toContain('word order');
    expect(policy.proposalInstructions).toContain(
      'contextual communicative-function mismatches',
    );
    expect(policy.proposalInstructions).toContain(
      'Successful tutor inference or task completion does not make',
    );
  });
});
