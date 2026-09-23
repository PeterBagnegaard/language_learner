import { describe, expect, it } from 'vitest';
import { scoreGoldenCase, type GoldenCase } from './golden.js';
import type { LinguisticClassificationV1 } from './classification.js';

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
  confidence: { existence: 0.9, classification: 0.9 },
  uncertaintyReasons: [],
};

const goldenCase: GoldenCase = {
  id: 'ice-cream-gender',
  description: 'An incorrect compound noun followed by a self-correction.',
  taskStableKey: 'order-ice-cream',
  primaryLanguage: 'en',
  targetLanguage: 'de',
  audioFile: 'audio/ice-cream-gender.aiff',
  durationMs: 4_000,
  liveTranscript: 'Ich möchte ein Schokoladeneis.',
  authoritativeTranscript: 'Ich möchte ein Schokolade Eis.',
  coverage: {
    status: 'exhaustive',
    includedDomains: ['lexis', 'morphosyntax', 'syntax'],
    excludedPhenomenonIds: [],
  },
  expectedObservations: [
    {
      id: 'compound',
      type: 'grammar',
      phenomenonId: 'lexis.collocation',
      observedForm: 'ein Schokolade Eis',
      acceptableExpectedForms: ['ein Schokoladeneis'],
      startMs: 1_000,
      endMs: 3_000,
      alignmentUncertaintyMs: 1_000,
      recommendationExpectation: 'must_recommend',
    },
  ],
  expectedNonErrors: [],
  annotationNotes: [],
  synthetic: true,
};

describe('golden evaluation scoring', () => {
  it('scores grounded matches and penalizes additional observations', () => {
    const score = scoreGoldenCase(goldenCase, [
      {
        sourceProposalId: '70000000-0000-4000-8000-000000000001',
        type: 'grammar',
        classification,
        observedForm: 'ein Schokolade Eis',
        expectedForm: 'ein Schokoladeneis',
        explanation: 'Use a compound noun.',
        confidence: 0.9,
        importance: 'high',
        evidence: [
          {
            transcriptSegmentId: 'segment-1',
            turnId: null,
            startMs: 900,
            endMs: 3_100,
            transcriptExcerpt: 'ein Schokolade Eis',
            audioReferenceId: null,
          },
        ],
        recommendedForReview: true,
        priorityRank: 1,
      },
      {
        sourceProposalId: '70000000-0000-4000-8000-000000000002',
        type: 'word_choice',
        classification: {
          ...classification,
          phenomenon: {
            status: 'classified',
            primaryId: 'lexis.semantic_choice',
            relatedIds: [],
          },
        },
        observedForm: 'möchte',
        expectedForm: 'will',
        explanation: 'Incorrectly proposed preference.',
        confidence: 0.8,
        importance: 'low',
        evidence: [
          {
            transcriptSegmentId: 'segment-1',
            turnId: null,
            startMs: 0,
            endMs: 800,
            transcriptExcerpt: 'möchte',
            audioReferenceId: null,
          },
        ],
        recommendedForReview: false,
        priorityRank: null,
      },
    ]);
    expect(score).toMatchObject({
      detection: {
        truePositives: 1,
        falsePositives: 1,
        falseNegatives: 0,
        precision: 0.5,
        recall: 1,
      },
      classification: { exact: 1, accuracy: 1 },
      alignment: { accuracy: 1 },
      recommendation: { recall: 1 },
    });
  });

  it('matches a focused expected phrase inside a longer atomic proposal', () => {
    const score = scoreGoldenCase(
      {
        ...goldenCase,
        expectedObservations: [
          {
            ...goldenCase.expectedObservations[0]!,
            observedForm: 'Heute ich möchte',
            acceptableExpectedForms: ['Heute möchte ich'],
            phenomenonId: 'syntax.word_order',
          },
        ],
      },
      [
        {
          sourceProposalId: '70000000-0000-4000-8000-000000000003',
          type: 'grammar',
          classification: {
            ...classification,
            phenomenon: {
              status: 'classified',
              primaryId: 'syntax.word_order',
              relatedIds: [],
            },
          },
          observedForm: 'Heute ich möchte ein Vanilleeis',
          expectedForm: 'Heute möchte ich ein Vanilleeis',
          explanation: 'Use verb-second word order.',
          confidence: 0.9,
          importance: 'high',
          evidence: [
            {
              transcriptSegmentId: 'segment-1',
              turnId: null,
              startMs: 900,
              endMs: 3_100,
              transcriptExcerpt: 'Heute ich möchte ein Vanilleeis',
              audioReferenceId: null,
            },
          ],
          recommendedForReview: true,
          priorityRank: 1,
        },
      ],
    );

    expect(score.detection.truePositives).toBe(1);
    expect(score.detection.falsePositives).toBe(0);
  });
});
