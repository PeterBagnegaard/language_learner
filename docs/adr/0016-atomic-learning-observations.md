# ADR 0016: Atomic learning observations from utterance annotations

- Status: accepted
- Date: 2026-09-16

## Context

An evaluator finding represents one learner utterance and may contain several
independent linguistic annotations. Persisting only the finding's first
classification as its learning observation loses evidence for the remaining
phenomena and makes longitudinal progress measurement incomplete.

## Decision

Keep the utterance finding as the evidence, context, and adjudication container.
After a finding is accepted, persist one LearningObservation for every accepted
annotation. Each observation references both the source finding and source
annotation and carries that annotation's classification, repair hypothesis,
explanation, and confidence.

Recommendation ranking operates on atomic observations and selects at most four.
The containing finding remains available to reconstruct the conversation and to
support an interactive learner explanation.

## Consequences

- Every independently classified phenomenon contributes separately to learner
  progress and pattern aggregation.
- Several observations may share one utterance evidence span without duplicating
  evaluator findings.
- Observation-type persistence includes pragmatic and discourse categories;
  the controlled phenomenon taxonomy remains the authoritative measurement key.
- Legacy observations without a source-annotation reference remain readable but
  new observations always record that reference.
