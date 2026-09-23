import { describe, expect, it } from 'vitest';
import proofManifest from '../../../../tests/golden/classification/v1/manifest.json';
import {
  LINGUISTIC_TAXONOMY_ID,
  LINGUISTIC_TAXONOMY_VERSION,
  classificationProofCaseSchema,
  classificationProofManifestSchema,
  linguisticClassificationV1Schema,
  linguisticPhenomenaV1,
  linguisticPhenomenon,
  udFeatureComparisonSchema,
} from './classification.js';

describe('linguistic taxonomy v1', () => {
  it('has unique durable IDs and valid same-domain parents', () => {
    const ids = new Set(linguisticPhenomenaV1.map(({ id }) => id));
    expect(ids.size).toBe(linguisticPhenomenaV1.length);

    for (const phenomenon of linguisticPhenomenaV1) {
      expect(phenomenon.definition.length).toBeGreaterThan(20);
      expect(phenomenon.includes.length).toBeGreaterThan(0);
      expect(phenomenon.excludes.length).toBeGreaterThan(0);
      if (!phenomenon.parentId) continue;
      const parent = linguisticPhenomenon(phenomenon.parentId);
      expect(parent, phenomenon.id).not.toBeNull();
      expect(parent?.domain, phenomenon.id).toBe(phenomenon.domain);
    }
  });

  it('rejects evaluator-invented phenomenon IDs', () => {
    const classification = validClassification();
    classification.phenomenon = {
      status: 'classified',
      primaryId: 'de.dative_after_mit',
      relatedIds: [],
    };

    expect(
      linguisticClassificationV1Schema.safeParse(classification).success,
    ).toBe(false);
  });

  it('permits an explicit unclassified result instead of forcing a category', () => {
    const classification = validClassification();
    classification.phenomenon = {
      status: 'unclassified',
      reason: 'No registered phenomenon represents the evidence.',
    };
    classification.uncertaintyReasons = ['taxonomy_unavailable'];

    expect(
      linguisticClassificationV1Schema.parse(classification).phenomenon,
    ).toEqual(classification.phenomenon);
  });

  it('rejects duplicated primary, related, or ambiguous phenomenon IDs', () => {
    const duplicateRelated = validClassification();
    duplicateRelated.phenomenon = {
      status: 'classified',
      primaryId: 'morphosyntax.case_selection',
      relatedIds: ['morphosyntax.case_selection'],
    };
    expect(
      linguisticClassificationV1Schema.safeParse(duplicateRelated).success,
    ).toBe(false);

    const duplicateCandidate = validClassification();
    duplicateCandidate.phenomenon = {
      status: 'ambiguous',
      candidateIds: [
        'morphosyntax.case_selection',
        'morphosyntax.case_selection',
      ],
      reason: 'Two analyses were reported under one accidental duplicate ID.',
    };
    expect(
      linguisticClassificationV1Schema.safeParse(duplicateCandidate).success,
    ).toBe(false);
  });
});

describe('UD-backed classification evidence', () => {
  it('accepts registered UD v2 names and ambiguous feature values', () => {
    expect(
      udFeatureComparisonSchema.parse({
        standard: 'UD_V2',
        feature: 'Case',
        observed: { values: ['Nom', 'Acc'], certainty: 'ambiguous' },
        expected: { values: ['Acc'], certainty: 'certain' },
      }),
    ).toBeTruthy();
  });

  it('rejects unregistered feature aliases and contradictory certainty', () => {
    expect(
      udFeatureComparisonSchema.safeParse({
        standard: 'UD_V2',
        feature: 'Case',
        observed: { values: ['accusative'], certainty: 'certain' },
        expected: { values: ['Acc'], certainty: 'certain' },
      }).success,
    ).toBe(false);
    expect(
      udFeatureComparisonSchema.safeParse({
        standard: 'UD_V2',
        feature: 'Case',
        observed: { values: ['Nom', 'Acc'], certainty: 'certain' },
        expected: { values: ['Acc'], certainty: 'certain' },
      }).success,
    ).toBe(false);
  });
});

describe('multilingual classification proof fixtures', () => {
  const manifest = parseClassificationProofManifest();

  it('validates German, Spanish, Japanese, and Turkish examples', () => {
    expect(
      proofManifest.cases.every(
        (proofCase) =>
          classificationProofCaseSchema.safeParse(proofCase).success,
      ),
    ).toBe(true);
    expect(
      new Set(manifest.cases.map(({ targetLanguage }) => targetLanguage)),
    ).toEqual(new Set(['de', 'es', 'ja', 'tr']));
  });

  it('keeps case, gender, and definiteness distinct', () => {
    const german = manifest.cases.find(
      ({ id }) => id === 'de-nominal-dimensions',
    );
    const primaryIds = german?.findings.map((finding) =>
      finding.classification.phenomenon.status === 'classified'
        ? finding.classification.phenomenon.primaryId
        : null,
    );
    expect(primaryIds).toEqual([
      'morphosyntax.case_selection',
      'morphosyntax.gender_realization',
      'morphosyntax.definiteness_realization',
    ]);

    const caseComparison =
      german?.findings[0]?.classification.featureComparisons.find(
        ({ feature }) => feature === 'Case',
      );
    expect(caseComparison?.observed).toBeNull();
    expect(caseComparison?.expected?.values).toEqual(['Acc']);
  });

  it('represents related phenomena once and accepts multiple valid repairs', () => {
    const spanishAgreement = manifest.cases
      .find(({ id }) => id === 'es-agreement-and-tense')
      ?.findings.find(
        (finding) =>
          finding.classification.phenomenon.status === 'classified' &&
          finding.classification.phenomenon.primaryId ===
            'morphosyntax.agreement',
      );
    expect(spanishAgreement?.classification.phenomenon).toMatchObject({
      primaryId: 'morphosyntax.agreement',
      relatedIds: ['morphosyntax.nominal_form'],
    });

    const germanRequest = manifest.cases.find(
      ({ id }) => id === 'de-request-valid-repairs',
    );
    expect(
      germanRequest?.findings[0]?.classification.repair.expectedForms,
    ).toEqual(['Ich möchte ein Eis', 'Ich hätte gern ein Eis']);
  });

  it('distinguishes no observed issue from incomplete annotation coverage', () => {
    const noError = manifest.cases.find(
      ({ id }) => id === 'de-correct-no-error',
    );
    const uncertain = manifest.cases.find(
      ({ id }) => id === 'de-ambiguous-truncated-form',
    );

    expect(noError?.coverage[0]?.status).toBe('exhaustive');
    expect(noError?.findings).toHaveLength(0);
    expect(uncertain?.coverage[0]?.status).toBe('partial');
    expect(uncertain?.findings[0]?.assessment).toBe('uncertain');
  });

  it('rejects unsupported taxonomy versions', () => {
    expect(
      classificationProofManifestSchema.safeParse({
        ...proofManifest,
        taxonomyVersion: 2,
      }).success,
    ).toBe(false);
  });
});

function parseClassificationProofManifest() {
  return classificationProofManifestSchema.parse(proofManifest);
}

function validClassification(): Record<string, unknown> & {
  phenomenon: unknown;
  uncertaintyReasons: unknown;
} {
  return {
    taxonomyId: LINGUISTIC_TAXONOMY_ID,
    taxonomyVersion: LINGUISTIC_TAXONOMY_VERSION,
    targetLanguage: 'de',
    phenomenon: {
      status: 'classified',
      primaryId: 'morphosyntax.case_selection',
      relatedIds: [],
    },
    affectedUnit: {
      surface: 'ein',
      lemma: 'ein',
      upos: 'DET',
      dependencyRelation: 'det',
      headLemma: 'Hund',
    },
    repair: {
      operation: 'feature_realization',
      observedForm: 'ein Hund',
      expectedForms: ['einen Hund'],
      intendedMeaning: null,
    },
    featureComparisons: [
      {
        standard: 'UD_V2',
        feature: 'Case',
        observed: null,
        expected: { values: ['Acc'], certainty: 'certain' },
      },
    ],
    context: {
      governingLemma: 'sehen',
      governingRelation: 'obj',
      communicativeFunction: 'description',
      description: null,
    },
    learningTargetIds: [],
    confidence: { existence: 0.9, classification: 0.9 },
    uncertaintyReasons: ['ambiguous_surface_form'],
  };
}
