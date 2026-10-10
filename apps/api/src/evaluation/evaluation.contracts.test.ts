import { describe, expect, it } from 'vitest';
import {
  evaluationFeedbackInputSchema,
  evaluationHumanReviewInputSchema,
  evaluationRerunInputSchema,
  evaluationTutorInputSchema,
  evaluationRunResponseSchema,
} from './evaluation.contracts.js';

describe('evaluation workbench contracts', () => {
  it('keeps uncertain simple findings in the public response without classification or correction fields', () => {
    const finding = {
      id: '70000000-0000-4000-8000-000000000001',
      windowId: 'window',
      turnIds: ['71000000-0000-4000-8000-000000000001'],
      startMs: 10,
      endMs: 20,
      audioReferenceId: '72000000-0000-4000-8000-000000000001',
      status: 'uncertain',
      evidence: 'Ein große',
      description: 'Possible agreement error',
      reason: 'Audio and transcript disagree',
      candidateIds: ['audio-1'],
      candidates: [
        {
          id: 'audio-1',
          source: 'audio',
          evidence: 'Ein große',
          description: 'Possible agreement error',
          uncertainty: 'Ending unclear',
        },
      ],
    };
    expect(
      evaluationRunResponseSchema.shape.simpleFindings.parse([finding]),
    ).toEqual([finding]);
    expect(
      evaluationRerunInputSchema.parse({
        strategyKey: 'simple_audio_text_v1',
        replaySourceVersion: 20,
      }).strategyKey,
    ).toBe('simple_audio_text_v1');
  });

  it('accepts a bounded communication-first experiment overlay', () => {
    expect(
      evaluationRerunInputSchema.parse({
        policyKey: 'communication_first_v1',
        promptOverlay: 'Prioritize vocabulary used to complete the task.',
      }),
    ).toEqual({
      strategyKey: 'transcript_first_v1',
      policyKey: 'communication_first_v1',
      promptOverlay: 'Prioritize vocabulary used to complete the task.',
      transcriptOverride: null,
      replaySourceVersion: null,
    });
  });

  it('keeps missed-error feedback separate from existing proposals', () => {
    expect(() =>
      evaluationFeedbackInputSchema.parse({
        proposalId: '70000000-0000-4000-8000-000000000001',
        verdict: 'missed_error',
      }),
    ).toThrow();
    expect(
      evaluationFeedbackInputSchema.parse({
        proposalId: null,
        verdict: 'missed_error',
        note: 'The evaluator missed an important vocabulary gap.',
      }),
    ).toMatchObject({ verdict: 'missed_error', proposalId: null });
  });

  it('accepts a bounded persisted-evidence replay source', () => {
    expect(
      evaluationRerunInputSchema.parse({
        strategyKey: 'hybrid_audio_text_v1',
        replaySourceVersion: 12,
      }),
    ).toMatchObject({
      strategyKey: 'hybrid_audio_text_v1',
      replaySourceVersion: 12,
    });
  });

  it('allows one annotation on a finding to be reviewed independently', () => {
    expect(
      evaluationFeedbackInputSchema.parse({
        proposalId: '70000000-0000-4000-8000-000000000001',
        annotationId: '71000000-0000-4000-8000-000000000001',
        verdict: 'incorrect',
      }),
    ).toMatchObject({
      proposalId: '70000000-0000-4000-8000-000000000001',
      annotationId: '71000000-0000-4000-8000-000000000001',
    });
  });

  it('requires representative versions to have completed human review', () => {
    expect(() =>
      evaluationHumanReviewInputSchema.parse({
        status: 'in_review',
        representative: true,
      }),
    ).toThrow();
    expect(
      evaluationHumanReviewInputSchema.parse({
        status: 'reviewed',
        representative: true,
      }),
    ).toMatchObject({ status: 'reviewed', representative: true });
  });

  it('bounds learner tutor conversations and requires a final question', () => {
    expect(
      evaluationTutorInputSchema.parse({
        segmentId: '70000000-0000-4000-8000-000000000001',
        messages: [{ role: 'user', content: 'Why is the verb first?' }],
      }),
    ).toMatchObject({ messages: [{ role: 'user' }] });
    expect(() =>
      evaluationTutorInputSchema.parse({
        segmentId: '70000000-0000-4000-8000-000000000001',
        messages: [{ role: 'assistant', content: 'Because it is a question.' }],
      }),
    ).toThrow(/final tutor message/i);
  });

  it('accepts a prior tutor answer at the response contract limit', () => {
    expect(
      evaluationTutorInputSchema.parse({
        segmentId: '70000000-0000-4000-8000-000000000001',
        messages: [
          { role: 'user', content: 'Why is the verb first?' },
          { role: 'assistant', content: 'A'.repeat(8_000) },
          { role: 'user', content: 'So should I use welches?' },
        ],
      }).messages,
    ).toHaveLength(3);
  });
});
