# ADR 0015: Contextual scan and coverage audit for evaluation findings

- Status: accepted
- Date: 2026-09-16

## Context

A single-pass evaluator sometimes stopped after finding one valid issue in an
utterance, leaving other independent phenomena unclassified. It also judged
some learner sentences only for standalone grammaticality even when the
sentence performed the wrong communicative act in the task context.

These omissions undermine the main purpose of controlled classification:
measuring learner change within stable, cross-language phenomenon types. For
example, a question may contain both a nominal-form issue and a word-order
issue, while a grammatical possession statement may be pragmatically
unsuitable when the learner is trying to place an order.

## Decision

The transcript-first evaluator uses two schema-constrained proposal passes:

1. A contextual scan reviews every learner utterance with its adjacent turns,
   task objective, roles, and session events. It may classify an otherwise
   grammatical utterance under `pragmatics.communicative_function` when the
   supported intended act and expressed act differ materially.
2. A coverage audit receives the complete evidence and draft findings. It
   returns a complete replacement finding set after checking lexical,
   morphosyntactic, syntactic, pragmatic, discourse, fluency, and comprehension
   mechanisms independently and merging duplicates by utterance evidence.

Both pass outputs are stored in the proposal-generation diagnostic trace. Only
the audited result crosses the provider boundary into audio verification,
deterministic adjudication, persistence, and recommendation selection.

The audit remains conservative. It must not turn merely less-preferred but
contextually adequate language into an error. Audio verification remains
selective and is not required for text-supported contextual judgments.

## Consequences

- Contextual appropriateness becomes explicit evaluation evidence rather than
  an incidental wording preference.
- One utterance can contribute evidence to every independently supported
  phenomenon needed for later learner-progress measurement.
- Developers can distinguish failures in initial detection from failures in
  coverage auditing through the existing stage trace.
- Proposal generation makes a second model request, increasing evaluation
  latency and cost.
- Model output remains probabilistic; human-reviewed representative
  conversations are still required for quality assessment.
