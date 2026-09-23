# ADR 0014: Utterance findings and representative human review

- Status: accepted
- Date: 2026-09-13

## Context

The first evaluator contract treated each model proposal as one learning issue
with one classification and one expected form. Real learner utterances often
contain interacting grammatical, lexical, pragmatic, and fluency phenomena.
Forcing those into atomic correction proposals produced misleading partial
sentences, such as a word-order-only repair being presented as acceptable
German.

Aggregate golden-dataset scoring is also premature. Detection spans can differ,
several classifications can be defensible, and pedagogical usefulness depends
on learner preferences and the later review experience.

## Decision

The evaluation evidence unit is an utterance-level finding. A finding owns its
utterance, inferred intended meaning, evidence, assessment, confidence,
disposition, and recommendation metadata. It contains one or more independently
reviewable linguistic annotations. Each annotation selects a controlled
cross-language phenomenon and may contain an internal repair hypothesis.

Repair hypotheses support classification and targeted audio verification. They
are not canonical learner-facing corrections. Complete corrections, natural
alternatives, and explanations belong to a later pedagogical review flow.

Human feedback may target either a finding or one annotation. A particular
evaluation version can be marked reviewed and optionally representative. These
representative reviewed conversations form a small manual regression set; they
do not imply an aggregate quality score.

The existing golden fixtures and runner remain available but are sidelined
until stable task-specific metrics are justified. Reviewed conversations may be
promoted into future fixtures without making human feedback evaluation truth.

For an additive transition, the existing `evaluation_proposals` table stores
the finding envelope while `evaluation_proposal_annotations` stores its
annotations. Historical evaluation versions remain readable with their former
single-classification projection.

## Consequences

- One spoken utterance can represent several related phenomena without being
  split into artificial findings.
- Detection and classification no longer require a learner-facing expected
  sentence.
- The inspector can distinguish false-positive findings from incorrect category
  assignments.
- Later pedagogical generation needs its own grounded and versioned contract.
- Automated quality measurement is deferred, so representative cases require
  deliberate periodic human review.
