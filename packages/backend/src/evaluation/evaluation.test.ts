import { describe, expect, it } from 'vitest';
import type {
  EvaluationStrategyResult,
  SessionEvaluationInput,
} from './evaluation.js';
import { adjudicateEvaluation } from './evaluation.js';
import type { LinguisticClassificationV1 } from './classification.js';

const learnerTurnId = '10000000-0000-4000-8000-000000000001';
const audioReferenceId = '20000000-0000-4000-8000-000000000001';
const classification: LinguisticClassificationV1 = {
  taxonomyId: 'linguistic-phenomena-v1',
  taxonomyVersion: 1,
  targetLanguage: 'de',
  phenomenon: {
    status: 'classified',
    primaryId: 'lexis.collocation',
    relatedIds: [],
  },
  affectedUnit: {
    surface: 'Schokolade Eis',
    lemma: null,
    upos: 'NOUN',
    dependencyRelation: null,
    headLemma: null,
  },
  repair: {
    operation: 'substitution',
    observedForm: 'ein Schokolade Eis',
    expectedForms: ['ein Schokoladeneis'],
    intendedMeaning: 'chocolate ice cream',
  },
  featureComparisons: [],
  context: {
    governingLemma: null,
    governingRelation: null,
    communicativeFunction: 'request',
    description: null,
  },
  learningTargetIds: [],
  confidence: { existence: 0.9, classification: 0.8 },
  uncertaintyReasons: [],
};
const input: SessionEvaluationInput = {
  sessionId: '30000000-0000-4000-8000-000000000001',
  learner: {
    id: '40000000-0000-4000-8000-000000000001',
    ownerUserId: '50000000-0000-4000-8000-000000000001',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    approximateLevel: 'intermediate',
    tutorSpeechSpeed: 'normal',
    correctionPreference: 'balanced',
  },
  task: {
    id: '60000000-0000-4000-8000-000000000001',
    version: 1,
    type: 'roleplay',
    title: 'Order an ice cream',
    scenario: 'The learner orders ice cream from a vendor.',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    learnerRole: 'customer',
    tutorRole: 'vendor',
    objective: 'Order an ice cream',
    criteria: [],
  },
  turns: [
    {
      id: learnerTurnId,
      speaker: 'learner',
      startedAtMs: 1_000,
      endedAtMs: 3_000,
      detectedLanguage: 'de',
      liveTranscript: 'Ich möchte ein Schokolade Eis.',
      audioReferenceId,
      metadata: {},
    },
  ],
  events: [],
  audioSources: [
    {
      id: audioReferenceId,
      trackKind: 'learner_audio',
      mediaType: 'audio/wav',
      durationMs: 3_000,
      timelineStartMs: 0,
    },
  ],
};

function result(): EvaluationStrategyResult {
  return {
    transcript: {
      segments: [
        {
          id: 'segment-1',
          turnId: learnerTurnId,
          speaker: 'learner' as const,
          startMs: 1_000,
          endMs: 3_000,
          text: 'Ich möchte ein Schokolade Eis.',
          confidence: 0.9,
          source: 'audio_transcription' as const,
          providerMetadata: {},
        },
      ],
      providerMetadata: {},
    },
    proposals: [
      {
        id: '70000000-0000-4000-8000-000000000001',
        findingKind: 'error' as const,
        assessment: 'confirmed_issue' as const,
        utterance: 'Ich möchte ein Schokolade Eis.',
        intendedMeaning: 'I would like a chocolate ice cream.',
        annotations: [
          {
            id: '71000000-0000-4000-8000-000000000001',
            type: 'grammar' as const,
            classification,
            explanation: 'Use the compound noun Schokoladeneis.',
            confidence: 0.9,
          },
        ],
        type: 'grammar' as const,
        classification,
        observedForm: 'ein Schokolade Eis',
        expectedForm: 'ein Schokoladeneis',
        explanation: 'Use the compound noun Schokoladeneis.',
        confidence: 0.9,
        importance: 'high' as const,
        recommendedForReview: true,
        evidence: [
          {
            transcriptSegmentId: 'segment-1',
            turnId: learnerTurnId,
            startMs: 1_000,
            endMs: 3_000,
            transcriptExcerpt: 'ein Schokolade Eis',
            audioReferenceId,
          },
        ],
        uncertaintyReasons: [],
        requiresAudioVerification: false,
      },
    ],
    audioVerifications: [],
    providerMetadata: {},
  };
}

describe('evaluation adjudication', () => {
  it('keeps interacting issues as annotations on one utterance finding', () => {
    const raw = result();
    raw.proposals[0]!.annotations.push({
      id: '71000000-0000-4000-8000-000000000002',
      type: 'syntax',
      classification: {
        ...classification,
        phenomenon: {
          status: 'classified',
          primaryId: 'syntax.word_order',
          relatedIds: [],
        },
      },
      explanation:
        'The finite verb belongs before the subject in this question.',
      confidence: 0.88,
    });

    const evaluation = adjudicateEvaluation(raw, input);

    expect(evaluation.proposals).toHaveLength(1);
    expect(evaluation.proposals[0]?.annotations).toHaveLength(2);
    expect(evaluation.observations).toHaveLength(2);
    expect(
      evaluation.observations.map(({ classification: { phenomenon } }) =>
        phenomenon.status === 'classified' ? phenomenon.primaryId : null,
      ),
    ).toEqual(['lexis.collocation', 'syntax.word_order']);
    expect(
      evaluation.observations.every(
        (observation) => observation.annotations?.length === 1,
      ),
    ).toBe(true);
  });

  it('accepts grounded high-confidence proposals', () => {
    const evaluation = adjudicateEvaluation(result(), input);
    expect(evaluation.proposals[0]?.disposition).toBe('accepted');
    expect(evaluation.observations).toHaveLength(1);
    expect(evaluation.observations[0]?.priorityRank).toBe(1);
  });

  it('does not promote uncertain or acceptable utterances to observations', () => {
    const uncertain = result();
    uncertain.proposals[0]!.assessment = 'uncertain';
    expect(adjudicateEvaluation(uncertain, input).proposals[0]).toMatchObject({
      disposition: 'uncertain',
    });
    expect(adjudicateEvaluation(uncertain, input).observations).toHaveLength(0);

    const acceptable = result();
    acceptable.proposals[0]!.assessment = 'acceptable_variant';
    expect(adjudicateEvaluation(acceptable, input).proposals[0]).toMatchObject({
      disposition: 'rejected',
    });
    expect(adjudicateEvaluation(acceptable, input).observations).toHaveLength(
      0,
    );
  });

  it('keeps audio-dependent proposals uncertain until audio confirms them', () => {
    const raw = result();
    raw.proposals[0]!.requiresAudioVerification = true;
    raw.proposals[0]!.uncertaintyReasons = ['acoustic_distinction'];
    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.disposition).toBe('uncertain');
    expect(evaluation.observations).toHaveLength(0);

    raw.audioVerifications.push({
      proposalId: '70000000-0000-4000-8000-000000000001',
      outcome: 'confirmed',
      sourceStatus: 'available',
      acousticSupport: 'supported',
      annotationSupport: [],
      verbatimText: 'Ich möchte ein Schokolade Eis.',
      alternatives: [],
      confidence: 0.85,
      reason: 'The excerpt clearly contains the observed phrase.',
      providerMetadata: {},
    });
    expect(adjudicateEvaluation(raw, input).observations).toHaveLength(1);
  });

  it('keeps intent uncertainty unresolved even when the spoken form is clear', () => {
    const raw = result();
    raw.proposals[0]!.assessment = 'uncertain';
    raw.proposals[0]!.requiresAudioVerification = true;
    raw.proposals[0]!.uncertaintyReasons = ['ambiguous_evidence'];
    raw.audioVerifications.push({
      proposalId: raw.proposals[0]!.id,
      outcome: 'confirmed',
      sourceStatus: 'available',
      acousticSupport: 'supported',
      annotationSupport: [
        {
          annotationId: raw.proposals[0]!.annotations[0]!.id,
          acousticSupport: 'supported',
          confidence: 0.95,
          reason: 'The word Milch is clear.',
          resolvedUncertaintyReasons: [],
          remainingUncertaintyReasons: ['ambiguous_evidence'],
        },
      ],
      verbatimText: 'Milch',
      alternatives: [],
      confidence: 0.95,
      reason: 'The spoken word is clear; intended meaning is not.',
      providerMetadata: {},
    });

    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.disposition).toBe('uncertain');
    expect(evaluation.observations).toHaveLength(0);
  });

  it('creates observations only for annotations with acoustic support', () => {
    const raw = result();
    const secondAnnotation = {
      ...raw.proposals[0]!.annotations[0]!,
      id: '71000000-0000-4000-8000-000000000002',
      type: 'syntax' as const,
      classification: {
        ...classification,
        phenomenon: {
          status: 'classified' as const,
          primaryId: 'syntax.word_order',
          relatedIds: [],
        },
      },
    };
    raw.proposals[0]!.annotations.push(secondAnnotation);
    raw.proposals[0]!.requiresAudioVerification = true;
    raw.audioVerifications.push({
      proposalId: raw.proposals[0]!.id,
      outcome: 'uncertain',
      sourceStatus: 'available',
      acousticSupport: 'unresolved',
      annotationSupport: [
        {
          annotationId: raw.proposals[0]!.annotations[0]!.id,
          acousticSupport: 'supported',
          confidence: 0.9,
          reason: 'Observed lexical form is audible.',
          resolvedUncertaintyReasons: ['acoustic_distinction'],
          remainingUncertaintyReasons: [],
        },
        {
          annotationId: secondAnnotation.id,
          acousticSupport: 'unresolved',
          confidence: 0.4,
          reason: 'The ending is unclear.',
          resolvedUncertaintyReasons: [],
          remainingUncertaintyReasons: ['acoustic_distinction'],
        },
      ],
      verbatimText: 'Ich möchte ein Schokolade Eis.',
      alternatives: [],
      confidence: 0.4,
      reason: 'Mixed annotation support.',
      providerMetadata: {},
    });

    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.disposition).toBe('accepted');
    expect(evaluation.observations).toHaveLength(1);
    expect(evaluation.observations[0]?.sourceAnnotationId).toBe(
      raw.proposals[0]!.annotations[0]!.id,
    );
  });

  it('rejects evidence outside the referenced turn', () => {
    const raw = result();
    raw.proposals[0]!.evidence[0]!.endMs = 4_000;
    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.disposition).toBe('rejected');
  });

  it('rejects written-only distinctions that spoken evidence cannot prove', () => {
    const raw = result();
    raw.proposals[0]!.type = 'word_choice';
    raw.proposals[0]!.observedForm = 'Vanille Eis';
    raw.proposals[0]!.expectedForm = 'Vanilleeis';
    raw.proposals[0]!.annotations[0]!.classification = {
      ...classification,
      repair: {
        ...classification.repair,
        observedForm: 'Vanille Eis',
        expectedForms: ['Vanilleeis'],
      },
    };
    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.disposition).toBe('rejected');
    expect(evaluation.observations).toHaveLength(0);
  });

  it('does not treat an abbreviated repair placeholder as a written-only distinction', () => {
    const raw = result();
    raw.proposals[0]!.type = 'syntax';
    raw.proposals[0]!.annotations[0]!.type = 'syntax';
    raw.proposals[0]!.annotations[0]!.classification = {
      ...classification,
      phenomenon: {
        status: 'classified',
        primaryId: 'syntax.missing_element',
        relatedIds: [],
      },
      repair: {
        ...classification.repair,
        observedForm: 'dass du kannst',
        expectedForms: ['dass du ... kannst'],
      },
    };
    raw.proposals[0]!.observedForm = 'dass du kannst';
    raw.proposals[0]!.expectedForm = 'dass du ... kannst';

    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.disposition).toBe('accepted');
    expect(evaluation.observations).toHaveLength(1);
  });

  it('rejects issue proposals whose observed form is already acceptable', () => {
    const raw = result();
    raw.proposals[0]!.classification = {
      ...raw.proposals[0]!.classification,
      repair: {
        ...raw.proposals[0]!.classification.repair,
        expectedForms: ['ein Schokoladeneis', 'ein Schokolade Eis'],
      },
    };
    raw.proposals[0]!.annotations[0]!.classification =
      raw.proposals[0]!.classification;
    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]).toMatchObject({
      disposition: 'rejected',
      annotationAdjudications: [
        expect.objectContaining({
          disposition: 'rejected',
          dispositionReason:
            'The proposed observed form is already listed as an acceptable form',
        }),
      ],
    });
    expect(evaluation.observations).toHaveLength(0);
  });

  it('keeps independently supported annotations when a sibling annotation is already acceptable', () => {
    const raw = result();
    const acceptable = raw.proposals[0]!.annotations[0]!;
    acceptable.classification = {
      ...acceptable.classification,
      repair: {
        ...acceptable.classification.repair,
        expectedForms: ['ein Schokolade Eis'],
      },
    };
    raw.proposals[0]!.annotations.push({
      ...acceptable,
      id: '71000000-0000-4000-8000-000000000002',
      type: 'syntax',
      classification: {
        ...classification,
        phenomenon: {
          status: 'classified',
          primaryId: 'syntax.word_order',
          relatedIds: [],
        },
        repair: {
          ...classification.repair,
          observedForm: 'du hast',
          expectedForms: ['hast du'],
        },
      },
      confidence: 0.9,
    });

    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.annotationAdjudications).toEqual([
      expect.objectContaining({ disposition: 'rejected' }),
      expect.objectContaining({ disposition: 'accepted' }),
    ]);
    expect(evaluation.observations).toHaveLength(1);
    expect(evaluation.observations[0]?.sourceAnnotationId).toBe(
      '71000000-0000-4000-8000-000000000002',
    );
  });

  it('does not promote acoustic support while non-acoustic uncertainty remains', () => {
    const raw = result();
    raw.proposals[0]!.requiresAudioVerification = true;
    raw.audioVerifications.push({
      proposalId: raw.proposals[0]!.id,
      outcome: 'confirmed',
      sourceStatus: 'available',
      acousticSupport: 'supported',
      annotationSupport: [
        {
          annotationId: raw.proposals[0]!.annotations[0]!.id,
          acousticSupport: 'supported',
          confidence: 0.95,
          reason: 'The words are audible.',
          resolvedUncertaintyReasons: ['acoustic_distinction'],
          remainingUncertaintyReasons: ['ambiguous_evidence'],
        },
      ],
      verbatimText: 'Ich möchte ein Schokolade Eis.',
      alternatives: [],
      confidence: 0.95,
      reason: 'The words are audible.',
      providerMetadata: {},
    });

    const evaluation = adjudicateEvaluation(raw, input);
    expect(evaluation.proposals[0]?.disposition).toBe('uncertain');
    expect(evaluation.observations).toHaveLength(0);
  });

  it('selects at most four priorities', () => {
    const raw = result();
    raw.proposals = Array.from({ length: 6 }, (_, index) => ({
      ...raw.proposals[0]!,
      id: `70000000-0000-4000-8000-00000000000${index}`,
      observedForm: `observed-${index}`,
      expectedForm: `expected-${index}`,
      confidence: 0.9 - index / 100,
      evidence: [
        {
          ...raw.proposals[0]!.evidence[0]!,
          startMs: 1_000 + index,
        },
      ],
    }));
    const evaluation = adjudicateEvaluation(raw, input);
    expect(
      evaluation.observations.filter(({ recommendedForReview }) =>
        Boolean(recommendedForReview),
      ),
    ).toHaveLength(4);
  });
});
