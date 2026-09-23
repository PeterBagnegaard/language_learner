# ADR 0022: Hybrid evidence episodes own adjudication

Date: 2026-09-21

## Status

Accepted. ADR 0023 later changed the default/publication status, not these
evidence and adjudication boundaries.

## Context

The first `hybrid_audio_text_v1` runs produced duplicate and contradictory
findings. Audio and transcript candidates for the same learner passage could be
judged as separate findings, and only one copy might receive acoustic
verification. A judge also received preceding transcript context without an
application-enforced rule preventing findings from being anchored to that
context.

## Decision

The hybrid evaluator groups discovery candidates into application-owned evidence
episodes using learner source-turn identity. Audio extraction overlap does not
establish ownership. Each episode contains all audio and transcript hypotheses
for its learner passage and is adjudicated independently with bounded
concurrency.

The provider may return evidence only for the active episode. Structured-output
IDs and runtime validation enforce that boundary. Preceding conversation remains
context-only, and reassessment receives the same causal transcript scope.

An episode produces at most one canonical utterance finding before acoustic
verification. That finding may contain several independently classified
annotations. Candidate duplicates are consolidated by controlled phenomenon and
affected locus. Material audio/transcript disagreement makes the canonical
finding audio-dependent even if a provider copy omitted that flag. Acoustic
verification and reassessment therefore apply consistently to the passage.

The adjudication concurrency limit is configurable and snapshotted. Diagnostics
are attached to their episode rather than collected through shared mutable
request state.

Final application adjudication is annotation-specific. Written-surface checks,
acoustic support, unresolved uncertainty, and target-language validation produce
an explicit accepted, rejected, or uncertain decision for each annotation. The
finding-level disposition summarizes those decisions; it cannot promote a
sibling annotation merely because one annotation has acoustic support. These
annotation decisions are persisted beside the classifications so later learner
pattern measurement can use only accepted evidence.

Diagnostic reruns may explicitly replay a completed hybrid run's persisted
machine transcript and discovery candidates. The API resolves the artifact by
session-local evaluation version, verifies that its snapshotted turn/media
identity still matches current retained evidence, hashes the discovery
configuration, and embeds the immutable artifact in the durable job payload.
The worker validates the evidence identity again before use. Replay skips only
transcription and discovery; episode construction, adjudication, acoustic
verification, deterministic validation, and selection execute using the new
code. Replay provenance is visible in the stage trace and cannot publish a
learner review.

## Consequences

- Duplicate candidates cannot independently bypass verification.
- Interacting issues within one passage remain together while their annotations
  continue to create atomic learning observations.
- Earlier context cannot become a new finding in a later episode.
- The hybrid response contract and output budget can be smaller because detailed
  teaching remains available through the post-task tutor.
- This ADR originally left hybrid diagnostic-only; ADR 0023 later made it the
  experimental learner-review default while excluding it from progress measurement.
- Old and repaired adjudication can be compared on identical saved evidence
  without another transcription or discovery call.
