# Hybrid evaluator reliability and evidence repair — handoff for Sol

Date: 2026-09-21. Status: implemented; bounded comparison completed; awaiting
Astra/user review.

## Objective and boundaries

Implement a focused repair of the existing diagnostic `hybrid_audio_text_v1`.
Retain its episode ownership, parallel adjudication, independent discovery
branches, and strict publication isolation. Improve reliability and evidence
interpretation before introducing another pipeline or changing models.

Read `AGENTS.md`, `PRODUCT.md`, and `ARCHITECTURE.md` in full, then:

- `docs/HYBRID_EVALUATOR_HANDOFF.md`
- `docs/HYBRID_EVALUATOR_REPAIR_HANDOFF.md` (previous round; inspect actual implementation)
- `docs/HYBRID_EVALUATOR_COMPARISON.md`
- `docs/adr/0021-diagnostic-hybrid-audio-text-evaluation.md`
- `docs/adr/0022-hybrid-evidence-episode-ownership.md`
- `tests/reviewed/evaluation/v1/manifest.json` and its source reviewed transcripts

Preserve unrelated work, historical evaluations, both baseline selectors, and
the current production default. Do not publish hybrid observations to learners.
Keep existing models and judge concurrency of three for the comparison. Detailed
corrections and lessons remain on demand in the review tutor; do not add a
mandatory enrichment stage or a benchmark platform.

## Evidence motivating this round

Completed repaired comparisons:

| Session                                | Controlled replay | Fresh hybrid |
| -------------------------------------- | ----------------- | ------------ |
| `3cde220a-408b-4302-aa42-5a827dabb59d` | v15, source v12   | v16          |
| `b819c026-4067-484a-8dfd-bd643b779f54` | v12, source v10   | v13          |

The previous repair removed known same-passage duplicates and the Danish
verification bypass. Fresh adjudication stage times were approximately 29 and
58 seconds. Fresh database lifecycle intervals were approximately 46 and 174
seconds; the latter must not be equated with uninterrupted provider compute
without inspecting attempt history. Controlled replay lifecycle intervals
include the credit outage and are unsuitable latency measurements.

Remaining concrete evidence:

- 3cde v16 accepts both the strawberry translation request and “You didn't
  translate it” as separate retrieval gaps. The latter is a legitimate repair
  after the tutor failed to provide the requested translation.
- b819 v13 leaves the three-euro contribution uncertain for an apparently
  incomplete ending, although the reviewed contribution is connected speech.
- Short morphology remains missed or acoustically uncertain. Broad statements
  that an audio passage “matches” a candidate do not establish a disputed ending
  or omitted word.
- A previous controlled result was rejected as written-only because the repair
  placeholder `dass du ... kannst` has the same letters as `dass du kannst`.
- One fresh audio-discovery attempt returned syntactically valid JSON that
  failed schema validation: missing `issues[2].evidenceDescription` and an
  unexpected key `heardText:null,`. The full original payload was not preserved;
  do not present the inferred shape as a recovered raw response.
- `inspectIsolatedWindow` currently adds all preceding tutor turns, then all
  preceding learner turns. Each list is sorted, but their combined order is not
  chronological.

## 1. Correct the comparison criteria first

Amend the latest quality discussion in `HYBRID_EVALUATOR_COMPARISON.md`:

- `in bar bezahlen` is an accepted variant, not a missed error.
- `möcht` must not automatically be treated as incorrect spoken morphology.
- `vale` is an accepted language switch in the reviewed manifest.
- `Erdbeer` is uncertain/mumbled and low priority, not a required confirmed error.
- `Welche Sort` requires linguistic/acoustic judgment; the reviewed note is not
  a blanket instruction to flag every reduced form.

Keep human judgments, private intent, uncertain hearing, and machine hypotheses
distinct. Human annotations must never enter production prompts or normal
evaluation evidence. Do not revise review labels to make model scores look better.
These conversations support per-moment qualitative comparisons, not precision or
recall claims against complete ground truth.

## 2. Handle invalid Realtime arguments at the affected window

Primary location: `apps/worker/src/openai-realtime-evaluation.provider.ts` and
its tests. Reuse a shared strict parser with the standard discovery path where
appropriate; avoid maintaining two incompatible validation mechanisms.

- Distinguish invalid JSON syntax, schema-invalid arguments, wrong tool/call
  count, provider/transport failure, and timeout in diagnostics.
- On invalid tool arguments, acknowledge the call with a bounded unsuccessful
  tool result when the connection is usable. Do not echo arbitrary arguments.
- Retry that isolated window once on a fresh connection with the same source
  evidence and configuration. Do not rerun successful windows, transcription,
  or text discovery. Do not mutate malformed keys or invent required fields.
- Limit this new retry to the identified output-contract failures. Respect
  existing transport retry/deadline budgets and avoid multiplicative retries.
  Exhausted credit, authentication errors, and lease loss are not schema retries.
- Preserve both attempts' diagnostics. Include window/source IDs, call/response
  IDs when available, attempt, error class, schema paths, duration, and usage.
  Avoid unrestricted learner content in ordinary logs. If raw argument evidence
  is retained, use a bounded protected stage artifact with existing deletion and
  ownership rules; redact secret-bearing fields. Do not require raw payload
  storage to make this repair work.
- If the retry fails, fail visibly with completed-window diagnostics retained.
  Settle or cancel in-flight operations before finalizing failure. Continue to
  prohibit partial hybrid publication.

Tests must cover successful recovery, exhausted retry, syntactically valid but
schema-invalid output, invalid JSON, no retries of successful windows, and no
partial publication. Use mocked responses rather than paid requests for these.

## 3. Supply chronological context and preserve connected speech

Build one ordered sequence of preceding learner and tutor evidence. Use existing
source times and a stable tie-breaker; retain speaker, source IDs, and provenance.
Do not append complete speaker-specific lists. Preserve the causal cutoff and
withhold the active learner transcript from blind audio discovery.

Inspect the three-euro passage in source turns, audio windows, and episode traces.
Determine whether the issue arises from capture fragmentation, window assembly,
context construction, or model judgment before changing grouping. An end of a
stored chunk is not automatically the end of a linguistic contribution.

Reuse the existing continuation/window mechanism. Group adjacent fragments only
when source evidence supports one contribution; do not cross an intervening
completed tutor contribution or make unbounded overlap chains. If continuation
is not available within the permitted causal evidence, record boundary uncertainty
and avoid asserting a missing element from that boundary alone.

Add tests for alternating context order, deterministic timestamp ties, a connected
contribution split across recording turns, an actually incomplete contribution,
and exclusion of future evidence. Keep issue ownership stable and explicit.

## 4. Repair deterministic adjudication at annotation granularity

Primary location: `packages/backend/src/evaluation/evaluation.ts` and tests.

The current punctuation-stripped equality test is insufficient evidence that a
finding is written-only. Optional abbreviated repair hypotheses must not veto
word-order or missing-element findings. Make rejection depend on the issue being
only a written distinction; keep spelling/capitalization-only claims excluded
from spoken evidence. Prefer nullable repairs to placeholder-generated judgments.

Audit both `writtenOnlyDifference` and `observedFormIsAlreadyAcceptable`: a rule
triggered by one annotation must not discard independently supported annotations
in the same finding. Preserve annotation-specific accepted/rejected/uncertain
decisions through persistence and observation generation. A summary disposition
must not promote every annotation just because one has acoustic support.

Likewise, acoustic confirmation does not clear linguistic, intent, or naturalness
uncertainty. Inspect how `remainingUncertaintyReasons` affects acceptance; ensure
the existing bounded linguistic reassessment resolves what it actually can.

Test literal written-only differences, null repairs, ellipsis/placeholders,
multiple independent issues, one acceptable annotation beside a supported issue,
and acoustic support with unresolved linguistic ambiguity. Cover shared changes
with baseline regression tests rather than silently changing their semantics.

## 5. Distinguish new gaps from continued assistance and tutor failures

Use preceding conversational evidence to determine whether the active passage
contains a new learner issue. A direct request for an unknown target-language
word may establish a gap. Repeating a request because the tutor did not answer
does not establish another independent retrieval failure.

Refine the existing hybrid judgment contract/prompt to capture this distinction
and a concise rejection/continuation reason in traces. If a reference to an
earlier help request is needed, validate it against preceding source IDs; it must
not authorize a new finding for that earlier episode. Derive this from source
context so independent episode adjudication can remain parallel.

Do not solve this with global same-category deduplication: two independently
unknown words or two actual retrieval attempts can deserve separate evidence.
Do not penalize comfortable-language repair or task deviation by itself, and do
not infer private intention solely from the scenario. The milk/ice-cream finding
must be justified by available evidence, not the private review note.

Use generalized tests/examples, including another language. Cover an unanswered
translation request, repetition caused by tutor failure, two distinct vocabulary
gaps, a genuine new attempt after help, and legitimate contextually unusual orders.
Do not hard-code the reviewed German sentences into production prompts.

## 6. Verify the precise acoustic dependency

Primary location: the existing audio verification adapter in
`apps/worker/src/openai-evaluation.providers.ts`, hybrid orchestration, and tests.

Keep reusable blind extraction separate from hypothesis-aware checking. A check
must identify its annotation, source locus, and disputed distinction: ending,
word presence, word order, or another audible property. Application-owned source
bounds remain authoritative; do not manufacture exact acoustic alignment.

- Generic sentence resemblance is insufficient to resolve a short contrast.
- Permit observed form, alternative form, other, and cannot-determine outcomes.
  Do not force a binary answer when audio is weak or both hypotheses are wrong.
- Preserve self-corrections and competing heard forms. A corrected attempt is
  not automatically the same learning evidence as an uncorrected final form.
- Do not treat absent text in a partial extraction as proof of omitted speech.
- Reuse one blind extraction per episode and retain existing bounded check caps.
- Record which precise uncertainty a check resolved; do not infer that acoustic
  support establishes a grammatical error or learner intention.

Keep useful supported findings when another issue in the same passage remains
uncertain. Do not add mandatory audio passes over the entire conversation.

## 7. Verification and bounded comparison

Run relevant backend and worker tests/typechecks, formatting, and any affected
API/inspector checks. Add an ADR only if implementation changes a material
architectural contract. Keep diagnostic traces inspectable using the existing UI.

The user has authorized both reviewed conversations for evaluator comparison.
Do not request consent again or drain unrelated queued jobs. Use this sequence:

1. Replay saved discovery/transcript evidence from 3cde v16 and b819 v13 once
   each with repaired downstream stages. Preserve provenance and validate replay
   eligibility. Changed discovery prompts/context cannot be represented as tested
   by replay. If the contract changes, explicitly label a validated compatibility
   mapping or use fresh evidence; never bypass source/configuration checks.
2. Run one fresh diagnostic hybrid evaluation per conversation to exercise the
   chronological-context and discovery changes. Use the same policy and models.
   Do not loop through paid prompt tuning. A provider/account outage is a visible
   blocker, not evidence of linguistic quality.
3. On the already authorized excerpts around `Ein große`, `kalt Milch`, and the
   superlative/relative-clause passage, run one bounded blind-extraction diagnostic
   per passage if current traces do not already answer the question. Compare
   heard wording with the reviewed wording only after extraction. Withhold active
   transcript, correction, and review labels from the blind request. This is an
   experiment, not a new production stage. Report whether the failure is hearing,
   discovery, adjudication, acoustic resolution, or application validation.

Record per-moment dispositions, annotation outcomes, request counts/usage,
attempts, stage wall time, and total active processing time. Separate outage/queue
time from processing and summed request time from parallel wall time. Explain
changes in upstream candidates rather than attributing all differences to fixes.

Required outcomes: no new Danish error, no duplicated strawberry gap from tutor
failure, no fragment-only accusation for the connected price response, retained
independent long-clause syntax findings, no placeholder-based rejection, and
recoverable invalid tool output. Audio morphology may remain uncertain; report
that honestly instead of forcing acceptance. Inspect new false positives as well
as the originally reviewed moments.

## Completion and stop point

Update `HYBRID_EVALUATOR_COMPARISON.md` with actual versions, checks, evidence,
latency, and remaining limitations. Identify any unfulfilled criterion clearly.
Keep this handoff's status accurate after implementation.

Stop for Astra/user review after the bounded comparison. Do not promote hybrid,
change models/concurrency, add a third production approach, or begin an expanded
dataset effort. The next decision depends on whether residual misses arise from
acoustic recognition or linguistic reasoning, and whether accepted observations
are trustworthy enough for longitudinal learner measurement.
