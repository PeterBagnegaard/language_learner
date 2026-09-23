# Handoff to Sol: diagnostic hybrid evaluator

Date: 2026-09-20
Status: implemented; provider-backed comparison pending explicit run approval

## Objective and stopping point

Finish the bounded evidence-handling repairs below, then implement a selectable
`hybrid_audio_text_v1` experiment. Combine independent Realtime audio discovery
and transcript discovery with evidence-grounded linguistic adjudication. Preserve
`transcript_first_v1` and `realtime_audio_v1`; do not change the production default.

Stop after automated verification and an inspectable diagnostic comparison, where
provider execution is authorized. Do not publish hybrid results, update learner
patterns, or start a further redesign without review. Report failed or incomplete
experiments honestly; a successful job is not proof of evaluator quality.

Read PRODUCT.md and ARCHITECTURE.md in full, AGENTS.md, docs/PHASE3_EVALUATION.md,
docs/EVALUATOR_REPAIR_HANDOFF.md, and ADRs 0019–0020 before implementation.
Preserve unrelated work. No resets, historical-result overwrites, audio deletion,
blanket backlog processing, new services, or live-roleplay transport changes.

## 1. Confirmed product decisions

The user explicitly approved all three on 2026-09-20:

1. Conversational language is the standard. Normal reductions, fragments,
   repetitions and language switching are not automatically errors. German
   `in bar bezahlen` is acceptable; `möcht` is not automatically an error.
2. Detection and teaching priority are separate. Supported grammar issues can
   remain evidence even when phrasing, vocabulary and intelligibility rank higher
   for this learner. Do not implement a comprehensive correction catalogue or
   manufacture errors to reach a recommendation quota.
3. Hybrid is an experiment first. Retain both baselines, compare on the two
   reviewed conversations, and require review before changing defaults.

Distinguish what was heard, linguistic acceptability, inferred intent, confidence
and teaching priority. Task deviation does not by itself establish a language
error. Tutor failures are not learner errors. Language switching alone does not
establish a vocabulary gap; an explicit help request can.

Classification continues to use controlled cross-language phenomena. One
utterance may have multiple annotations; accepted annotations remain the atomic
measurement units. Keep uncertain annotations separate from supported ones. Do
not infer mastery from absence of findings or implement new proficiency scoring.

## 2. Reviewed reference material and baseline evidence

Read both RTF files in corrected_transcripts in full. On macOS use
`textutil -convert txt -stdout <path>`; preserve the originals.

| Session                              | Transcript-first baseline                | Realtime baseline                    |
| ------------------------------------ | ---------------------------------------- | ------------------------------------ |
| 3cde220a-408b-4302-aa42-5a827dabb59d | v8: 2 accepted, about 83 s               | v10: 4 raw opportunities, about 16 s |
| b819c026-4067-484a-8dfd-bd643b779f54 | v5: 1 accepted, 1 uncertain, about 154 s | v8: 22 raw opportunities, about 33 s |

These are historical observations, not performance targets. Raw opportunities
are not equivalent to accepted findings. The runs used different newly generated
transcripts, so they are not a controlled modality comparison.

Create small versioned reviewed-case fixtures, not a new golden scoring framework.
Separate human-corrected wording, author-supplied intention, proposed linguistic
judgments, disagreement/uncertainty, and tutor/playback notes. Preserve provenance.
Match cases to source turn IDs and approximate spans, not exact timestamps or
model-invented proposal keys. Missing human annotation does not mean no error.

Required cases:

- 3cde, 0:23: strawberry help is a vocabulary gap, not an English-language error.
- 3cde, 0:42: `You didn't translate it` is justified conversation repair. Both
  baselines falsely flag it; the transcript coverage audit introduced that error.
- 3cde, 0:50: `Erdbeer` is a possible low-priority incomplete form, with mumbling
  uncertainty. Realtime found it; transcript-first did not.
- 3cde, 1:02: reference `Ein große Portion`; both machine transcripts normalise
  to `Eine große Portion`. Neither detector found the missing ending.
- 3cde, 1:31: `in bar bezahlen` is acceptable, despite the original annotation's
  tentative concern. Record the reviewed disagreement rather than edit the RTF.
- b819, 0:03: Danish setup questions are not German word-order errors. One
  transcription hallucinated partly German wording; realtime penalised Danish.
- b819, 0:12: reference `eine kalt Milch`; transcription repairs the adjective.
  The learner later confirmed searching for the word for ice cream. That private
  intention supports our review, but is not ordinary evaluator input.
- b819, 0:35 and 0:58: preserve `möcht`; do not require an error for ordinary
  reduction. Realtime's claims of `muss` conflict with the reviewed wording.
- b819, 0:58: `großte, großeste ... du hast`; transcription repairs the superlative
  and inserts relative `die`. Realtime partially finds the superlative, but its
  claim of a missing linking verb is not the correct relative-clause analysis.
- b819, 1:20: budget explanation spans several stored turns. Do not flag the
  isolated tail `aber nur drei Euro` as a missing-subject error.
- b819, 1:52–2:12: `gemacht`, not `gemerkt`; struggles include word order and a
  missing verb after `zurück`. Do not require a single canonical correction or
  suppress all syntax evidence because one word or intended repair is uncertain.
- b819, 2:33: Spanish `vale` is not itself a language mistake.
- Accept natural fragments such as `Einmal Eiscreme` and `Wie viel kleiner?`.

Reference judgments need not be infallible or exhaustive. Do not tune prompts
with these exact answers or count agreement with every annotation as success.

## 3. Finish bounded correctness repairs first

Add regression tests before or alongside each repair.

### Evidence windows and context

- Inspect packages/backend/src/evaluation/evidence-window.ts and the worker audio
  slicing path. A previous window's end must not silently move the next slice
  start past its own evidence start. Permit shared context audio with explicit
  focus spans; deduplicate findings, not source samples.
- Preserve track offset provenance, actual extracted bounds and clipping/overlap
  uncertainty. A 12-second grouping limit must not imply linguistic completion.
  Long contributions can use overlapping windows with continued-utterance links.
- Group/contextualise fragments without rewriting stored turns. Do not introduce
  automatic VAD calibration or an LLM segmentation service.
- Supply only preceding context plus the active learner window to all branches
  and judges. Use application-owned event timing; validate provider timestamps.
  Never leak future turns through full-session summaries or cached payloads.
- Distinguish tutor-generated text from playback evidence. For interrupted or
  otherwise uncertain tutor output, label unverified text; never claim a precise
  audible word boundary from duration alone. Do not assume all generated words
  were heard. Defer any broader playback repair to a separate task.

### Acoustic verification

In apps/worker/src/openai-evaluation.providers.ts, speculative alternative
transcriptions must not count as positive acoustic support. Primary extraction,
alternatives, and hypothesis-aware forced choice are distinct evidence. Retain
contradictions explicitly; a numerical confidence threshold alone must not erase
conflicting blind evidence. Audio support never implies linguistic acceptance.

### Retries and protocol diagnostics

- Replace order-sensitive JSON.stringify snapshot equality in
  apps/worker/src/evaluation.repository.ts with structural/canonical comparison.
  Test JSONB key reordering as equal and genuinely changed snapshots as unequal.
- Diagnose actual unexpected output item types/content kinds, not simply every
  non-function-call item as prose. Do not request or log hidden reasoning.
- Retain bounded partial traces, request IDs, usage and window completion on
  failure. No failed window may appear as a clean zero-finding result.
- Preserve response correlation, schema validation, idempotency, lease ownership,
  cancellation, bounded retries and socket cleanup. Prevent ignored output or
  earlier evaluator findings from contaminating later window inference.

## 4. Hybrid architecture and contracts

Use the existing SessionEvaluationStrategy boundary and the composition root in
apps/worker/src/evaluation-strategy.ts. Reuse media access, persistence,
classification and worker infrastructure. Provider types stay in adapters.

Conceptual flow:

```text
versioned session evidence + shared transcript artifact
             |                         |
     audio discovery             text discovery
             +------------+------------+
                          |
                merge candidate evidence
                          |
                linguistic adjudication
                          |
          bounded acoustic check if unresolved
                          |
             final validation / classification
                          |
             recommendation selection + traces
```

### Shared evidence preparation

Snapshot/hash the source media identity, timeline, windowing revision, transcript
artifact, context policy, prompts, models, run policy, concurrency and limits.
Reuse a single immutable machine transcript artifact for paired comparisons;
do not silently re-transcribe each strategy. Historical results stay unchanged.

Allow a diagnostic-only corrected-transcript input with explicit provenance.
Parse only speaker/time/utterance content, never bracketed annotations or private
intent explanations. Keep this override out of ordinary learner requests. Do not
overwrite live or persisted learner transcripts with reference text.

### Audio discovery

Inspect all eligible learner windows, not just transcript-selected candidates.
Initial hybrid discovery receives learner audio, preceding context and available
task evidence, but NOT the active learner window's machine/corrected transcript,
correction hypotheses, review labels or the text branch's proposals.

Return bounded structured data: evidence/window identity (application-bound),
relevant heard wording including repairs, acoustic uncertainty, and probable
opportunity descriptions. Legitimate empty results must be possible. Do not
require a complete new transcript, corrections, taxonomy or teaching advice.
An audio model's wording is another hypothesis, not automatic ground truth.

Use isolated window inference with configurable bounded concurrency (start at
2). Each request receives explicit preceding context, never another window's
evaluation outputs. Separate sessions are acceptable initially; reuse transport
only if isolation is demonstrably preserved. Sequential execution may be used as
a documented diagnostic fallback, not a reason to omit context/coverage checks.

### Text discovery

Scan every learner contribution with preceding context and the shared transcript.
Warn explicitly that transcripts can normalise mistakes. Return the same narrow
candidate shape, with source provenance; do not use dense taxonomy fields or
mandatory repairs at discovery. Do not run the existing expensive replacement
coverage audit inside the hybrid. Preserve that baseline's selectable behaviour.

Run branches concurrently once their required evidence is ready. Keep prior
context source and truncation policy explicit and identical where practicable.

### Merge and linguistic adjudication

Take the union, not intersection, of candidate sets. Group overlapping evidence
without merging distinct phenomena or losing branch-specific hypotheses. Use
stable source IDs and span overlap; function-call arrival time is not evidence.

Provide a separately configurable stronger text adjudicator with bounded groups
of candidates and their permitted context. Return concise evidence-based reasons,
not private reasoning. It must distinguish acoustic support, issue existence,
intent certainty, classification certainty and recommendation priority.

Reject normal conversational variants and unsupported intent assumptions. Accept
individual supported annotations even if another annotation in that utterance
remains uncertain. Preserve self-repair outcomes separately from persistent
errors. Do not treat failure to follow the scenario as a linguistic error.

The judge may request one bounded targeted acoustic resolution per disputed
window, then one bounded reassessment; use a configurable total run cap. No
recursive debate, unconstrained retries, or automatic promotion after a model
vote. If unresolved, retain uncertainty. Do not require a guessed correction for
an otherwise supported issue. Only validated annotations reach classification and
run-local observation drafts; ranking then applies learner priorities.

### Models and failure behaviour

Keep baseline model configuration unchanged. Add separate hybrid judge model and
reasoning settings, snapshot them, and validate support against current official
documentation before paid execution. Do not silently substitute models. The exact
stronger judge ID is an implementation-time selection to document, not assumed
by this guide. Report it and any access/budget blocker before running if needed.

For this first experiment require both discovery branches and all required
windows to complete. On partial failure, retain traces and fail/incomplete the
run visibly; do not silently fall back to one branch and call it hybrid success.
Respect existing worker leases when adding concurrency; renew/check ownership as
needed, and prevent a stale worker from persisting a second result.

## 5. Persistence, UI and specification changes

- Add hybrid to validated strategy selectors, queued payloads, snapshots, API
  contracts and inspector controls. Backend must enforce diagnostic-only hybrid
  execution even if a client or environment config requests publication.
- Keep diagnostic results out of learner observations, patterns, session status
  and default review selection. Use the existing run-local observation path.
- Extend protected traces for evidence preparation, both discoveries, merge,
  linguistic judgment, acoustic resolution, deterministic validation and ranking.
  Distinguish missing/failed stages from completed empty stages.
- Inspector should show source audio links, machine/reference transcript source,
  heard wording, branch candidates, final disposition and concise reasons. Reuse
  the current inspector; no new learner-facing UI or mobile work is needed.
- Track request counts, per-stage and wall-clock duration, model IDs, usage,
  retries and actual cache usage where available. Do not compare raw discovery
  latency with complete adjudicated evaluation latency as if equivalent.
- Sensitive traces inherit ownership, retention and deletion. Do not put raw
  audio, credentials, signed URLs or unrestricted transcript content in logs.
- Add an ADR and narrowly update PRODUCT.md section 10, ARCHITECTURE.md sections
  10–11, Phase 3 documentation and blueprint. Current experimental wording says
  audio receives its active transcript; distinguish the new blind hybrid branch.
  Scope existing coverage-audit wording to transcript-first rather than deleting
  it. Do not present the hybrid as the new production default.

## 6. Verification and diagnostic comparison

Required automated tests, with fake providers (no paid calls):

- Window overlap/clipping/offsets, fragment continuations and absent media.
- No active transcript, human labels, future context or evaluator self-feedback
  reaches audio discovery. No private intent annotations reach either branch.
- Changed corrected transcript does not change audio-branch current-window input.
- A candidate found by only one branch survives merging; duplicate candidates do
  not produce duplicate observations; distinct annotations remain distinct.
- Conflicting acoustic evidence remains unresolved; supported syntax is not lost
  merely because a separate ending is uncertain.
- Schema failures, wrong references, partial windows, provider failure, bounded
  retries, concurrency, cancellation and lease loss remain observable and safe.
- Snapshot semantic equality, genuine mismatch rejection and diagnostic isolation.
- API/inspector trace rendering for success, empty, failed and uncertain cases.

Verify available scripts, then run relevant package tests/typechecks, integration
checks for changed persistence paths, API generation if contracts change, and
formatting checks on touched files. Run the repository check suite where feasible.
Do not use real model runs as unit tests or claim model quality from mocked tests.

For paid runs, respect explicit audio consent and configured spend boundaries;
no unrelated sessions or blanket queue draining. If this handoff alone is the
only authority available, obtain confirmation before launching new provider runs.
The implementation must be complete/testable without credentials.

When authorized, run on each reviewed session:

1. Hybrid with the shared machine transcript and original audio.
2. Hybrid with corrected utterance-only transcript and identical original audio.

Reuse versioned audio-discovery output between paired runs only when its entire
input/configuration hash is identical; label reuse. Corrected preceding context
can change that hash. Compare to preserved baselines and optionally rerun repaired
baselines only within the authorized experiment budget.

Produce a per-conversation comparison, not a global precision/recall score:
reference moment, baseline detections, both hybrid branches, final judgment,
remaining uncertainty, latency/usage and accepted/rejected/uncertain rationale.
Separate transcript failures from detection and judgment failures. Report
unannotated findings for review, not automatically as false positives.

Do not demand detection of disputed reductions or optional stylistic changes.
Success means recovering supported misses while rejecting known false positives,
with traceable uncertainty. If this does not improve the reviewed examples, stop
and report why; do not keep changing models/prompts until the examples pass.

## 7. Out of scope and final handoff

Track tutor cut-offs and translation delivery separately. A stored hint event is
not proof that the learner heard its content. Do not repair live response
orchestration as part of this evaluator implementation.

Also excluded: a new formal benchmark platform, phoneme/native-accent scoring,
forced alignment research, new learner preference screens, model fine-tuning,
automatic production publication, and changes to account/media retention policy.

Finish with changed files, tests actually run, documented deviations, selected
models and limits, run IDs/results if executed, unresolved quality issues, and
the exact command/UI action for the next diagnostic test. Never mark the whole
experiment complete merely because implementation tests pass.

## Provider documentation

Before altering provider payloads, consult current official documentation and
the OpenAI Docs skill. In particular, verify instruction inheritance, response
correlation, manual audio commits and isolated conversation state:

- https://developers.openai.com/api/docs/guides/realtime-conversations
- https://developers.openai.com/api/docs/guides/realtime-transcription

Prefer the smallest verified provider integration; do not assume a new model or
API field exists solely from an earlier assistant answer.
