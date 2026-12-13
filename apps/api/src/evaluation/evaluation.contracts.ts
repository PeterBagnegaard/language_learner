import {
  evaluationRunStatuses,
  simpleFindingSchema,
  writtenFindingSchema,
  observationTypes,
  proposalDispositions,
  uncertaintyReasons,
  evaluationPolicyKeys,
  evaluationRunOptionsSchema,
  evaluationStageKeys,
  linguisticClassificationV1Schema,
} from '@language-learner/backend';
import { z } from 'zod';

export const evaluationTranscriptSegmentResponseSchema = z.strictObject({
  id: z.string().uuid(),
  providerSegmentId: z.string(),
  turnId: z.string().uuid().nullable(),
  speaker: z.enum(['learner', 'tutor']),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  text: z.string(),
  confidence: z.number().min(0).max(1).nullable(),
  source: z.enum([
    'audio_transcription',
    'live_fallback',
    'golden',
    'written_text',
  ]),
});

export const evaluationProposalResponseSchema = z.strictObject({
  id: z.string().uuid(),
  findingKind: z.enum(['error', 'gap', 'successful_use']),
  assessment: z.enum(['confirmed_issue', 'acceptable_variant', 'uncertain']),
  utterance: z.string(),
  intendedMeaning: z.string().nullable(),
  annotations: z.array(
    z.strictObject({
      id: z.string().uuid(),
      type: z.enum(observationTypes),
      classification: linguisticClassificationV1Schema,
      explanation: z.string(),
      confidence: z.number().min(0).max(1),
      disposition: z.enum(['accepted', 'rejected', 'uncertain']),
      dispositionReason: z.string(),
    }),
  ),
  type: z.enum(observationTypes),
  classification: linguisticClassificationV1Schema,
  observedForm: z.string().nullable(),
  expectedForm: z.string().nullable(),
  explanation: z.string(),
  confidence: z.number().min(0).max(1),
  importance: z.enum(['low', 'medium', 'high']),
  disposition: z.enum(proposalDispositions),
  dispositionReason: z.string(),
  requiresAudioVerification: z.boolean(),
  uncertaintyReasons: z.array(z.enum(uncertaintyReasons)),
  evidence: z.array(z.record(z.string(), z.unknown())),
  audioVerification: z.record(z.string(), z.unknown()).nullable(),
});

export const learningObservationResponseSchema = z.strictObject({
  id: z.string().uuid(),
  sourceProposalId: z.string().uuid(),
  type: z.enum(observationTypes),
  classification: linguisticClassificationV1Schema,
  annotations: evaluationProposalResponseSchema.shape.annotations,
  observedForm: z.string().nullable(),
  expectedForm: z.string().nullable(),
  explanation: z.string(),
  confidence: z.number().min(0).max(1),
  importance: z.enum(['low', 'medium', 'high']),
  evidence: z.array(z.record(z.string(), z.unknown())),
  recommendedForReview: z.boolean(),
  priorityRank: z.number().int().min(1).max(4).nullable(),
});

export const evaluationRunResponseSchema = z.strictObject({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  status: z.enum(evaluationRunStatuses),
  strategyKey: z.string(),
  purpose: z.enum(['learner', 'diagnostic']),
  publicationEligible: z.boolean(),
  measurementEligible: z.boolean(),
  policyKey: z.enum(evaluationPolicyKeys),
  policySnapshot: z.record(z.string(), z.unknown()),
  promptOverlay: z.string().nullable(),
  providerMetadata: z.record(z.string(), z.unknown()),
  failureCode: z.string().nullable(),
  failureMessage: z.string().nullable(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
  humanReviewStatus: z.enum(['unreviewed', 'in_review', 'reviewed']),
  representative: z.boolean(),
  humanReviewNote: z.string().nullable(),
  humanReviewedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  transcript: z.array(evaluationTranscriptSegmentResponseSchema),
  proposals: z.array(evaluationProposalResponseSchema),
  observations: z.array(learningObservationResponseSchema),
  simpleFindings: z.array(simpleFindingSchema).default([]),
  writtenFindings: z.array(writtenFindingSchema).default([]),
  stageTraces: z.array(
    z.strictObject({
      stage: z.enum(evaluationStageKeys),
      status: z.enum(['completed', 'failed', 'skipped']),
      configuration: z.record(z.string(), z.unknown()),
      output: z.record(z.string(), z.unknown()),
      updatedAt: z.string().datetime(),
    }),
  ),
  feedback: z.array(
    z.strictObject({
      id: z.string().uuid(),
      proposalId: z.string().uuid().nullable(),
      annotationId: z.string().uuid().nullable(),
      verdict: z.enum([
        'useful',
        'correct_but_unimportant',
        'incorrect',
        'missed_error',
      ]),
      note: z.string().nullable(),
      updatedAt: z.string().datetime(),
    }),
  ),
});

export const sessionEvaluationResponseSchema = z.strictObject({
  sessionId: z.string().uuid(),
  sessionStatus: z.enum([
    'created',
    'active',
    'ending',
    'awaiting_evaluation',
    'evaluating',
    'review_ready',
    'completed',
    'failed',
  ]),
  evaluation: evaluationRunResponseSchema.nullable(),
});

export const evaluationRerunResponseSchema = z.strictObject({
  sessionId: z.string().uuid(),
  evaluationVersion: z.number().int().positive(),
  status: z.literal('awaiting_evaluation'),
});

export const evaluationRerunInputSchema = z.strictObject({
  strategyKey: z
    .enum([
      'transcript_first_v1',
      'realtime_audio_v1',
      'hybrid_audio_text_v1',
      'simple_audio_text_v1',
      'written_text_v1',
    ])
    .default('transcript_first_v1'),
  policyKey: z.enum(evaluationPolicyKeys).default('balanced_v1'),
  promptOverlay: z.string().trim().max(8_000).nullable().default(null),
  transcriptOverride:
    evaluationRunOptionsSchema.shape.transcriptOverride.default(null),
  replaySourceVersion: z.number().int().positive().nullable().default(null),
});

export const evaluationTutorInputSchema = z
  .strictObject({
    segmentId: z.string().uuid(),
    messages: z
      .array(
        z.strictObject({
          role: z.enum(['user', 'assistant']),
          content: z.string().trim().min(1).max(8_000),
        }),
      )
      .min(1)
      .max(12),
  })
  .superRefine((value, context) => {
    if (value.messages.at(-1)?.role !== 'user') {
      context.addIssue({
        code: 'custom',
        path: ['messages'],
        message: 'The final tutor message must come from the learner',
      });
    }
    if (
      value.messages.reduce(
        (total, message) => total + message.content.length,
        0,
      ) > 30_000
    ) {
      context.addIssue({
        code: 'custom',
        path: ['messages'],
        message: 'Tutor conversation exceeds the maximum context size',
      });
    }
  });

export const evaluationTutorResponseSchema = z.strictObject({
  answer: z.string().min(1).max(8_000),
});

export const evaluationVersionListResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.string().uuid(),
      version: z.number().int().positive(),
      status: z.enum(evaluationRunStatuses),
      policyKey: z.enum(evaluationPolicyKeys),
      strategyKey: z.string(),
      purpose: z.enum(['learner', 'diagnostic']),
      publicationEligible: z.boolean(),
      measurementEligible: z.boolean(),
      humanReviewStatus: z.enum(['unreviewed', 'in_review', 'reviewed']),
      representative: z.boolean(),
      createdAt: z.string().datetime(),
      completedAt: z.string().datetime().nullable(),
    }),
  ),
});

export const evaluationPoliciesResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      key: z.enum(evaluationPolicyKeys),
      label: z.string(),
      description: z.string(),
    }),
  ),
});

export const evaluationFeedbackInputSchema = z
  .strictObject({
    proposalId: z.string().uuid().nullable(),
    annotationId: z.string().uuid().nullable().default(null),
    verdict: z.enum([
      'useful',
      'correct_but_unimportant',
      'incorrect',
      'missed_error',
    ]),
    note: z.string().trim().max(4_000).nullable().default(null),
  })
  .superRefine((value, context) => {
    if (
      value.verdict === 'missed_error' &&
      (value.proposalId !== null || value.annotationId !== null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['proposalId'],
        message: 'Missed-error feedback cannot target an existing proposal',
      });
    }
    if (value.verdict !== 'missed_error' && value.proposalId === null) {
      context.addIssue({
        code: 'custom',
        path: ['proposalId'],
        message: 'Proposal feedback must identify a proposal',
      });
    }
    if (value.annotationId !== null && value.proposalId === null) {
      context.addIssue({
        code: 'custom',
        path: ['annotationId'],
        message: 'Annotation feedback must identify its parent finding',
      });
    }
  });

export const evaluationFeedbackResponseSchema = z.strictObject({
  id: z.string().uuid(),
  evaluationId: z.string().uuid(),
  proposalId: z.string().uuid().nullable(),
  annotationId: z.string().uuid().nullable(),
  verdict: z.enum([
    'useful',
    'correct_but_unimportant',
    'incorrect',
    'missed_error',
  ]),
  note: z.string().nullable(),
  updatedAt: z.string().datetime(),
});

export const evaluationHumanReviewInputSchema = z
  .strictObject({
    status: z.enum(['unreviewed', 'in_review', 'reviewed']),
    representative: z.boolean().default(false),
    note: z.string().trim().max(4_000).nullable().default(null),
  })
  .superRefine((value, context) => {
    if (value.representative && value.status !== 'reviewed') {
      context.addIssue({
        code: 'custom',
        path: ['representative'],
        message: 'A representative evaluation must be marked reviewed',
      });
    }
  });

export const evaluationHumanReviewResponseSchema = z.strictObject({
  evaluationId: z.string().uuid(),
  status: z.enum(['unreviewed', 'in_review', 'reviewed']),
  representative: z.boolean(),
  note: z.string().nullable(),
  reviewedAt: z.string().datetime().nullable(),
});
