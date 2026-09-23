# ADR 0013: Versioned multidimensional linguistic classification

Status: accepted

## Context

Evaluation proposals currently contain a model-generated `proposal_key` and an
optional model-generated `concept_key`. Observed values include incompatible
forms such as `lexical_choice`, `de.lexical_choice`,
`modal_verb_for_wish`, and `modal_verb_for_wants`. These strings cannot reliably
identify the same occurrence across evaluation runs, classify a stable
linguistic phenomenon, or support evidence-backed learner patterns.

The product needs classification for two distinct purposes:

1. compare evaluator detection, classification, evidence alignment, and
   recommendation quality against golden annotations;
2. aggregate verified observations into language-specific learning targets and
   later learner patterns.

A single increasingly specific taxonomy tree is insufficient. It either loses
important distinctions or becomes a catalogue of language-specific grammar
rules. Absolute timestamps are also unsuitable as occurrence identity because
track alignment and transcription segmentation carry uncertainty.

## Decision

### Separate four identities

The system distinguishes:

1. **Proposal instance** — an opaque application-assigned ID scoped to one
   immutable evaluation version. It correlates proposal generation, audio
   verification, adjudication, feedback, and traces. It has no linguistic
   meaning and is not compared across evaluation versions.
2. **Finding occurrence** — a particular error, gap, acceptable variant,
   uncertain candidate, or successful use grounded in one or more session
   evidence anchors. Human golden annotations assign stable occurrence IDs.
3. **Linguistic phenomenon** — a stable reference into a backend-owned,
   versioned, language-agnostic taxonomy.
4. **Learning target** — a language-specific teachable skill that can connect
   verified occurrences to explanations, retrieval, review, and learner
   patterns. Learning-target references are opaque IDs, not evaluator-created
   semantic strings.

The existing free-form proposal and concept keys will not be used as any of
these cross-run identities.

### Use a small controlled taxonomy

Taxonomy version 1 is defined in the shared backend domain. Each phenomenon has
a durable ID, broad domain, optional parent, mutable human-readable label,
definition, inclusion and exclusion criteria, lifecycle status, and replacement
IDs for future deprecation.

The initial domains are lexis, morphosyntax, syntax, pragmatics, discourse,
fluency, phonology, and comprehension. The initial phenomena are intentionally
limited. The evaluator must select a registered phenomenon, return an explicit
ambiguous set of registered candidates, or return `unclassified` with a reason.
It cannot invent a canonical category.

Language-specific rules such as German case after _mit_, Japanese destination
particle selection, and Turkish destination case are not global taxonomy IDs.
They are structured realization evidence and, when pedagogically useful,
language-specific learning targets.

### Use Universal Dependencies as evidence, not as the taxonomy

Where the evidence supports it, classification uses official Universal
Dependencies v2:

- Universal POS tags;
- base dependency relations plus documented language-specific subtypes;
- registered feature names and values.

UD describes linguistic structure; it does not decide whether an occurrence is
an error or how it should be taught. A pragmatic, lexical, discourse, or
fluency finding need not have UD features. Missing or ambiguous analysis remains
null or explicitly ambiguous. For example, the surface form German _ein_ does
not by itself justify assigning `Case=Nom`.

Where a provider selects the generic `morphosyntax.nominal_form` parent but
supplies exactly one valid Case, Gender, or Definiteness comparison, the
application deterministically refines the phenomenon to the corresponding
registered subtype. Conflicting or absent feature evidence retains the parent.
This reduces parent/child classification drift across repeated evaluations.

Taxonomy v1 validates only the UD feature subset needed by current proof cases.
Adding another official feature or value is a deliberate taxonomy-contract
change. UniMorph may later represent distinctions that UD cannot express, but
its namespace and values must remain explicit and must not be silently mixed
with UD.

References:

- https://universaldependencies.org/u/pos/
- https://universaldependencies.org/u/dep/
- https://universaldependencies.org/u/feat/index.html
- https://developers.openai.com/api/docs/guides/structured-outputs

### Keep classification multidimensional

A classified finding records independently:

- finding kind and existence assessment;
- primary, related, ambiguous, or unavailable phenomenon classification;
- target-language tag;
- affected surface unit, lemma, UD POS, dependency relation, and head where
  established;
- surface operation;
- observed form, intended meaning, and one or more acceptable expected forms;
- observed and expected UD feature bundles with separate certainty;
- grammatical or communicative context;
- language-specific learning-target references;
- separate existence and classification confidence;
- uncertainty reasons;
- evidence anchors and alignment uncertainty;
- communication impact and policy-specific recommendation expectations.

An observable surface mismatch is not itself proof of a learner misconception.
Longitudinal hypotheses require repeated verified observations.

### Make annotation coverage explicit

Golden annotations define regions as `exhaustive`, `partial`, or
`not_evaluated`, together with the domains and phenomena covered. This
distinguishes “no supported issue exists here” from “this region was not fully
reviewed.” Only fully covered, in-scope regions may use the absence of an
annotation as negative evidence.

Truth and pedagogical selection are separate. A genuine but low-priority
article error is not a linguistic false positive merely because a
communication-first policy should not recommend it.

### Compare occurrence, classification, alignment, and recommendation separately

Cross-run matching will use one-to-one occurrence matching rather than proposal
keys. A match score will prioritize:

1. the same learner turn or annotated region;
2. compatible observed and acceptable expected forms;
3. compatible phenomenon IDs, including declared parent/child relationships;
4. transcript anchors;
5. audio proximity within persisted alignment uncertainty.

Timestamps support a match but are not identity. Detection and classification
are scored separately so a correctly located issue with the wrong taxonomy leaf
is a detection success and a classification error, not both a false positive
and a false negative.

Metrics are separated into:

- accepted-observation precision;
- in-scope occurrence recall;
- exact and hierarchical classification accuracy;
- evidence-alignment accuracy;
- recommendation precision and recall at the configured limit.

Unmatched output outside annotated coverage is unscored. A real in-scope issue
that is deliberately not recommended remains a true detection and is evaluated
only against recommendation expectations.

### Version rather than reinterpret

Taxonomy IDs are durable within a version. Labels and explanatory text may
change without changing identity. Semantic changes require a new ID or taxonomy
version. Deprecation records explicit replacement IDs; historical evaluations
retain their original taxonomy ID and version.

The current development data will not be automatically reclassified from its
free-form strings. Existing values may remain as provenance in immutable traces,
but derived proposals and observations should be regenerated once taxonomy v1
is integrated. Any future retained-data migration may map only reviewed,
unambiguous cases and must preserve mapping confidence.

## Implementation

The implemented migration introduces:

- the version-one registry and validation contracts in the backend domain;
- explicit ambiguity, evidence-anchor, annotation-coverage, and finding schemas;
- multilingual proof fixtures for German, Spanish, Japanese, and Turkish;
- contract tests for taxonomy integrity and invalid evaluator-created values.
- application-assigned proposal UUIDs across generation, verification,
  adjudication, persistence, feedback, traces, API responses, and the inspector;
- taxonomy-backed structured evaluator output and persistence snapshots;
- deterministic nominal-form subtype refinement from validated UD evidence;
- one-to-one golden occurrence matching with configurable timing uncertainty;
- separate detection, classification, evidence-alignment, and recommendation
  metrics;
- explicit golden annotation coverage, so unreviewed output is not mislabeled
  as a false positive.

Migration `0011_linguistic_classification.sql` preserves old derived proposals,
observations, feedback, and provider traces as legacy provenance because their
free-form semantic keys cannot be mapped safely. The application does not expose
legacy rows as controlled findings. A new immutable evaluation version
regenerates classified output; free-text missed-error annotations remain visible.

The next classification slice is the language-specific learning-target
registry. Until that registry exists, providers must return an empty
`learningTargetIds` array rather than inventing identifiers.

## Consequences

- Evaluators cannot create incompatible canonical category names.
- Cross-language aggregation uses common phenomena without erasing
  language-specific teaching needs.
- Golden metrics can distinguish detection, classification, alignment, and
  selection failures.
- The schema is larger and requires explicit nulls and uncertainty rather than
  convenient guesses.
- New languages may expose missing taxonomy or UD coverage. They remain
  explicitly unclassified until the controlled registry is extended.
- A later learning-target registry and database migration are required before
  the app can aggregate these classifications longitudinally.
