# ADR 0026: Three-component error-only evaluation

Date: 2026-10-04
Status: Accepted for experimental implementation; default promotion is deferred.

## Decision

Add selectable `simple_audio_text_v1` alongside the existing strategies. Backend
orchestration prepares one machine evaluation transcript and shared learner
windows. Consecutive learner contributions belong to one window, including pauses
and recording fragments, until a tutor contribution begins. Duration/gap limits
are not linguistic boundaries. Keep overlap uncertainty and original timestamps.

Run independent transcript and blind Realtime error detection for each window,
then text-only adjudication. Audio never receives the active transcript or text
candidates. Both branches receive preceding context only. Human corrections and
private intent never enter normal prompts. Two windows may execute concurrently.

All three components exclusively detect/describe errors: no suggested forms,
corrections, taxonomy, confidence scores, priorities, or exercises. Preferred-
language help requests are not errors or vocabulary-gap findings. The audio stage
also records a best-effort verbatim hearing account, including unclear spans.
The adjudicator accounts for every candidate exactly once, combines duplicates,
and returns supported, uncertain, or not_an_error. Uncertain findings remain
visible during development, with reasons and both source readings. Audio reports
never overwrite the transcript. Review tutoring owns corrections and teaching.

## Storage and inspection

Use a versioned, validated `simpleFindings` result separate from legacy classified
proposals/observations. Persist it in the existing evaluation JSON artifact store
(`evaluations.provider_metadata.simpleFindings`), expose a typed API field, and
retain detection candidates and source links. Do not manufacture taxonomy values
or promote uncertain findings to learning observations to fit the old schema.
The existing measurement allowlist already excludes this strategy. Session deletion
and ownership rules cover the artifacts and diagnostic traces.

Persist exact stage instructions/context/schema, raw and parsed provider outputs,
attempts, duration and available usage. Audio diagnostics retain source/crop/format
and submitted PCM hash, never raw bytes or credentials. Inspection supports window
playback. No word-level timestamps are requested by the three evaluators; existing
transcription alignment remains an infrastructure detail.

A diagnostic replay reuses saved machine transcript and both detector outputs,
rerunning only adjudication. Validate source session/version/strategy, completion,
retained turn/media identity, complete window coverage, and a canonical hash of
session input (including context). Replay never publishes. Trace failures and
reject partial runs; distinguish empty inspection from unavailable evidence.

## Consequences and limits

- Legacy strategies and the current hybrid default remain unchanged. Select the
  new strategy in the inspector or configure `EVALUATION_STRATEGY=simple_audio_text_v1`
  for new learner sessions. Diagnostic findings remain inspectable without changing
  the current published review.
- This strategy intentionally suspends classification and recommendation caps.
  All supported/uncertain findings are shown during development. It does not update
  progress, create mastery signals, or schedule review items.
- No fourth verification stage or reassessment loop exists. A text-only adjudicator
  cannot independently settle acoustic disagreement; uncertainty must stay visible.
- Historical tutor text can exceed the actually played speech. Playback metadata
  is retained in evidence and uncertainty is surfaced; the new evaluator does not
  reconstruct missing historical word alignment. Source turn boundaries are only
  as accurate as recording metadata.
- Missing/clipped learner audio fails the run rather than becoming an empty audio
  inspection. Long windows are never silently truncated or split; provider limits
  fail visibly. Exact per-word seeking and comprehensive pronunciation scoring are
  outside scope.
- Model linguistic quality remains unproven. Existing human reviews are incomplete
  qualitative references and include judgments revised by the reviewed manifest.

## Amendment — 2026-10-07

User approved the minimal audio-only experiment for continued use. The Realtime
stage now receives only learner audio, one sentence of instructions, and the
existing tool schema; no preceding transcript, task, or learner text context is
sent. Transcript detection and adjudication retain their context. Prompt revision
is `simple-errors-v3`. Provider request traces omit the unsent context explicitly.

Audio output may contain German explanations or corrections. The adjudicator may
include useful corrections in its existing finding description, while writing
learner-facing explanations in `learner.primaryLanguage`. Quoted evidence and
corrected target-language examples remain in the target language. Corrections are
optional and must not imply certainty for uncertain findings. Transcript detection
remains error-only. These decisions supersede the all-stage no-corrections and
both-branches-context rules above; schemas, classification exclusion, uncertainty,
and publication/progress boundaries are unchanged. The one-sample experiment does
not establish linguistic reliability.

Default promotion was subsequently approved on 2026-10-08; ADR 0027 supersedes the
initial default-promotion deferral above.

## Amendment — 2026-10-08: simplified detector contracts

Prompt revision `simple-errors-v6` returns only `errors` from transcript detection,
and `errors` plus `heardText` from audio detection. Each error contains only
`evidence` and `description`, limited to 500 characters each. Detector status,
note, and uncertainty fields are removed. The adjudicator retains its decisions
and uncertainty explanations. Historical findings remain readable with their
original bounds and optional candidate uncertainty; replay accepts old detector
artifacts without rewriting stored traces.

Model conversation context omits application window metadata. Consecutive turns
from the same speaker are joined with spaces, and interrupted tutor turns retain
the recorded transcript with `timingUncertain: true`. This supplies useful context
but does not establish that every generated word was played. Source IDs and
timing remain in application evidence and trace envelopes for inspection.

Realtime uses `note_errors`, with the session task's target language rendered as
a language name in the user-requested prompt. It still receives no conversation
text. The empty diagnostic `conversationTextItems` field and generated `$schema`
dialect declarations are omitted from outgoing provider request schemas.

## Amendment — 2026-10-08: learning opportunities and corrections

User-approved revision `simple-errors-v7` adds `suggested_correction` (max 500) to
both detectors and passes those corrections to adjudication. Empty correction
strings are permitted when no correction can be proposed. Adjudication returns
`learning_opportunities`, each with `error`, `suggested_correction`, `status`, and
`reason`; the previous candidateIds field is removed. Candidate inputs omit IDs.
The requested instructions are localized with the learner's language names; the
user clarified that errors **outside** the target language should be ignored.

Without output source IDs, exact candidate-coverage validation and per-opportunity
source links are no longer possible. Do not infer links by text matching or assign
all candidates to every opportunity. Retain detector inputs/outputs and proposed
corrections in window traces, and attach final opportunities to their source window.
Historical findings keep their existing links. The storage/API compatibility model
still uses simpleFindings/evidence/description, mapping error to evidence and
suggested_correction to description; new candidateIds/candidates arrays are empty.
Exact model request/response logs use the new names. Learner UI renders error prose
and correction rather than presenting the error description as a verbatim quote.

Interrupted tutor text continues to use the retained transcript, with timing
uncertainty, for new transcript and adjudicator inputs. Historical logs are not
rewritten. No new model calls were made for this contract change.

## Amendment — 2026-10-08: pre-test context and instructions

Retain tutor turns that began before the active learner window even when playback
overlaps its start; mark that context timingUncertain. Retained transcript text
is context, not proof that every word was heard. The simple Realtime provider now
requests 2,400 output tokens through a per-session adapter option and logs the
budget. Existing strategy defaults are unchanged. Prompt revision 8 explicitly
retains uncertain opportunities and separates the preferred language for
explanations from the target language for corrected examples.
