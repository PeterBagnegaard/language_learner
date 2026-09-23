# ADR 0023: Hybrid evaluation is the experimental learner-review default

Date: 2026-09-22

## Status

Accepted. Supersedes the publication restriction in ADR 0021 and the final
diagnostic-only consequence in ADR 0022. Their evidence-isolation, causal-context,
episode-ownership, validation, and replay decisions remain in force.

## Context

Representative conversation reviews show that `hybrid_audio_text_v1` is the
most promising available evaluator because it combines blind audio evidence with
the more stable post-session transcript. It has known acoustic-verification,
grouping, and annotation-independence limitations, so its output is not yet a
sound basis for longitudinal learner measurement. Keeping it diagnostic-only,
however, prevents the product review flow from exercising the approach we intend
to improve.

Publication and measurement answer different questions. Publication determines
whether a completed result may be shown in the learner's conversation review.
Measurement determines whether its observations may update durable progress or
pattern estimates. Conflating them would either hide useful reviews or overstate
the reliability of experimental evidence.

## Decision

New sessions enqueue `hybrid_audio_text_v1` with the
`communication_first_v1` policy by default. The resulting run has learner
purpose and is publication-eligible, so successful completion produces the
normal conversation review.

Evaluation runs gain an explicit `measurement_eligible` flag. Default hybrid
runs set it to false. Diagnostic runs also set it to false. Existing hybrid and
diagnostic runs are backfilled as ineligible. Only published learner-purpose
runs using the previously trusted `transcript_first_v1` baseline may currently
be measurement-eligible; new strategies require an explicit allowlist decision.

The selectable `transcript_first_v1` and `realtime_audio_v1` strategies remain
available through configuration and diagnostic reruns. Corrected-transcript
overrides and persisted discovery replay remain diagnostic-only. The hybrid
strategy continues to identify itself as experimental in its snapshot and
provider metadata.

Any future learning-pattern or progress aggregation must join observations to
their evaluation run and require `measurement_eligible = true`. The current MVP
does not promote hybrid observations into longitudinal progress.

## Consequences

- Learners can use the best current conversation-review experience while its
  evidence quality continues to improve.
- Review visibility no longer implies suitability for progress measurement.
- Hybrid failures remain visible and retryable and never publish partial output.
- The higher hybrid latency and provider cost are accepted for now in exchange
  for evaluation quality; bounded parallel adjudication remains in place.
- We must not describe this change as proof that the evaluator is linguistically
  complete or calibrated.
