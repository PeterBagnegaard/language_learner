import { z } from 'zod';

export const evaluationPolicyKeys = [
  'balanced_v1',
  'communication_first_v1',
] as const;
export type EvaluationPolicyKey = (typeof evaluationPolicyKeys)[number];

export const evaluationRunOptionsSchema = z.strictObject({
  policyKey: z.enum(evaluationPolicyKeys).default('balanced_v1'),
  promptOverlay: z.string().trim().max(8_000).nullable().default(null),
  transcriptOverride: z
    .strictObject({
      provenance: z.string().trim().min(1).max(500),
      segments: z
        .array(
          z.strictObject({
            turnId: z.string().uuid(),
            text: z.string().trim().min(1).max(20_000),
          }),
        )
        .min(1)
        .max(1_000),
    })
    .nullable()
    .default(null),
  simpleReplayArtifact: z.record(z.string(), z.unknown()).nullable().optional(),
  hybridReplayArtifact: z
    .record(z.string(), z.unknown())
    .nullable()
    .default(null),
});
export type EvaluationRunOptions = z.infer<typeof evaluationRunOptionsSchema>;

export type EvaluationPolicy = {
  key: EvaluationPolicyKey;
  label: string;
  description: string;
  proposalInstructions: string;
  maximumRecommendations: number;
};

const policies: Record<EvaluationPolicyKey, EvaluationPolicy> = {
  balanced_v1: {
    key: 'balanced_v1',
    label: 'Balanced',
    description:
      'Balance communicative usefulness, recurrence, confidence, and linguistic accuracy.',
    proposalInstructions: `Apply a balanced correction policy. Find high-confidence issues across vocabulary, phrasing, syntax, comprehension, fluency, and grammar. Recommend only the most useful items for this learner and task; do not recommend every valid proposal.`,
    maximumRecommendations: 4,
  },
  communication_first_v1: {
    key: 'communication_first_v1',
    label: 'Communication first',
    description:
      'Prioritize understandable phrasing and vocabulary while tolerating non-blocking inflection mistakes.',
    proposalInstructions: `Prioritize whether the learner can express the intended meaning naturally enough to be understood. Favor unclear or misleading word choice, vocabulary gaps, unusable or markedly unnatural phrasing, sentence structure, contextual communicative-function mismatches, comprehension breakdowns, and fluency problems that impede communication. Successful tutor inference or task completion does not make a formulation linguistically or pragmatically acceptable. Case, grammatical gender, article, agreement, and other inflectional-ending mistakes may still be recorded as evidence-backed proposals, but normally set recommendedForReview to false unless they obscure meaning, repeatedly disrupt communication, or are central to the task. Do not equate "communication first" with ignoring word order or other grammar that materially affects meaning.`,
    maximumRecommendations: 4,
  },
};

export function evaluationPolicy(key: EvaluationPolicyKey): EvaluationPolicy {
  return policies[key];
}

export const evaluationStageKeys = [
  'transcription',
  'evidence_preparation',
  'audio_discovery',
  'text_discovery',
  'candidate_merge',
  'linguistic_adjudication',
  'proposal_generation',
  'audio_verification',
  'adjudication',
  'recommendation_selection',
] as const;
export type EvaluationStageKey = (typeof evaluationStageKeys)[number];

export const evaluationStageTraceSchema = z.strictObject({
  stage: z.enum(evaluationStageKeys),
  status: z.enum(['completed', 'failed', 'skipped']),
  configuration: z.record(z.string(), z.unknown()),
  output: z.record(z.string(), z.unknown()),
});
export type EvaluationStageTrace = z.infer<typeof evaluationStageTraceSchema>;

export interface EvaluationTraceSink {
  record(trace: EvaluationStageTrace): Promise<void>;
}
