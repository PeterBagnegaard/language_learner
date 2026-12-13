import { z } from 'zod';
import {
  writtenFindingSchema,
  validateWrittenFindings,
} from './written-evaluation.js';
import { contributionEvidenceWindows } from './evidence-window.js';
import {
  simpleFindingSchema,
  validateSimpleAdjudication,
  type SimpleFinding,
} from './simple-evaluation.js';
import type { LearnerProfile } from '../learner/learner.js';
import type { SessionEvent } from '../session/session-event.js';
import type { TaskSnapshot } from '../task/task.js';
import {
  evaluationPolicy,
  type EvaluationPolicyKey,
} from './evaluation-policy.js';
import { linguisticClassificationV1Schema } from './classification.js';

export const observationTypes = [
  'grammar',
  'vocabulary_gap',
  'word_choice',
  'syntax',
  'pragmatics',
  'discourse',
  'comprehension',
  'fluency',
  'pronunciation',
  'successful_reuse',
] as const;
export type ObservationType = (typeof observationTypes)[number];

export const evaluationRunStatuses = [
  'queued',
  'transcribing',
  'analyzing',
  'verifying',
  'completed',
  'failed',
] as const;
export type EvaluationRunStatus = (typeof evaluationRunStatuses)[number];

export const proposalDispositions = [
  'accepted',
  'rejected',
  'uncertain',
  'merged',
] as const;
export type ProposalDisposition = (typeof proposalDispositions)[number];

export const uncertaintyReasons = [
  'live_evaluation_disagreement',
  'low_transcription_confidence',
  'overlapping_speech',
  'self_correction',
  'code_switching',
  'truncated_audio',
  'acoustic_distinction',
  'missing_audio',
  'ambiguous_evidence',
] as const;
export type UncertaintyReason = (typeof uncertaintyReasons)[number];

export const transcriptSegmentSchema = z.strictObject({
  id: z.string().min(1).max(200),
  turnId: z.string().uuid().nullable(),
  speaker: z.enum(['learner', 'tutor']),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  text: z.string().max(20_000),
  confidence: z.number().min(0).max(1).nullable(),
  source: z.enum([
    'audio_transcription',
    'live_fallback',
    'golden',
    'written_text',
  ]),
  providerMetadata: z.record(z.string(), z.unknown()).default({}),
});
export type TranscriptSegment = z.infer<typeof transcriptSegmentSchema>;

export const evaluationTranscriptSchema = z.strictObject({
  segments: z.array(transcriptSegmentSchema).max(1_000),
  providerMetadata: z.record(z.string(), z.unknown()).default({}),
});
export type EvaluationTranscript = z.infer<typeof evaluationTranscriptSchema>;

export const proposalEvidenceSchema = z.strictObject({
  transcriptSegmentId: z.string().min(1).max(200),
  turnId: z.string().uuid().nullable(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  transcriptExcerpt: z.string().min(1).max(2_000),
  audioReferenceId: z.string().uuid().nullable(),
});
export type ProposalEvidence = z.infer<typeof proposalEvidenceSchema>;

export const evaluationFindingKinds = [
  'error',
  'gap',
  'successful_use',
] as const;
export const evaluationFindingAssessments = [
  'confirmed_issue',
  'acceptable_variant',
  'uncertain',
] as const;

export const evaluationAnnotationSchema = z.strictObject({
  id: z.string().uuid(),
  type: z.enum(observationTypes),
  classification: linguisticClassificationV1Schema,
  explanation: z.string().min(1).max(4_000),
  confidence: z.number().min(0).max(1),
});
export type EvaluationAnnotation = z.infer<typeof evaluationAnnotationSchema>;

export const evaluationProposalSchema = z.strictObject({
  id: z.string().uuid(),
  findingKind: z.enum(evaluationFindingKinds),
  assessment: z.enum(evaluationFindingAssessments),
  utterance: z.string().min(1).max(2_000),
  intendedMeaning: z.string().min(1).max(2_000).nullable(),
  annotations: z.array(evaluationAnnotationSchema).min(1).max(20),
  // These fields are a compatibility projection of the first annotation.
  // They are internal diagnostic hypotheses, not canonical learner-facing text.
  type: z.enum(observationTypes),
  classification: linguisticClassificationV1Schema,
  observedForm: z.string().min(1).max(2_000).nullable(),
  expectedForm: z.string().min(1).max(2_000).nullable(),
  explanation: z.string().min(1).max(4_000),
  confidence: z.number().min(0).max(1),
  importance: z.enum(['low', 'medium', 'high']),
  recommendedForReview: z.boolean(),
  evidence: z.array(proposalEvidenceSchema).min(1).max(20),
  uncertaintyReasons: z.array(z.enum(uncertaintyReasons)).max(10),
  requiresAudioVerification: z.boolean(),
});
export type EvaluationProposal = z.infer<typeof evaluationProposalSchema>;

export const evaluationProposalGenerationResultSchema = z.strictObject({
  proposals: z.array(evaluationProposalSchema).max(100),
  diagnostics: z.record(z.string(), z.unknown()).default({}),
});
export type EvaluationProposalGenerationResult = z.infer<
  typeof evaluationProposalGenerationResultSchema
>;

export const audioVerificationResultSchema = z.strictObject({
  proposalId: z.string().uuid(),
  outcome: z.enum(['confirmed', 'rejected', 'uncertain']),
  sourceStatus: z
    .enum(['available', 'unavailable', 'unsupported', 'provider_failure'])
    .default('available'),
  acousticSupport: z
    .enum(['supported', 'contradicted', 'unresolved'])
    .default('unresolved'),
  annotationSupport: z
    .array(
      z.strictObject({
        annotationId: z.string().uuid(),
        acousticSupport: z.enum(['supported', 'contradicted', 'unresolved']),
        confidence: z.number().min(0).max(1),
        reason: z.string().min(1).max(2_000),
        resolvedUncertaintyReasons: z.array(z.enum(uncertaintyReasons)).max(10),
        remainingUncertaintyReasons: z
          .array(z.enum(uncertaintyReasons))
          .max(10),
      }),
    )
    .max(20)
    .default([]),
  verbatimText: z.string().max(2_000).nullable(),
  alternatives: z.array(z.string().max(2_000)).max(5),
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1).max(2_000),
  providerMetadata: z.record(z.string(), z.unknown()).default({}),
});
export type AudioVerificationResult = z.infer<
  typeof audioVerificationResultSchema
>;

export const evaluationStrategyResultSchema = z.strictObject({
  transcript: evaluationTranscriptSchema,
  proposals: z.array(evaluationProposalSchema).max(100),
  audioVerifications: z.array(audioVerificationResultSchema).max(100),
  simpleFindings: z.array(simpleFindingSchema).optional(),
  writtenFindings: z.array(writtenFindingSchema).max(4).optional(),
  providerMetadata: z.record(z.string(), z.unknown()).default({}),
});
export type EvaluationStrategyResult = z.infer<
  typeof evaluationStrategyResultSchema
>;

export type EvaluationAudioSource = {
  id: string;
  trackKind: 'learner_audio' | 'tutor_audio';
  mediaType: string;
  durationMs: number | null;
  timelineStartMs: number | null;
};

export type EvaluationTurn = {
  sequence?: number | null;
  id: string;
  speaker: 'learner' | 'tutor';
  startedAtMs: number;
  endedAtMs: number;
  detectedLanguage: string | null;
  liveTranscript: string;
  audioReferenceId: string | null;
  metadata: Readonly<Record<string, unknown>>;
};

export type SessionEvaluationInput = {
  conversationMode?: 'speech' | 'text';
  sessionId: string;
  learner: LearnerProfile;
  task: TaskSnapshot;
  turns: readonly EvaluationTurn[];
  events: readonly SessionEvent[];
  audioSources: readonly EvaluationAudioSource[];
};

/**
 * Stable application boundary for every evaluation modality. The MVP
 * transcript-first pipeline and a future full-audio/speech agent implement the
 * same contract; neither provider shape leaks into domain persistence.
 */
export interface SessionEvaluationStrategy {
  readonly key: string;
  describe?(
    options: import('./evaluation-policy.js').EvaluationRunOptions,
  ): Readonly<Record<string, unknown>>;
  evaluate(
    input: SessionEvaluationInput,
    options?: import('./evaluation-policy.js').EvaluationRunOptions,
    traceSink?: import('./evaluation-policy.js').EvaluationTraceSink,
  ): Promise<EvaluationStrategyResult>;
}

export type AdjudicatedProposal = EvaluationProposal & {
  disposition: ProposalDisposition;
  dispositionReason: string;
  audioVerification: AudioVerificationResult | null;
  annotationAdjudications: readonly AnnotationAdjudication[];
};

export type AnnotationAdjudication = {
  annotationId: string;
  disposition: Exclude<ProposalDisposition, 'merged'>;
  dispositionReason: string;
};

export type LearningObservationDraft = {
  sourceProposalId: string;
  sourceAnnotationId?: string | null;
  type: ObservationType;
  classification: z.infer<typeof linguisticClassificationV1Schema>;
  annotations?: readonly EvaluationAnnotation[];
  utterance?: string;
  intendedMeaning?: string | null;
  observedForm: string | null;
  expectedForm: string | null;
  explanation: string;
  confidence: number;
  importance: 'low' | 'medium' | 'high';
  evidence: readonly ProposalEvidence[];
  recommendedForReview: boolean;
  priorityRank: number | null;
};

export type AdjudicatedEvaluation = {
  transcript: EvaluationTranscript;
  proposals: readonly AdjudicatedProposal[];
  observations: readonly LearningObservationDraft[];
  simpleFindings?: readonly SimpleFinding[];
  writtenFindings?: readonly import('./written-evaluation.js').WrittenFinding[];
};

const importanceScore = { low: 1, medium: 2, high: 3 } as const;

export function adjudicateEvaluation(
  rawResult: unknown,
  input: SessionEvaluationInput,
  policyKey: EvaluationPolicyKey = 'balanced_v1',
): AdjudicatedEvaluation {
  const result = evaluationStrategyResultSchema.parse(rawResult);
  if (result.writtenFindings !== undefined) {
    if (
      input.conversationMode !== 'text' ||
      result.proposals.length ||
      result.audioVerifications.length ||
      result.simpleFindings !== undefined
    )
      throw new Error(
        'Written findings require a written session and cannot mix with speech findings',
      );
    validateWrittenFindings(result.writtenFindings, input.turns);
    if (
      new Set(result.writtenFindings.map((f) => f.id)).size !==
      result.writtenFindings.length
    )
      throw new Error('Duplicate written finding ID');
    if (
      result.transcript.segments.length !== input.turns.length ||
      result.transcript.segments.some(
        (s, i) =>
          s.source !== 'written_text' ||
          s.turnId !== input.turns[i]?.id ||
          s.speaker !== input.turns[i]?.speaker ||
          s.text !== input.turns[i]?.liveTranscript,
      )
    )
      throw new Error('Written transcript must preserve original messages');
    return {
      transcript: result.transcript,
      proposals: [],
      observations: [],
      writtenFindings: result.writtenFindings,
    };
  }
  if (input.conversationMode === 'text')
    throw new Error('Written sessions require written findings');
  if (result.simpleFindings !== undefined) {
    if (result.proposals.length || result.audioVerifications.length)
      throw new Error(
        'Simple findings cannot mix with legacy evaluation proposals',
      );
    const windows = contributionEvidenceWindows(input.turns);
    const ids = new Set<string>();
    for (const finding of result.simpleFindings) {
      if (ids.has(finding.id)) throw new Error('Duplicate simple finding ID');
      ids.add(finding.id);
      const window = windows.find((w) => w.id === finding.windowId);
      if (
        !window ||
        JSON.stringify(window.turnIds) !== JSON.stringify(finding.turnIds)
      )
        throw new Error('Simple finding has invalid window ownership');
      validateSimpleAdjudication({ findings: [finding] }, finding.candidates);
      const sourceTurns = finding.turnIds.map((id) =>
        input.turns.find((t) => t.id === id && t.speaker === 'learner'),
      );
      if (
        sourceTurns.some((t) => !t) ||
        finding.endMs < finding.startMs ||
        Math.min(...sourceTurns.map((t) => t!.startedAtMs)) !==
          finding.startMs ||
        Math.max(...sourceTurns.map((t) => t!.endedAtMs)) !== finding.endMs ||
        !input.audioSources.some(
          (s) =>
            s.id === finding.audioReferenceId &&
            s.trackKind === 'learner_audio',
        )
      ) {
        throw new Error('Simple finding references invalid session evidence');
      }
    }
    return {
      transcript: result.transcript,
      proposals: [],
      observations: [],
      simpleFindings: result.simpleFindings,
    };
  }
  const policy = evaluationPolicy(policyKey);
  const turns = new Map(input.turns.map((turn) => [turn.id, turn]));
  const segments = new Map(
    result.transcript.segments.map((segment) => [segment.id, segment]),
  );
  const verifications = new Map(
    result.audioVerifications.map((verification) => [
      verification.proposalId,
      verification,
    ]),
  );
  const acceptedByIdentity = new Map<string, AdjudicatedProposal>();

  const adjudicated = result.proposals.map((proposal) => {
    const verification = verifications.get(proposal.id) ?? null;
    const invalidEvidence = proposal.evidence.find((evidence) => {
      const segment = segments.get(evidence.transcriptSegmentId);
      const turn = evidence.turnId ? turns.get(evidence.turnId) : null;
      return (
        !segment ||
        evidence.endMs < evidence.startMs ||
        evidence.startMs < segment.startMs ||
        evidence.endMs > segment.endMs ||
        segment.turnId !== evidence.turnId ||
        (evidence.turnId !== null && !turn) ||
        (turn !== null &&
          turn !== undefined &&
          (evidence.startMs < turn.startedAtMs ||
            evidence.endMs > turn.endedAtMs))
      );
    });

    let annotationAdjudications: AnnotationAdjudication[];
    if (invalidEvidence) {
      annotationAdjudications = proposal.annotations.map(({ id }) => ({
        annotationId: id,
        disposition: 'rejected',
        dispositionReason: 'Proposal references evidence outside the session',
      }));
    } else if (proposal.assessment === 'acceptable_variant') {
      annotationAdjudications = proposal.annotations.map(({ id }) => ({
        annotationId: id,
        disposition: 'rejected',
        dispositionReason:
          'The utterance was assessed as an acceptable variant',
      }));
    } else if (proposal.assessment === 'uncertain') {
      annotationAdjudications = proposal.annotations.map(({ id }) => ({
        annotationId: id,
        disposition: 'uncertain',
        dispositionReason: 'The linguistic assessment remains uncertain',
      }));
    } else {
      annotationAdjudications = proposal.annotations.map((annotation) =>
        adjudicateAnnotation(
          annotation,
          proposal,
          verification,
          input.learner.targetLanguage,
        ),
      );
    }

    const acceptedAnnotations = annotationAdjudications.filter(
      ({ disposition }) => disposition === 'accepted',
    );
    const uncertainAnnotations = annotationAdjudications.filter(
      ({ disposition }) => disposition === 'uncertain',
    );
    const disposition: ProposalDisposition =
      acceptedAnnotations.length > 0
        ? 'accepted'
        : uncertainAnnotations.length > 0
          ? 'uncertain'
          : 'rejected';
    const dispositionReason =
      acceptedAnnotations.length > 0
        ? `${acceptedAnnotations.length} annotation(s) passed application validation`
        : uncertainAnnotations.length > 0
          ? 'Every non-rejected annotation remains uncertain'
          : 'Every annotation was rejected';

    const candidate: AdjudicatedProposal = {
      ...proposal,
      disposition,
      dispositionReason,
      audioVerification: verification,
      annotationAdjudications,
    };
    if (disposition !== 'accepted') return candidate;

    const identity = [
      proposal.type,
      proposal.evidence
        .map(({ transcriptSegmentId, startMs, endMs }) =>
          [transcriptSegmentId, startMs, endMs].join(':'),
        )
        .join(','),
      proposal.annotations
        .map(({ classification }) =>
          phenomenonIdentity(classification.phenomenon),
        )
        .sort()
        .join(','),
    ].join('|');
    const previous = acceptedByIdentity.get(identity);
    if (!previous) {
      acceptedByIdentity.set(identity, candidate);
      return candidate;
    }
    return {
      ...candidate,
      disposition: 'merged' as const,
      dispositionReason: `Merged into proposal ${previous.id}`,
    };
  });

  const accepted = adjudicated.filter(
    (proposal): proposal is AdjudicatedProposal & { disposition: 'accepted' } =>
      proposal.disposition === 'accepted',
  );
  const observationCandidates = accepted.flatMap((proposal) =>
    proposal.annotations
      .filter((annotation) => {
        return proposal.annotationAdjudications.some(
          (decision) =>
            decision.annotationId === annotation.id &&
            decision.disposition === 'accepted',
        );
      })
      .map((annotation) => ({ proposal, annotation })),
  );
  const prioritized = observationCandidates
    .filter(({ proposal }) => proposal.recommendedForReview)
    .sort(
      (left, right) =>
        importanceScore[right.proposal.importance] -
          importanceScore[left.proposal.importance] ||
        right.annotation.confidence - left.annotation.confidence ||
        left.annotation.id.localeCompare(right.annotation.id),
    )
    .slice(0, policy.maximumRecommendations);
  const priorityByKey = new Map(
    prioritized.map(({ proposal, annotation }, index) => [
      `${proposal.id}:${annotation.id}`,
      index + 1,
    ]),
  );

  return {
    transcript: result.transcript,
    proposals: adjudicated,
    observations: observationCandidates.map(({ proposal, annotation }) => {
      const priorityKey = `${proposal.id}:${annotation.id}`;
      return {
        sourceProposalId: proposal.id,
        sourceAnnotationId: annotation.id,
        type: annotation.type,
        classification: annotation.classification,
        annotations: [annotation],
        utterance: proposal.utterance,
        intendedMeaning: proposal.intendedMeaning,
        observedForm: annotation.classification.repair.observedForm,
        expectedForm: annotation.classification.repair.expectedForms[0] ?? null,
        explanation: annotation.explanation,
        confidence: annotation.confidence,
        importance: proposal.importance,
        evidence: proposal.evidence,
        recommendedForReview: priorityByKey.has(priorityKey),
        priorityRank: priorityByKey.get(priorityKey) ?? null,
      };
    }),
  };
}

function phenomenonIdentity(
  phenomenon: z.infer<typeof linguisticClassificationV1Schema>['phenomenon'],
): string {
  if (phenomenon.status === 'classified') return phenomenon.primaryId;
  if (phenomenon.status === 'ambiguous') {
    return `ambiguous:${[...phenomenon.candidateIds].sort().join(',')}`;
  }
  return 'unclassified';
}

function normalize(value: string | null): string {
  return value?.trim().toLocaleLowerCase().replaceAll(/\s+/g, ' ') ?? '';
}

function writtenOnlyDifference(
  observedForm: string | null,
  expectedForm: string | null,
): boolean {
  if (!observedForm || !expectedForm || observedForm === expectedForm) {
    return false;
  }
  // Ellipses, brackets, and similar placeholders represent an abbreviated
  // repair hypothesis rather than literal written surface material.
  if (/[.…]|\[[^\]]*\]|\{[^}]*\}/u.test(observedForm + expectedForm)) {
    return false;
  }
  const spokenSurface = (value: string) =>
    value
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replaceAll(/[^\p{L}\p{N}]/gu, '');
  return spokenSurface(observedForm) === spokenSurface(expectedForm);
}

function observedFormIsAlreadyAcceptable(
  annotation: EvaluationAnnotation,
): boolean {
  const observed = normalize(annotation.classification.repair.observedForm);
  return (
    observed.length > 0 &&
    annotation.classification.repair.expectedForms.some(
      (expected) => normalize(expected) === observed,
    )
  );
}

function adjudicateAnnotation(
  annotation: EvaluationAnnotation,
  proposal: EvaluationProposal,
  verification: AudioVerificationResult | null,
  targetLanguage: string,
): AnnotationAdjudication {
  const decision = (
    disposition: AnnotationAdjudication['disposition'],
    dispositionReason: string,
  ): AnnotationAdjudication => ({
    annotationId: annotation.id,
    disposition,
    dispositionReason,
  });
  if (annotation.classification.targetLanguage !== targetLanguage) {
    return decision(
      'rejected',
      'Annotation target language does not match the session',
    );
  }
  if (
    annotation.type !== 'successful_reuse' &&
    writtenOnlyDifference(
      annotation.classification.repair.observedForm,
      annotation.classification.repair.expectedForms[0] ?? null,
    )
  ) {
    return decision(
      'rejected',
      'A written-only surface distinction cannot be established from spoken evidence',
    );
  }
  if (
    annotation.type !== 'successful_reuse' &&
    observedFormIsAlreadyAcceptable(annotation)
  ) {
    return decision(
      'rejected',
      'The proposed observed form is already listed as an acceptable form',
    );
  }
  if (proposal.requiresAudioVerification) {
    if (!verification) {
      return decision(
        'uncertain',
        'Required audio verification is unavailable',
      );
    }
    const support = verification.annotationSupport.find(
      ({ annotationId }) => annotationId === annotation.id,
    );
    if (support) {
      if (
        support.acousticSupport === 'supported' &&
        support.confidence >= 0.6 &&
        support.remainingUncertaintyReasons.length === 0
      ) {
        return decision('accepted', support.reason);
      }
      if (
        support.acousticSupport === 'contradicted' &&
        support.confidence >= 0.6
      ) {
        return decision('rejected', support.reason);
      }
      return decision(
        'uncertain',
        support.remainingUncertaintyReasons.length > 0
          ? `Audio did not resolve: ${support.remainingUncertaintyReasons.join(', ')}`
          : support.reason,
      );
    }
    // Legacy proposal-level verification is retained for historical strategies.
    if (
      verification.outcome === 'confirmed' &&
      verification.confidence >= 0.6
    ) {
      return decision('accepted', 'Audio evidence confirmed the proposal');
    }
    return decision(
      verification.outcome === 'rejected' ? 'rejected' : 'uncertain',
      verification.reason,
    );
  }
  if (annotation.confidence < 0.7 || proposal.confidence < 0.7) {
    return decision(
      'uncertain',
      'Annotation confidence is below the MVP threshold',
    );
  }
  return decision(
    'accepted',
    'Transcript evidence passed application validation',
  );
}
