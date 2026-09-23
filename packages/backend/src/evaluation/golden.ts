import { z } from 'zod';
import {
  linguisticDomains,
  linguisticPhenomenaV1,
  type LinguisticDomain,
} from './classification.js';
import {
  observationTypes,
  type LearningObservationDraft,
} from './evaluation.js';

const phenomenonIds = new Set<string>(
  linguisticPhenomenaV1.map(({ id }) => id),
);
const goldenPhenomenonIdSchema = z
  .string()
  .refine((id) => phenomenonIds.has(id), 'Unknown taxonomy phenomenon ID');

export const goldenExpectedObservationSchema = z.strictObject({
  id: z.string().min(1).max(100),
  type: z.enum(observationTypes),
  phenomenonId: goldenPhenomenonIdSchema,
  observedForm: z.string().min(1).max(2_000).nullable(),
  acceptableExpectedForms: z.array(z.string().min(1).max(2_000)).min(1).max(10),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  alignmentUncertaintyMs: z.number().int().nonnegative().default(1_000),
  recommendationExpectation: z
    .enum(['must_recommend', 'may_recommend', 'should_not_recommend'])
    .default('may_recommend'),
});

export const goldenCaseSchema = z.strictObject({
  id: z.string().min(1).max(100),
  description: z.string().min(1).max(1_000),
  taskStableKey: z.string().min(1).max(200),
  primaryLanguage: z.string().min(2).max(35),
  targetLanguage: z.string().min(2).max(35),
  audioFile: z.string().min(1),
  durationMs: z.number().int().positive(),
  liveTranscript: z.string().min(1),
  authoritativeTranscript: z.string().min(1),
  coverage: z.strictObject({
    status: z.enum(['exhaustive', 'partial']),
    includedDomains: z.array(z.enum(linguisticDomains)).min(1),
    excludedPhenomenonIds: z.array(goldenPhenomenonIdSchema).default([]),
  }),
  expectedObservations: z.array(goldenExpectedObservationSchema).max(30),
  expectedNonErrors: z.array(z.string().min(1).max(2_000)).max(30),
  annotationNotes: z.array(z.string().min(1).max(2_000)).max(30),
  synthetic: z.boolean(),
});
export type GoldenCase = z.infer<typeof goldenCaseSchema>;

type RatioMetric = { correct: number; total: number; accuracy: number };

export type GoldenScore = {
  detection: {
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    precision: number;
    recall: number;
  };
  classification: RatioMetric & {
    exact: number;
    hierarchical: number;
    wrong: number;
    ambiguous: number;
    unclassified: number;
  };
  alignment: RatioMetric;
  recommendation: {
    truePositives: number;
    falsePositives: number;
    precision: number;
    required: number;
    requiredFound: number;
    recall: number;
    forbidden: number;
    wronglyRecommended: number;
  };
  ignoredActualOutsideCoverage: number;
};

export function scoreGoldenCase(
  goldenCase: GoldenCase,
  observations: readonly LearningObservationDraft[],
): GoldenScore {
  const candidatePairs = goldenCase.expectedObservations
    .flatMap((expected, expectedIndex) =>
      observations.map((actual, actualIndex) => ({
        expectedIndex,
        actualIndex,
        score: occurrenceSimilarity(expected, actual),
      })),
    )
    .filter(({ score }) => score >= 1)
    .sort((left, right) => right.score - left.score);
  const matchedExpected = new Set<number>();
  const matchedActual = new Set<number>();
  const matches: Array<{ expectedIndex: number; actualIndex: number }> = [];
  for (const pair of candidatePairs) {
    if (
      matchedExpected.has(pair.expectedIndex) ||
      matchedActual.has(pair.actualIndex)
    ) {
      continue;
    }
    matchedExpected.add(pair.expectedIndex);
    matchedActual.add(pair.actualIndex);
    matches.push(pair);
  }

  let exact = 0;
  let hierarchical = 0;
  let wrong = 0;
  let ambiguous = 0;
  let unclassified = 0;
  let aligned = 0;
  let requiredFound = 0;
  let wronglyRecommended = 0;
  for (const { expectedIndex, actualIndex } of matches) {
    const expected = goldenCase.expectedObservations[expectedIndex]!;
    const actual = observations[actualIndex]!;
    const classificationResult = classificationOutcome(
      expected.phenomenonId,
      actual,
    );
    if (classificationResult === 'exact') exact += 1;
    else if (classificationResult === 'hierarchical') hierarchical += 1;
    else if (classificationResult === 'ambiguous') ambiguous += 1;
    else if (classificationResult === 'unclassified') unclassified += 1;
    else wrong += 1;
    if (isAligned(expected, actual)) aligned += 1;
    if (
      expected.recommendationExpectation === 'must_recommend' &&
      actual.recommendedForReview
    ) {
      requiredFound += 1;
    }
    if (
      expected.recommendationExpectation === 'should_not_recommend' &&
      actual.recommendedForReview
    ) {
      wronglyRecommended += 1;
    }
  }

  const unmatchedActual = observations.filter(
    (_, index) => !matchedActual.has(index),
  );
  const falsePositives = unmatchedActual.filter((actual) =>
    coveredByGold(goldenCase, actual),
  ).length;
  const truePositives = matches.length;
  const falseNegatives = goldenCase.expectedObservations.length - truePositives;
  const classificationTotal = matches.length;
  const required = goldenCase.expectedObservations.filter(
    ({ recommendationExpectation }) =>
      recommendationExpectation === 'must_recommend',
  ).length;
  const forbidden = goldenCase.expectedObservations.filter(
    ({ recommendationExpectation }) =>
      recommendationExpectation === 'should_not_recommend',
  ).length;
  const unmatchedRecommendedFalsePositives = unmatchedActual.filter(
    (actual) =>
      actual.recommendedForReview && coveredByGold(goldenCase, actual),
  ).length;
  const recommendationTruePositives = matches.filter(
    ({ expectedIndex, actualIndex }) =>
      observations[actualIndex]!.recommendedForReview &&
      goldenCase.expectedObservations[expectedIndex]!
        .recommendationExpectation !== 'should_not_recommend',
  ).length;
  const recommendationFalsePositives =
    wronglyRecommended + unmatchedRecommendedFalsePositives;

  return {
    detection: {
      truePositives,
      falsePositives,
      falseNegatives,
      precision: ratio(truePositives, truePositives + falsePositives),
      recall: ratio(truePositives, truePositives + falseNegatives),
    },
    classification: {
      correct: exact + hierarchical,
      total: classificationTotal,
      accuracy: ratio(exact + hierarchical, classificationTotal),
      exact,
      hierarchical,
      wrong,
      ambiguous,
      unclassified,
    },
    alignment: {
      correct: aligned,
      total: matches.length,
      accuracy: ratio(aligned, matches.length),
    },
    recommendation: {
      truePositives: recommendationTruePositives,
      falsePositives: recommendationFalsePositives,
      precision: ratio(
        recommendationTruePositives,
        recommendationTruePositives + recommendationFalsePositives,
      ),
      required,
      requiredFound,
      recall: ratio(requiredFound, required),
      forbidden,
      wronglyRecommended,
    },
    ignoredActualOutsideCoverage: unmatchedActual.length - falsePositives,
  };
}

function occurrenceSimilarity(
  expected: GoldenCase['expectedObservations'][number],
  actual: LearningObservationDraft,
): number {
  const observedMatches = equivalentForm(
    actual.observedForm,
    expected.observedForm,
  );
  const repairMatches = expected.acceptableExpectedForms.some((form) =>
    equivalentForm(actual.expectedForm, form),
  );
  if (!observedMatches || !repairMatches) return 0;
  if (!isAligned(expected, actual)) return 1;
  const expectedMidpoint = (expected.startMs + expected.endMs) / 2;
  const nearestDistance = Math.min(
    ...actual.evidence.map(({ startMs, endMs }) =>
      Math.abs((startMs + endMs) / 2 - expectedMidpoint),
    ),
  );
  return 2 + 1 / (1 + nearestDistance);
}

function isAligned(
  expected: GoldenCase['expectedObservations'][number],
  actual: LearningObservationDraft,
): boolean {
  const tolerance = expected.alignmentUncertaintyMs;
  return actual.evidence.some(
    ({ startMs, endMs }) =>
      endMs >= expected.startMs - tolerance &&
      startMs <= expected.endMs + tolerance,
  );
}

function selectedPhenomena(observation: LearningObservationDraft): string[] {
  const selection = observation.classification.phenomenon;
  if (selection.status === 'classified') {
    return [selection.primaryId, ...selection.relatedIds];
  }
  return selection.status === 'ambiguous' ? selection.candidateIds : [];
}

function classificationOutcome(
  expectedId: string,
  observation: LearningObservationDraft,
): 'exact' | 'hierarchical' | 'wrong' | 'ambiguous' | 'unclassified' {
  const selection = observation.classification.phenomenon;
  if (selection.status === 'unclassified') return 'unclassified';
  if (selection.status === 'ambiguous') return 'ambiguous';
  if (selection.primaryId === expectedId) return 'exact';
  if (
    selection.relatedIds.includes(expectedId) ||
    relatedPhenomena(selection.primaryId, expectedId)
  ) {
    return 'hierarchical';
  }
  return 'wrong';
}

function relatedPhenomena(leftId: string, rightId: string): boolean {
  const left = linguisticPhenomenaV1.find(({ id }) => id === leftId);
  const right = linguisticPhenomenaV1.find(({ id }) => id === rightId);
  return left?.parentId === rightId || right?.parentId === leftId;
}

function coveredByGold(
  goldenCase: GoldenCase,
  observation: LearningObservationDraft,
): boolean {
  if (goldenCase.coverage.status !== 'exhaustive') return false;
  const phenomena = selectedPhenomena(observation);
  if (
    phenomena.some((id) =>
      goldenCase.coverage.excludedPhenomenonIds.includes(id),
    )
  ) {
    return false;
  }
  if (phenomena.length === 0) return true;
  const domains = phenomena
    .map(
      (id) =>
        linguisticPhenomenaV1.find((phenomenon) => phenomenon.id === id)
          ?.domain,
    )
    .filter((domain): domain is LinguisticDomain => domain !== undefined);
  return domains.some((domain) =>
    goldenCase.coverage.includedDomains.includes(domain),
  );
}

function normalize(value: string | null): string {
  return value?.trim().toLocaleLowerCase().replaceAll(/\s+/g, ' ') ?? '';
}

function equivalentForm(left: string | null, right: string | null): boolean {
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  if (!normalizedLeft || !normalizedRight) {
    return normalizedLeft === normalizedRight;
  }
  return (
    normalizedLeft === normalizedRight ||
    normalizedLeft.includes(normalizedRight) ||
    normalizedRight.includes(normalizedLeft)
  );
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 1 : numerator / denominator;
}
