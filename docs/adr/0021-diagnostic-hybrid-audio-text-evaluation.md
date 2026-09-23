# ADR 0021: Diagnostic hybrid audio and transcript evaluation

Date: 2026-09-20

## Status

Accepted, with its publication restriction superseded by ADR 0023.

## Context

The transcript-first evaluator can miss mistakes that transcription normalises,
while the Realtime audio experiment can hear those details but also over-report
ordinary reductions, language switching, and uncertain wording. Neither source
is sufficient ground truth. The existing `SessionEvaluationStrategy` boundary
allows another evaluator without changing session, persistence, or client
ownership.

## Decision

Add `hybrid_audio_text_v1` as a diagnostic-only strategy while retaining
`transcript_first_v1` as the production default and `realtime_audio_v1` as a
selectable baseline.

One immutable evaluation transcript is prepared per run. Text discovery and
blind Realtime audio discovery then inspect every learner evidence window in
parallel. The audio branch receives the active learner audio and preceding
context but not the active transcript, corrections, review labels, or text
branch output. Both branches receive no future conversation context.

Candidate sets are combined by union and passed to a separately configurable
text adjudicator. It determines linguistic acceptability, intent certainty,
controlled classification, and teaching priority without treating acoustic
support as proof of an error. A bounded targeted audio check may resolve an
unsettled spoken form. Deterministic application rules and recommendation
selection remain downstream of provider judgment.

The first implementation requires both discovery branches and all requested
windows to complete. Partial failure fails the diagnostic run visibly. Hybrid
runs cannot publish a learner review or update learner state. A diagnostic-only
transcript override may replace learner-turn wording with reviewed text while
preserving source timing and provenance; it never overwrites stored session or
evaluation transcripts.

The initial text adjudicator is the version-pinned `gpt-5.4-2026-03-05` at
medium reasoning effort. Realtime discovery remains independently configured.
All model identifiers, prompts, evidence identity, policy, limits, and stage
outputs are snapshotted or traced for comparison.

## Consequences

- Audio-only and transcript-only discoveries can each survive to adjudication.
- Transcript normalisation and acoustic ambiguity remain visible rather than
  being silently resolved by one provider.
- The experiment costs more than either baseline, but discovery branches run in
  parallel and adjudication is limited to candidate-bearing windows.
- Reviewed conversations can compare machine and corrected transcript inputs
  without contaminating the blind active-window audio branch.
- Learner-facing publication and measurement eligibility were subsequently
  separated by ADR 0023.
