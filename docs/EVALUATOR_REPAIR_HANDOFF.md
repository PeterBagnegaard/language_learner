# Handoff to Sol: repair the existing evaluators before choosing a successor

Date: 2026-09-19

Status: implemented on 2026-09-19; reviewed comparison pending

## Objective and stopping point

Repair `transcript_first_v1` and the diagnostic `realtime_audio_v1` so their
results are interpretable, evidence-grounded, and safe to compare. Preserve both
strategies. After implementation and checks, stop for a reviewed comparison.
Do **not** implement the proposed hybrid evaluator or select a new production
default as part of this work.

Read `AGENTS.md`, `PRODUCT.md`, and `ARCHITECTURE.md` in full first. Also read
`docs/PHASE3_EVALUATION.md` and the relevant ADRs, especially 0012–0016 and 0019.
The specifications remain authoritative; this handoff is a bounded repair plan,
not a replacement architecture. Record material decisions in an ADR and update
affected specification passages explicitly rather than allowing contradictions.

Preserve unrelated working-tree changes. No database resets, audio deletion,
historical-result overwrites, blanket backlog processing, or changes to the live
roleplay transport. No new microservices or client-side evaluation logic.

## Baseline evidence to preserve

The September 19 investigation read stored results, provider-event diagnostics,
and code. These examples are regression cases, not a fully adjudicated dataset.
Acoustic interpretations have not been independently established by listening.

| Session / version                             | Observed result                                                                                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `b819c026-4067-484a-8dfd-bd643b779f54`, v3    | Realtime Mini: 15 learner turns, 27 responses, 11 raw candidates; approximately 54 seconds of processing. Several descriptions concern acceptable fragments, written-only properties, or contradict themselves.                      |
| Same session, v4                              | Transcript-first: 2 proposals, 0 observations; approximately 155 seconds, including 142 seconds in proposal generation plus coverage audit. Both proposals have confirmed acoustic verification but remain linguistically uncertain. |
| `3cde220a-408b-4302-aa42-5a827dabb59d`, v3–v6 | Realtime results vary from flagging correct utterances to missing explicit vocabulary assistance. Prompt/schema changes mean these are not controlled model comparisons.                                                             |

The recorded models were `gpt-transcribe`, `gpt-5.4-mini`,
`gpt-audio-1.5`, and `gpt-realtime-2.1-mini`. Changing the coding agent's model
does not change those application models.

Keep existing model defaults for the first repaired runs. Do not combine model
upgrades, new transcription algorithms, and pipeline repairs into one experiment.

## 1. Make realtime instructions and completion handling correct

Primary file: `apps/worker/src/openai-realtime-evaluation.provider.ts`.

### Effective instructions

`requestResponse()` supplies short per-response `instructions`, overriding the
detailed session instructions. Fix every path: ordinary inspection, recovery,
turn completion, and final completion.

Use one instruction-composition function. Either omit response instructions
and supply the work-item directive separately, or consistently compose the full
base instructions, applicable policy, overlay, and response-specific directive.
Prefer the smallest clear implementation. Snapshot what was actually sent, not
just the base prompt. Do not concatenate policy requirements for fields that the
discovery tool cannot return, such as `recommendedForReview` or classifications.

Retain the narrow discovery contract: describe probable learner problems or
explicit language-knowledge gaps; no corrections, taxonomy assignment, success
records, or automatic promotion to observations. Legitimate zero-findings output
must be easy to produce.

Official semantics, verified September 19:
[response.create](https://developers.openai.com/api/docs/api-reference/realtime-client-events/response/create)
overrides session inference configuration when response-level fields are set.
Consult current official documentation before changing provider payloads.

### Completion, identity, and partial failure

- Correlate collected events and tool calls with the requested response ID; do
  not complete an operation on an unrelated `response.done`.
- Validate completion IDs, actual accepted finding counts, and final coverage.
  A completion tool alone does not prove that all findings were valid.
- Do not silently overwrite a model-supplied wrong turn ID with the active ID
  and accept the finding. Reject/quarantine it and allow a bounded correction,
  or remove the redundant model-supplied ID and explicitly bind a request to its
  application-owned work item. Test the chosen contract.
- Malformed calls, unsupported tools, and unexpected prose must be visible.
  Recover with a bounded retry where safe; otherwise mark the affected work or
  run incomplete/failed. Never present dropped output as a clean zero-result run.
- Deduplicate retried calls/findings and close sockets on success, timeout,
  cancellation, and error. No unbounded repair loops.
- Keep final completion evidence required by ADR 0019. Reducing redundant
  completion round trips is secondary; do not redesign the protocol before
  correctness is tested. Report response counts so this can be evaluated later.

Tests must inspect outgoing requests and simulated provider events, including
interleaved responses, duplicate events, wrong IDs, malformed arguments, text
output, missing completion, and legitimate empty results. No paid API needed.

## 2. Stop confusing acoustic evidence with linguistic acceptance

Primary files:

- `packages/backend/src/evaluation/evaluation.ts`
- `packages/backend/src/evaluation/transcript-first-strategy.ts`
- `apps/worker/src/openai-evaluation.providers.ts`
- Associated schemas, persistence, and tests.

Do not simply move the audio-verification branch above `assessment ===
'uncertain'`. Audio confirmation establishes a spoken form, not that the form
was wrong or that the learner intended a different meaning.

Represent these distinctions explicitly with the smallest domain change needed:

1. Acoustic support: supported, contradicted, or unresolved.
2. Linguistic assessment: issue, acceptable variant, or unresolved.
3. Intent/context uncertainty where relevant.
4. Classification uncertainty, separate from existence of an issue.
5. Recommendation priority, separate from all of the above.

Retain the original proposal and verification. Record which uncertainty the
verification resolved and which remains. If the linguistic assessment was
conditional on disputed speech, perform a bounded targeted reassessment using
the existing text provider and the new evidence. Do not add a universal new
discovery pass or new model. Persist this reassessment within the existing
diagnostic stages. An explicitly confirmed conditional linguistic assessment may
be resolved deterministically only when its stated acoustic condition is met.
Ambiguous legacy results must not be automatically upgraded.

Evaluate support per annotation when an utterance contains multiple issues.
Verification of one annotation's surface form must not confirm all annotations;
uncertainty about a verb ending must not automatically erase an independently
supported word-order issue. Preserve utterance-level grouping and atomic
observations. Document any necessary schema migration.

### Repair the existing audio verifier

- Its initial evidence extraction should not receive the disputed learner
  transcript, proposed error, or proposed correction. Supply languages and only
  necessary preceding context. Keep hypothesis-aware forced-choice inspection
  separate and label it honestly.
- Do not accept a form just because it occurs somewhere among speculative
  alternatives or as a substring of an unrelated phrase.
- Interpret the final produced form and self-repair, not merely the presence of
  an abandoned form. Preserve conflicts rather than overwriting them because a
  model reports a larger confidence number.
- Treat forced choice as acoustic evidence; allow neither/uncertain. Do not call
  it proof of grammatical error. Model confidence is not a calibrated probability.
- Make unavailable audio, provider failure, and unclear speech distinguishable.

Required deterministic tests:

- Uncertain transcription becomes supported; an independently justified syntax
  issue can become accepted after reassessment.
- Clearly heard `Milch` does not by itself prove a vocabulary mistake.
- Audio supports an acceptable final repair: no error for the abandoned form.
- Unresolved intended meaning remains uncertain despite clear audio.
- Two annotations, only one supported: only that one becomes an observation.
- Missing audio does not create pronunciation evidence or silently pass required
  verification. Existing valid text-only analysis still works where appropriate.

## 3. Repair evidence boundaries without rewriting the recording system

Primary files: both strategies, `audio-evidence.ts`, and transcription/evidence
helpers in `openai-evaluation.providers.ts`.

Recorded/VAD turns are not guaranteed to be complete linguistic utterances.
Introduce a small shared backend evidence-window helper; do not rewrite stored
turns or create an LLM segmentation pipeline.

- Group obvious adjacent learner continuations into an evaluation window while
  retaining each original turn ID, transcript segment, and source interval.
  Use conservative, documented, language-independent rules and bounded windows.
- Preserve natural pauses and self-repair. Handle overlapping intervals without
  repeating the same audio. Do not join unrelated responses across substantive
  tutor questions merely because their text appears to fit.
- If an interruption makes grouping ambiguous, retain a boundary-uncertainty
  marker and avoid asserting a standalone fragment error. Do not invent a
  complete sentence or silently repair the transcript.
- Make grouped evidence legal in grounding/validation and seek playback to the
  actual source interval. Do not clamp a multi-turn finding into a single turn
  and claim that it is correctly anchored.
- Track file-relative versus session-relative times and existing offset quality.
  Realtime function-call arrival time remains diagnostic only.
- Keep `gpt-transcribe` and the current transcription mechanism for this repair
  round. Explicitly label estimated alignment; defer wholesale per-utterance
  retranscription, forced alignment, and automatic VAD offset calibration.

For realtime discovery, enforce chronological evidence access: no future tutor
responses, later task events, final task outcome, or unrevealed assets in the
active packet. A tutor message starting before a learner interruption is not
necessarily wholly available at that moment. Truncate only with supported
boundaries; otherwise omit/mark uncertain rather than inventing a partial text.
Padding must not silently expose later learner speech outside the declared window.
The learner's continuation within the same bounded utterance can be inspected
after that utterance finishes.

The existing full-file transcription may itself have used later speech. Disclose
that limitation; do not claim strict causal transcription. Likewise, the
transcript-first strategy currently uses whole-session/adjacent-turn context.
Record that difference in comparisons. Do not secretly introduce a new
prefix-only text-analysis architecture in this repair round.

Test `Das` + `ist zu viel`, a successful multi-fragment repair, an incomplete
interrupted utterance, two distinct answers separated by a tutor question,
overlapping turns, signed track offsets, clipped boundaries, and absent audio.

## 4. Tighten the existing prompts, not the entire pipeline

After mechanical fixes, make focused clarifications in the current prompts:

- Being understood and completing a task do not establish correct language.
- Natural spoken ellipsis is not automatically a missing-verb/article error.
- Another possible phrasing is not proof that the original was wrong.
- An L1 vocabulary-help request is possible knowledge-gap evidence, not
  automatically a fluency/comprehension error. L1 use is permitted.
- Written capitalization, punctuation, and spelling are not acoustic findings.
- Task objectives suggest context, but do not uniquely determine learner intent.
- Detection and teaching priority stay separate. Do not manufacture a quota of
  findings to reach two to four recommendations.

Keep the existing contextual scan and coverage audit for the first repaired
comparison. Persist both outputs and a concise explanation of additions,
removals, and downgrades; do not silently discard earlier candidates. Shorten
unnecessarily verbose diagnostics, but do not remove coverage domains or change
the output contract solely to make the benchmark faster.

Add reviewed examples to the test checklist: `kannst du hören mich?`, a natural
`Einmal Eiscreme`, `Eine große Portion bitte`, `Ich möchte gern in bar bezahlen`,
an explicit strawberry translation request, ambiguous milk-order intent, and an
unresolved `dass du kannst die Eiscreme zurück` construction. Do not hard-code
phrase recognizers or treat mocks as proof that a live model catches these.

## 5. Isolate experiments from learner-facing evaluation

Inspect `evaluation.repository.ts`, `evaluation.service.ts`, job payloads,
strategy composition, `run-session.ts`, API evaluation queries, and review UI.

- Persist an immutable run purpose: learner evaluation versus diagnostic
  comparison. Realtime discovery remains diagnostic-only under ADR 0019.
- Snapshot strategy, provider model/settings, policy, prompt/schema versions,
  and evidence identity when creating a run. Workers/retries must honor the
  persisted configuration, not substitute whichever strategy the process
  currently defaults to. Fail visibly if it cannot be honored.
- Diagnostic success/failure must not hide a ready review, change the learner
  session to evaluating/failed, publish an empty review, or update learner state.
- Use explicit publication eligibility and a deterministic current-review
  selection/pointer. Never select an arbitrary highest diagnostic version.
- A diagnostic run without an existing review must not make the session
  review-ready. A legitimate completed learner evaluation with zero accepted
  findings remains publishable: eligibility is not based on observation count.
- Retain run/version access in the inspector. Resolve learner review, review
  tutoring, polling, and overview consistently through the same backend rule.
- Preserve previous published reviews while replacements are pending or fail.
  Prevent older jobs completing late from replacing a newer published result.
- Make version allocation/claiming idempotent and safe against the normal worker
  racing the selected-session runner. Do not rerun transcript-first merely to
  restore a review displaced by an experiment.

Use a minimal additive migration if necessary. Preserve historical versions;
mark existing experimental runs ineligible based on their recorded strategy and
diagnostic metadata. Test concurrent claims, retries, out-of-order completion,
failure, ownership checks, and mixed strategy jobs on one worker.

## 6. Add useful observability and bounded efficiency improvements

For each attempt/provider request, capture:

- Evaluation/session IDs, attempt, stage/substage, evidence-window IDs.
- Actual model, effective settings, prompt/schema revision and hash.
- Request/response IDs, start/end, duration, provider status, retries/timeouts.
- Token usage, including cached/audio/reasoning details when returned; use null
  for unavailable values, never invented zeroes. Cost estimates must name the
  rate assumptions and date.
- Findings emitted/valid/invalid/retained; inspected, skipped, failed windows;
  disposition reasons and coverage-audit changes.

Persist reconstructable effective instructions and bounded content diagnostics
in ownership-protected evaluation traces, not ordinary logs. Never log secrets,
signed URLs, raw audio/base64, unrestricted transcript text, or hidden chain of
thought. Use concise evidence reasons, not requests for private reasoning.
Traces/caches must obey session/account deletion and media retention.

Record queue delay separately from each attempt's processing time. An overnight
retry is not evidence of slow model inference. Include failed/retried calls in
usage accounting and state when exact usage is unavailable.

Safe optimizations after correctness tests:

- Job-scoped, bounded download/decode reuse for the same audio source, disposed
  when the job ends. No indefinite global cache of learner recordings.
- Bounded concurrency for independent transcript-first audio checks, preserving
  deterministic result order and annotation association. Start conservatively
  (for example three checks), with deadlines and rate-limit handling.
- Keep the chronological realtime session sequential for this repair round.
  Out-of-band parallel discovery is a later design experiment.

Do not remove the coverage audit, replace all tooling, add a new cross-run cache
service, or change models to satisfy a latency target. First measure substages.

## 7. Checks, comparison readiness, and delivery

Implement in reviewable increments: instruction/protocol fixes; uncertainty and
verification; evidence windows; diagnostic isolation; instrumentation and safe
performance work. Add regression tests with each change, not only at the end.

Run relevant package tests/typechecks, then workspace checks where practical:

```sh
pnpm --filter @language-learner/backend test
pnpm --filter @language-learner/worker test
pnpm --filter @language-learner/api test
pnpm typecheck
pnpm check
git diff --check
```

Use the repository's formatting tools on changed files only. If API contracts
change, regenerate OpenAPI/client artifacts and test both diagnostic inspector
and learner-review selection. Run database integration tests against an isolated
test database, not by resetting development data. Report failures and unrun
checks honestly; do not ask the user to run privileged Xcode commands merely
because a Git check cannot run.

### Comparison protocol to prepare, not launch automatically

The user's sequence is: implement repairs, then review evaluation results and
decide whether a hybrid is warranted. This document does not authorize a broad
paid experiment or transmission of new users' recordings. Preserve existing
session-specific consent, and confirm the small intended run matrix before
launching new paid comparisons.

Prepare a way to run each existing strategy on selected sessions without
disturbing the published review. Pin the policy, overlay, evidence revision,
transcription artifact where reusable, and actual model settings. If exact
input reuse is unavailable, disclose differences rather than claiming a
controlled comparison. Baseline model changes belong in later separate rows.

Suggested sessions are the two above; add the previously authorized
`73009a5c-4439-4344-bc61-c4400968b173` only if relevant retained evidence exists.
Keep originals and old results. Do not regenerate audio or treat old model
judgments as ground truth.

Prepare a compact results template recording:

- Session/run/model/configuration and evidence/context differences.
- Raw candidates, accepted/uncertain/rejected findings, and incomplete coverage.
- Human-reviewed useful catches, clear false positives, obvious misses, and
  unresolved cases, linked to actual audio/transcript windows.
- Self-repair/context treatment and alignment problems separately from language
  reasoning errors.
- Stage/attempt duration, request counts, usage and estimated cost if known.

Compare raw discovery with raw discovery. Do not compare realtime raw counts
against transcript-first accepted observations as though they measure the same
thing. No aggregate precision/recall claims without reviewed denominators; no
golden-dataset framework is needed. Mock tests establish software behavior,
while listening and reviewed live outputs establish linguistic quality.

### Definition of done

- Effective prompts match traces; incorrect/partial provider output is visible.
- Acoustic confirmation neither gets ignored nor automatically proves an error.
- Fragment/repair windows retain honest identity, chronology, and timing.
- Diagnostic jobs cannot alter a published learner review or learner state.
- Retry behavior and model/configuration identity are reproducible and logged.
- Both original strategies remain selectable; production defaults are unchanged.
- Relevant checks pass, or concrete blockers are reported.
- Update `docs/PHASE3_EVALUATION.md`, relevant ADR/specification passages and
  operating instructions to reflect actual behavior. Provide a handoff summary
  with changed files, checks, remaining limitations, and comparison commands.

Stop here. Do not build the hybrid, realtime enrichment/promotion, a new learner
UI, a mastery algorithm, or comprehensive pronunciation scoring. Let the user
review the repaired results before choosing the next architecture.
