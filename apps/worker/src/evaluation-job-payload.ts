import { evaluationRunOptionsSchema } from '@language-learner/backend';
import { z } from 'zod';
import type { EvaluationJobPayload } from './evaluation.repository.js';

const schema = z.strictObject({
  sessionId: z.string().uuid(),
  evaluationVersion: z.number().int().positive(),
  strategyKey: z
    .enum([
      'transcript_first_v1',
      'realtime_audio_v1',
      'hybrid_audio_text_v1',
      'simple_audio_text_v1',
      'written_text_v1',
    ])
    .default('transcript_first_v1'),
  purpose: z.enum(['learner', 'diagnostic']).default('learner'),
  policyKey: evaluationRunOptionsSchema.shape.policyKey.optional(),
  promptOverlay: evaluationRunOptionsSchema.shape.promptOverlay.optional(),
  transcriptOverride:
    evaluationRunOptionsSchema.shape.transcriptOverride.optional(),
  simpleReplayArtifact: evaluationRunOptionsSchema.shape.simpleReplayArtifact,
  hybridReplayArtifact:
    evaluationRunOptionsSchema.shape.hybridReplayArtifact.optional(),
});

export function evaluationJobPayload(
  value: Record<string, unknown>,
): EvaluationJobPayload {
  const parsed = schema.parse(value);
  return {
    sessionId: parsed.sessionId,
    evaluationVersion: parsed.evaluationVersion,
    strategyKey: parsed.strategyKey,
    purpose: parsed.purpose,
    policyKey: parsed.policyKey,
    promptOverlay: parsed.promptOverlay ?? null,
    transcriptOverride: parsed.transcriptOverride ?? null,
    hybridReplayArtifact: parsed.hybridReplayArtifact ?? null,
    ...(parsed.simpleReplayArtifact
      ? { simpleReplayArtifact: parsed.simpleReplayArtifact }
      : {}),
  };
}
