import { z } from 'zod';

export const LINGUISTIC_TAXONOMY_VERSION = 1 as const;
export const LINGUISTIC_TAXONOMY_ID = 'linguistic-phenomena-v1' as const;

export const linguisticDomains = [
  'lexis',
  'morphosyntax',
  'syntax',
  'pragmatics',
  'discourse',
  'fluency',
  'phonology',
  'comprehension',
] as const;
export type LinguisticDomain = (typeof linguisticDomains)[number];

export type LinguisticPhenomenonDefinition = {
  id: string;
  domain: LinguisticDomain;
  parentId: string | null;
  label: string;
  definition: string;
  includes: readonly string[];
  excludes: readonly string[];
  status: 'active' | 'deprecated';
  replacementIds: readonly string[];
};

/**
 * Backend-owned taxonomy. IDs are durable; labels and explanations may improve.
 * Language-specific grammar rules belong in learning targets and structured
 * realization evidence, not in this registry.
 */
export const linguisticPhenomenaV1 = [
  {
    id: 'lexis.retrieval_gap',
    domain: 'lexis',
    parentId: null,
    label: 'Lexical retrieval gap',
    definition:
      'The speaker cannot retrieve a lexical item needed to express the intended meaning.',
    includes: ['Requests for a word', 'Unresolved lexical placeholders'],
    excludes: ['A retrieved but contextually unsuitable word'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'lexis.semantic_choice',
    domain: 'lexis',
    parentId: null,
    label: 'Lexical meaning choice',
    definition:
      'A produced lexical item does not conventionally express the intended meaning in context.',
    includes: ['Wrong lexical sense', 'False-friend selection'],
    excludes: ['Collocation alone', 'Politeness or register alone'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'lexis.collocation',
    domain: 'lexis',
    parentId: null,
    label: 'Collocation',
    definition:
      'Individually plausible words are combined in a way that is not conventional for the intended meaning.',
    includes: ['Lexical co-occurrence restrictions', 'Light-verb choice'],
    excludes: [
      'General word order',
      'Idiomatic expressions whose meaning is non-compositional',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'lexis.idiom',
    domain: 'lexis',
    parentId: null,
    label: 'Idiom or fixed expression',
    definition:
      'A fixed or partly fixed expression is selected or formed inappropriately.',
    includes: ['Idioms', 'Conventional multiword expressions'],
    excludes: ['Ordinary compositional collocations'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.nominal_form',
    domain: 'morphosyntax',
    parentId: null,
    label: 'Nominal form',
    definition:
      'A noun, pronoun, determiner, adjective, numeral, or related nominal element has an unsuitable grammatical form.',
    includes: [
      'Nominal inflection that cannot yet be classified more precisely',
    ],
    excludes: [
      'Pure lexical choice',
      'Confident case, gender, definiteness, or agreement subtypes',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.case_selection',
    domain: 'morphosyntax',
    parentId: 'morphosyntax.nominal_form',
    label: 'Case selection or realization',
    definition:
      'The grammatical context requires a case distinction that is selected or realized incorrectly.',
    includes: ['Case government', 'Case marking on nominals'],
    excludes: [
      'Gender or number alone',
      'Unsupported case inferred only from an ambiguous surface form',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.gender_realization',
    domain: 'morphosyntax',
    parentId: 'morphosyntax.nominal_form',
    label: 'Grammatical gender realization',
    definition:
      'A grammatical gender distinction is selected or expressed incorrectly where the target language requires it.',
    includes: ['Gender-marked determiners', 'Gender-marked nominal forms'],
    excludes: [
      'Agreement spanning multiple units when agreement is the primary issue',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.definiteness_realization',
    domain: 'morphosyntax',
    parentId: 'morphosyntax.nominal_form',
    label: 'Definiteness realization',
    definition:
      'Definiteness or article-type marking is selected or expressed incorrectly where relevant to the language.',
    includes: [
      'Definite versus indefinite marking',
      'Required article-type distinctions',
    ],
    excludes: [
      'Languages or contexts without the asserted definiteness distinction',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.agreement',
    domain: 'morphosyntax',
    parentId: null,
    label: 'Agreement',
    definition:
      'Two or more syntactically related units fail to express a required shared grammatical feature.',
    includes: ['Number, gender, person, or case agreement'],
    excludes: [
      'A feature error confined to one unit with no established agreement relation',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.verbal_inflection',
    domain: 'morphosyntax',
    parentId: null,
    label: 'Verbal inflection',
    definition:
      'A verb or auxiliary has an unsuitable inflectional realization for the intended grammatical context.',
    includes: [
      'Tense, aspect, mood, person, number, voice, or verb-form realization',
    ],
    excludes: ['Lexical verb choice', 'Clause-level word order'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.function_word_selection',
    domain: 'morphosyntax',
    parentId: null,
    label: 'Function-word selection',
    definition:
      'A grammatical function word or marker is missing, superfluous, or unsuitable for the construction.',
    includes: ['Adpositions', 'Particles', 'Auxiliaries', 'Classifiers'],
    excludes: ['Content-word semantic choice', 'Inflection alone'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'morphosyntax.argument_structure',
    domain: 'morphosyntax',
    parentId: null,
    label: 'Argument structure',
    definition:
      'The selected predicate is combined with arguments or complements in an unsuitable structural pattern.',
    includes: [
      'Required complements',
      'Predicate-specific argument realization',
    ],
    excludes: ['Lexical meaning choice without a structural mismatch'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'syntax.word_order',
    domain: 'syntax',
    parentId: null,
    label: 'Word or constituent order',
    definition:
      'Constituents occur in an order that is invalid or materially unsuitable for the intended construction.',
    includes: ['Clause word order', 'Placement of modifiers or predicates'],
    excludes: ['Stylistic alternatives that remain acceptable'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'syntax.missing_element',
    domain: 'syntax',
    parentId: null,
    label: 'Missing syntactic element',
    definition: 'A construction lacks a required syntactic element.',
    includes: ['Missing arguments', 'Missing required construction elements'],
    excludes: [
      'Optional ellipsis',
      'Lexical retrieval gaps without a committed construction',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'syntax.redundant_element',
    domain: 'syntax',
    parentId: null,
    label: 'Redundant syntactic element',
    definition:
      'A construction contains an element that is not licensed and creates a structural error.',
    includes: ['Unlicensed duplicate arguments or pronouns'],
    excludes: [
      'Acceptable emphasis, dislocation, or repetition during self-repair',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'syntax.clause_linking',
    domain: 'syntax',
    parentId: null,
    label: 'Clause linking',
    definition:
      'Clauses are connected or subordinated using an unsuitable structure.',
    includes: ['Coordination', 'Subordination', 'Relative-clause attachment'],
    excludes: ['Discourse coherence without a syntactic error'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'pragmatics.communicative_function',
    domain: 'pragmatics',
    parentId: null,
    label: 'Communicative function',
    definition:
      'The utterance form does not conventionally perform the intended communicative act in context.',
    includes: ['Request, refusal, clarification, or repair formulation'],
    excludes: ['Grammar that does not affect the communicative act'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'pragmatics.register_politeness',
    domain: 'pragmatics',
    parentId: 'pragmatics.communicative_function',
    label: 'Register or politeness',
    definition:
      'An otherwise understandable expression is markedly unsuitable for the required social register or politeness context.',
    includes: ['Formality', 'Politeness realization'],
    excludes: ['Merely less-preferred wording', 'Lexical meaning errors'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'discourse.coherence',
    domain: 'discourse',
    parentId: null,
    label: 'Discourse coherence',
    definition:
      'Relations across utterances are unclear or inconsistent enough to impair the discourse.',
    includes: ['Reference continuity', 'Logical sequencing'],
    excludes: [
      'A local syntax or lexical error with no discourse-level effect',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'fluency.disfluency',
    domain: 'fluency',
    parentId: null,
    label: 'Communication-relevant disfluency',
    definition:
      'Hesitation, repetition, or repair materially impairs comprehensibility or task flow.',
    includes: ['Persistent blocking hesitation', 'Unresolved repair sequences'],
    excludes: ['Ordinary hesitation', 'Successful self-correction'],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'phonology.segmental',
    domain: 'phonology',
    parentId: null,
    label: 'Segmental pronunciation',
    definition:
      'A consonant or vowel realization materially affects intelligibility or lexical identity.',
    includes: ['Communication-relevant sound substitutions'],
    excludes: [
      'Native-like accent scoring',
      'Unsupported transcript-only pronunciation claims',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'phonology.suprasegmental',
    domain: 'phonology',
    parentId: null,
    label: 'Suprasegmental pronunciation',
    definition:
      'Stress, rhythm, tone, or intonation materially affects intelligibility or meaning.',
    includes: ['Communication-relevant prosodic distinctions'],
    excludes: [
      'Native-like accent scoring',
      'Unsupported transcript-only claims',
    ],
    status: 'active',
    replacementIds: [],
  },
  {
    id: 'comprehension.breakdown',
    domain: 'comprehension',
    parentId: null,
    label: 'Comprehension breakdown',
    definition:
      'Session evidence shows that the learner did not understand language needed for the interaction.',
    includes: ['Repeated misunderstanding', 'Explicit comprehension failure'],
    excludes: ['A production error without comprehension evidence'],
    status: 'active',
    replacementIds: [],
  },
] as const satisfies readonly LinguisticPhenomenonDefinition[];

export type LinguisticPhenomenonId =
  (typeof linguisticPhenomenaV1)[number]['id'];

const phenomenonById: ReadonlyMap<string, LinguisticPhenomenonDefinition> =
  new Map(
    linguisticPhenomenaV1.map((phenomenon) => [phenomenon.id, phenomenon]),
  );

export function linguisticPhenomenon(
  id: string,
): LinguisticPhenomenonDefinition | null {
  return phenomenonById.get(id) ?? null;
}

export const udPosTags = [
  'ADJ',
  'ADP',
  'ADV',
  'AUX',
  'CCONJ',
  'DET',
  'INTJ',
  'NOUN',
  'NUM',
  'PART',
  'PRON',
  'PROPN',
  'PUNCT',
  'SCONJ',
  'SYM',
  'VERB',
  'X',
] as const;

export const udDependencyRelations = [
  'acl',
  'advcl',
  'advmod',
  'amod',
  'appos',
  'aux',
  'case',
  'cc',
  'ccomp',
  'clf',
  'compound',
  'conj',
  'cop',
  'csubj',
  'dep',
  'det',
  'discourse',
  'dislocated',
  'expl',
  'fixed',
  'flat',
  'goeswith',
  'iobj',
  'list',
  'mark',
  'nmod',
  'nsubj',
  'nummod',
  'obj',
  'obl',
  'orphan',
  'parataxis',
  'punct',
  'reparandum',
  'root',
  'vocative',
  'xcomp',
] as const;

export const udFeatureValues = {
  Aspect: ['Hab', 'Imp', 'Iter', 'Perf', 'Prog', 'Prosp'],
  Case: ['Abs', 'Acc', 'Dat', 'Erg', 'Gen', 'Ins', 'Loc', 'Nom', 'Par', 'Voc'],
  Definite: ['Com', 'Cons', 'Def', 'Ind', 'Spec'],
  Degree: ['Abs', 'Cmp', 'Equ', 'Pos', 'Sup'],
  Gender: ['Com', 'Fem', 'Masc', 'Neut'],
  Mood: ['Cnd', 'Des', 'Imp', 'Ind', 'Jus', 'Nec', 'Opt', 'Pot', 'Qot', 'Sub'],
  Number: [
    'Count',
    'Dual',
    'Grpa',
    'Grpl',
    'Inv',
    'Pauc',
    'Plur',
    'Ptan',
    'Sing',
    'Tri',
  ],
  Person: ['0', '1', '2', '3', '4'],
  Polarity: ['Neg', 'Pos'],
  Polite: ['Elev', 'Form', 'Humb', 'Infm'],
  PronType: [
    'Art',
    'Dem',
    'Emp',
    'Exc',
    'Ind',
    'Int',
    'Neg',
    'Prs',
    'Rcp',
    'Rel',
    'Tot',
  ],
  Tense: ['Fut', 'Imp', 'Past', 'Pqp', 'Pres'],
  VerbForm: ['Conv', 'Fin', 'Gdv', 'Ger', 'Inf', 'Part', 'Sup', 'Vnoun'],
  Voice: [
    'Act',
    'Antip',
    'Bfoc',
    'Cau',
    'Dir',
    'Inv',
    'Lfoc',
    'Mid',
    'Pass',
    'Pfoc',
    'Rcp',
  ],
} as const;

export type UdFeatureName = keyof typeof udFeatureValues;
export const udFeatureNames = Object.keys(udFeatureValues) as [
  UdFeatureName,
  ...UdFeatureName[],
];

const languageTagSchema = z
  .string()
  .min(2)
  .max(35)
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);
const udRelationSchema = z
  .string()
  .max(100)
  .refine((value) => {
    const [base, subtype, ...rest] = value.split(':');
    return (
      rest.length === 0 &&
      udDependencyRelations.includes(
        base as (typeof udDependencyRelations)[number],
      ) &&
      (subtype === undefined || /^[a-z][a-z0-9_-]*$/.test(subtype))
    );
  }, 'Not a UD v2 dependency relation');

const udFeatureValueSetSchema = z
  .strictObject({
    values: z.array(z.string().min(1).max(30)).min(1).max(10),
    certainty: z.enum(['certain', 'ambiguous']),
  })
  .superRefine((value, context) => {
    if (new Set(value.values).size !== value.values.length) {
      context.addIssue({
        code: 'custom',
        message: 'UD feature values must be unique',
        path: ['values'],
      });
    }
    if (value.certainty === 'certain' && value.values.length !== 1) {
      context.addIssue({
        code: 'custom',
        message: 'A certain UD feature assignment must have exactly one value',
        path: ['values'],
      });
    }
  });

export const udFeatureComparisonSchema = z
  .strictObject({
    standard: z.literal('UD_V2'),
    feature: z.enum(udFeatureNames),
    observed: udFeatureValueSetSchema.nullable(),
    expected: udFeatureValueSetSchema.nullable(),
  })
  .superRefine((comparison, context) => {
    if (comparison.observed === null && comparison.expected === null) {
      context.addIssue({
        code: 'custom',
        message: 'At least one side of a UD feature comparison is required',
      });
      return;
    }
    const allowed = new Set<string>(udFeatureValues[comparison.feature]);
    for (const side of ['observed', 'expected'] as const) {
      for (const value of comparison[side]?.values ?? []) {
        if (!allowed.has(value)) {
          context.addIssue({
            code: 'custom',
            message: `${value} is not registered for UD feature ${comparison.feature}`,
            path: [side, 'values'],
          });
        }
      }
    }
  });
export type UdFeatureComparison = z.infer<typeof udFeatureComparisonSchema>;

const registeredPhenomenonSchema = z
  .string()
  .refine((id) => phenomenonById.has(id), 'Unknown taxonomy phenomenon ID');

export const phenomenonSelectionSchema = z.discriminatedUnion('status', [
  z
    .strictObject({
      status: z.literal('classified'),
      primaryId: registeredPhenomenonSchema,
      relatedIds: z.array(registeredPhenomenonSchema).max(5),
    })
    .superRefine((selection, context) => {
      if (
        selection.relatedIds.includes(selection.primaryId) ||
        new Set(selection.relatedIds).size !== selection.relatedIds.length
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Primary and related phenomenon IDs must be distinct',
          path: ['relatedIds'],
        });
      }
    }),
  z
    .strictObject({
      status: z.literal('ambiguous'),
      candidateIds: z.array(registeredPhenomenonSchema).min(2).max(5),
      reason: z.string().min(1).max(1_000),
    })
    .superRefine((selection, context) => {
      if (
        new Set(selection.candidateIds).size !== selection.candidateIds.length
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Ambiguous phenomenon candidates must be distinct',
          path: ['candidateIds'],
        });
      }
    }),
  z.strictObject({
    status: z.literal('unclassified'),
    reason: z.string().min(1).max(1_000),
  }),
]);

export const surfaceOperations = [
  'substitution',
  'insertion',
  'deletion',
  'reordering',
  'feature_realization',
  'selection',
  'production_gap',
  'pronunciation',
  'other',
] as const;

export const affectedUnitSchema = z.strictObject({
  surface: z.string().min(1).max(2_000).nullable(),
  lemma: z.string().min(1).max(300).nullable(),
  upos: z.enum(udPosTags).nullable(),
  dependencyRelation: udRelationSchema.nullable(),
  headLemma: z.string().min(1).max(300).nullable(),
});

export const repairSchema = z
  .strictObject({
    operation: z.enum(surfaceOperations),
    observedForm: z.string().min(1).max(2_000).nullable(),
    expectedForms: z.array(z.string().min(1).max(2_000)).max(10),
    intendedMeaning: z.string().min(1).max(2_000).nullable(),
  })
  .superRefine((repair, context) => {
    if (new Set(repair.expectedForms).size !== repair.expectedForms.length) {
      context.addIssue({
        code: 'custom',
        message: 'Expected forms must be unique',
        path: ['expectedForms'],
      });
    }
  });

export const classificationUncertaintyReasons = [
  'ambiguous_surface_form',
  'multiple_valid_analyses',
  'insufficient_context',
  'transcription_uncertain',
  'audio_uncertain',
  'taxonomy_unavailable',
] as const;

export const linguisticClassificationV1Schema = z
  .strictObject({
    taxonomyId: z.literal(LINGUISTIC_TAXONOMY_ID),
    taxonomyVersion: z.literal(LINGUISTIC_TAXONOMY_VERSION),
    targetLanguage: languageTagSchema,
    phenomenon: phenomenonSelectionSchema,
    affectedUnit: affectedUnitSchema,
    repair: repairSchema,
    featureComparisons: z.array(udFeatureComparisonSchema).max(20),
    context: z.strictObject({
      governingLemma: z.string().min(1).max(300).nullable(),
      governingRelation: udRelationSchema.nullable(),
      communicativeFunction: z
        .enum([
          'request',
          'question',
          'answer',
          'description',
          'narration',
          'clarification',
          'repair',
          'other',
        ])
        .nullable(),
      description: z.string().min(1).max(1_000).nullable(),
    }),
    learningTargetIds: z.array(z.string().uuid()).max(10),
    confidence: z.strictObject({
      existence: z.number().min(0).max(1),
      classification: z.number().min(0).max(1),
    }),
    uncertaintyReasons: z
      .array(z.enum(classificationUncertaintyReasons))
      .max(10),
  })
  .superRefine((classification, context) => {
    if (
      new Set(classification.learningTargetIds).size !==
      classification.learningTargetIds.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Learning-target references must be unique',
        path: ['learningTargetIds'],
      });
    }
    if (
      new Set(classification.uncertaintyReasons).size !==
      classification.uncertaintyReasons.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Classification uncertainty reasons must be unique',
        path: ['uncertaintyReasons'],
      });
    }
  });
export type LinguisticClassificationV1 = z.infer<
  typeof linguisticClassificationV1Schema
>;

export const findingEvidenceAnchorSchema = z
  .strictObject({
    turnId: z.string().uuid().nullable(),
    transcriptSegmentId: z.string().min(1).max(200).nullable(),
    transcriptExcerpt: z.string().min(1).max(2_000),
    tokenStart: z.number().int().nonnegative().nullable(),
    tokenEnd: z.number().int().nonnegative().nullable(),
    audioStartMs: z.number().int().nonnegative().nullable(),
    audioEndMs: z.number().int().nonnegative().nullable(),
    alignmentUncertaintyMs: z.number().int().nonnegative().nullable(),
  })
  .superRefine((anchor, context) => {
    if (
      anchor.tokenStart !== null &&
      anchor.tokenEnd !== null &&
      anchor.tokenEnd < anchor.tokenStart
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Token end must not precede token start',
        path: ['tokenEnd'],
      });
    }
    if (
      anchor.audioStartMs !== null &&
      anchor.audioEndMs !== null &&
      anchor.audioEndMs < anchor.audioStartMs
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Audio end must not precede audio start',
        path: ['audioEndMs'],
      });
    }
  });

export const classifiedFindingV1Schema = z
  .strictObject({
    id: z.string().uuid(),
    findingKind: z.enum(['error', 'gap', 'successful_use']),
    assessment: z.enum(['confirmed_issue', 'acceptable_variant', 'uncertain']),
    classification: linguisticClassificationV1Schema,
    evidence: z.array(findingEvidenceAnchorSchema).min(1).max(20),
    communicationImpact: z.enum([
      'blocking',
      'degrading',
      'non_blocking',
      'none',
      'uncertain',
    ]),
    recommendationExpectations: z
      .array(
        z.strictObject({
          policyKey: z.string().min(1).max(100),
          expectation: z.enum([
            'must_recommend',
            'may_recommend',
            'should_not_recommend',
          ]),
        }),
      )
      .max(20),
  })
  .superRefine((finding, context) => {
    if (
      finding.assessment === 'confirmed_issue' &&
      finding.findingKind !== 'successful_use' &&
      finding.classification.repair.expectedForms.length === 0
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'A confirmed issue must provide at least one acceptable repair',
        path: ['classification', 'repair', 'expectedForms'],
      });
    }
    const policyKeys = finding.recommendationExpectations.map(
      ({ policyKey }) => policyKey,
    );
    if (new Set(policyKeys).size !== policyKeys.length) {
      context.addIssue({
        code: 'custom',
        message: 'Each policy may have only one recommendation expectation',
        path: ['recommendationExpectations'],
      });
    }
  });
export type ClassifiedFindingV1 = z.infer<typeof classifiedFindingV1Schema>;

export const annotationCoverageSchema = z
  .strictObject({
    turnId: z.string().uuid().nullable(),
    status: z.enum(['exhaustive', 'partial', 'not_evaluated']),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().nonnegative(),
    includedDomains: z
      .array(z.enum(linguisticDomains))
      .min(1)
      .max(linguisticDomains.length),
    excludedPhenomenonIds: z.array(registeredPhenomenonSchema).max(100),
    notes: z.array(z.string().min(1).max(1_000)).max(30),
  })
  .superRefine((coverage, context) => {
    if (coverage.endMs < coverage.startMs) {
      context.addIssue({
        code: 'custom',
        message: 'Coverage end must not precede coverage start',
        path: ['endMs'],
      });
    }
    if (
      new Set(coverage.includedDomains).size !== coverage.includedDomains.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Covered domains must be unique',
        path: ['includedDomains'],
      });
    }
    if (
      new Set(coverage.excludedPhenomenonIds).size !==
      coverage.excludedPhenomenonIds.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Excluded phenomenon IDs must be unique',
        path: ['excludedPhenomenonIds'],
      });
    }
  });

export const classificationProofCaseSchema = z
  .strictObject({
    id: z.string().min(1).max(100),
    description: z.string().min(1).max(1_000),
    targetLanguage: languageTagSchema,
    learnerText: z.string().min(1).max(10_000),
    coverage: z.array(annotationCoverageSchema).min(1).max(100),
    findings: z.array(classifiedFindingV1Schema).max(100),
  })
  .superRefine((proofCase, context) => {
    const findingIds = proofCase.findings.map(({ id }) => id);
    if (new Set(findingIds).size !== findingIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Finding occurrence IDs must be unique within a proof case',
        path: ['findings'],
      });
    }
    proofCase.findings.forEach((finding, index) => {
      if (finding.classification.targetLanguage !== proofCase.targetLanguage) {
        context.addIssue({
          code: 'custom',
          message: 'Finding and proof-case target languages must match',
          path: ['findings', index, 'classification', 'targetLanguage'],
        });
      }
    });
  });

export const classificationProofManifestSchema = z.strictObject({
  taxonomyId: z.literal(LINGUISTIC_TAXONOMY_ID),
  taxonomyVersion: z.literal(LINGUISTIC_TAXONOMY_VERSION),
  description: z.string().min(1).max(2_000),
  cases: z.array(classificationProofCaseSchema).min(1).max(100),
});
