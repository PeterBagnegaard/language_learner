# Hybrid evaluator repair and latency handoff for Sol

Date: 2026-09-21. Status: implementation plan, not implemented.

## Objective and scope

Repair `hybrid_audio_text_v1` so independent discoveries become a coherent,
evidence-grounded finding per conversational passage. Reduce repeated work and
output volume before increasing concurrency. Preserve the two baseline
strategies and the hybrid's diagnostic-only publication restriction.

Read PRODUCT.md and ARCHITECTURE.md in full, AGENTS.md, the original
HYBRID_EVALUATOR_HANDOFF.md, HYBRID_EVALUATOR_COMPARISON.md, ADR 0021, and the
reviewed manifest. This document refines the original handoff based on the first
runs. Preserve unrelated changes and historical evaluations.

The evaluator establishes evidence, issue existence, concise classification,
uncertainty and priority. The existing interactive review tutor provides detailed
corrections, alternatives, grammar explanations and discussion of any sentence,
including unflagged sentences. Do not make the evaluator generate a complete
lesson in advance. Do not interpret an unflagged sentence as certified correct.
Keep stable cross-language classifications for longitudinal measurement; a tutor
chat response must not silently create or overwrite learning observations.

## Evidence and corrections to the previous report

Reviewed runs:

| Session                                | Transcript first | Realtime discovery | Hybrid     |
| -------------------------------------- | ---------------- | ------------------ | ---------- |
| `3cde220a-408b-4302-aa42-5a827dabb59d` | v8, 83 s         | v10, 16 s          | v12, 93 s  |
| `b819c026-4067-484a-8dfd-bd643b779f54` | v5, 154 s        | v8, 33 s           | v10, 220 s |

Historical baselines use balanced_v1; hybrid uses communication_first_v1.
Transcripts were generated separately. These are qualitative comparisons, not
controlled estimates of strategy performance or precision/recall.

Code inspection changes the repair diagnosis:

- `OpenAIEvaluationProposalProvider.adjudicate` already calls
  `mapWithConcurrency(groups, 3, ...)`. Adjudication is already parallel.
- `groupHybridCandidates` already combines shared-turn/overlapping evidence.
  The candidate_merge trace is only a union and hides these actual groups.
- Hybrid adjudication prepends a hybrid prompt to `evaluationInstructions`,
  which also says to analyze every learner segment and use the following tutor
  response. Those baseline instructions conflict with active-group causal scope.
- `providerProposalToDomain` receives the entire transcript evidence list after
  group results are flattened. No active-group-only output ownership check
  prevents a later request from returning an earlier sentence again.
- `reassess` receives the entire transcript. This violates the intended causal
  hybrid boundary even when the first judge's context was correctly restricted.
- `groundProviderEvidence` can repair bad references using another turn or text
  match, and can replace an audio-derived quote with machine transcript text.
  Hybrid needs strict ownership and separate source hypotheses, not this fallback.
- Final deduplication uses exact timestamps, segment order and the whole proposal's
  classification set. Small differences or a multi-annotation finding versus a
  single-annotation finding defeat it.
- Verification is per proposal and depends on a model boolean. One copy of the
  Danish turn was acoustically checked while another copy was accepted without
  that check. Verified evidence was not shared between copies.
- Provider diagnostics use a shared mutable array and slice indices. Concurrent
  operations can associate requests with the wrong result.
- Both discovery durations are measured after Promise.allSettled completes, so
  they largely report the branch barrier duration rather than independent times.

These mechanisms explain plausible routes to the observed duplicates and
conflicting decisions. Establish request/group attribution in tests and traces;
do not claim every historical duplicate's origin is proven without those traces.
The 69/175-second adjudication timings do not establish why individual calls were
slow. Measure group wall time, request time, tokens, retries and queue time.

## 1. Enforce ownership before tuning models

Extract a provider-neutral hybrid context builder. Given an application-owned
episode, return its active source IDs, preceding evidence, causal events and
permitted media. Use it for initial judgment, acoustic context and reassessment.

- Give each episode a stable ID derived from source evidence identities and a
  windowing revision, with explicit active versus context-only source IDs.
- A hybrid judge may return findings only for its active episode. Preceding
  sentences are context, never new output targets.
- Use dynamic structured-output ID enums plus runtime validation. Validate every
  candidate reference, turn/segment reference, issue locus and returned episode ID.
- Keep each response paired with its episode until validation is complete. Do not
  flatten first and ground against the complete conversation.
- Use a dedicated concise hybrid prompt; do not append the full transcript-first
  prompt or its following-tutor/complete-transcript instructions.
- Reassessment must receive the same permitted context. Do not pass full-session
  transcripts, later events, review labels or private learner intent.
- Unknown/out-of-scope references are visible validation failures, not silent
  remapping or dropped findings. Retain bounded failure traces.

Scope these behavior changes to hybrid. Preserve baseline behavior unless a
shared infrastructure fix is necessary and covered by baseline regression tests.

## 2. Cluster by conversational evidence; adjudicate issues together

Keep two concepts distinct:

1. An evidence episode is a passage of learner speech containing possibly several
   issues. It owns source turns, focus spans, continuation links and candidates.
2. An issue is a distinct linguistic problem within that episode. One finding
   can have several issue annotations; accepted annotations remain atomic
   observations for progress measurement.

Move/refine the existing grouping in the backend evaluation domain. Do not add
an embedding service or an extra LLM call solely for clustering. Group using
source window/turn identity and explicit continuation evidence. Audio padding
overlap alone must not join unrelated contributions. Avoid unbounded transitive
overlap chains that combine an entire conversation.

Preserve all branch hypotheses and provenance. Exact duplicate transport entries
may be collapsed; different descriptions must remain available to the judge.
The single episode judgment reconciles their meaning and emits canonical issue
annotations, with candidate-to-issue/rejection mappings. Several candidates may
support one issue, and one candidate may support several issues. No finding quota.

Bound episode size. Long contributions can retain linked windows with shared
context, but assign every issue a single application-validated owner/focus span.
Context shared by neighboring requests must never create duplicate ownership.
Do not split interacting errors into separate requests merely by taxonomy.

Use stable issue identity within a run: episode + evidence locus + phenomenon,
with explicit disambiguation for repeated occurrences. Do not use LLM wording,
repair text, confidence, exact millisecond equality or the entire annotation set
as identity. Same phenomenon at two different loci remains two observations;
different phenomena at one locus also remain distinct. Do not collapse a whole
turn simply because its category matches.

Final uniqueness validation must run before recommendation selection. If distinct
outputs still claim incompatible decisions for the same owned issue, retain a
visible unresolved/invalid result; never choose the highest-confidence copy.

## 3. Share acoustic evidence and close the verification bypass

Model-declared requiresAudioVerification is a request, not the sole authority.
Application rules also require resolution for material audio/text disagreements,
audio-only distinctions absent from the machine transcript, language-identity
conflicts and uncertain evidence boundaries relevant to the claim.

Carry disagreement and source provenance into the episode/issue data model.
String inequality alone is not proof of material conflict, and missing words in
a partial audio excerpt are not proof of omission. Have the episode judge identify
the disputed locus and reason; conservatively verify relevant competing forms.
No proposal copy or later reassessment may discard an existing unresolved flag
without a recorded supporting evidence decision.

For a disputed episode, obtain one reusable blind acoustic extraction, preserving
primary heard wording, alternatives, self-repair and source bounds. Optional
hypothesis-aware checks may address bounded distinct loci; reuse extraction
instead of retranscribing the same excerpt for each proposal. Set configurable
per-episode and per-run limits and record when a cap leaves a claim uncertain.

Reassess the episode once with shared evidence and per-issue decisions. The same
acoustic contradiction must affect every claim that depends on the disputed form.
Other supported issues may survive. Acoustic confirmation alone never establishes
linguistic error or learner intent. Alternatives are not positive support.

Preserve machine text and heard text separately. An audio-supported `kalt` issue
must be representable when the transcript says `kalte`; anchor to the source
turn/audio span and retain the transcription discrepancy. Do not replace the
heard wording just to satisfy a transcript-substring constraint.

Regression example: if audio hears Danish `kan du høre mig`, no German
`hören mich` syntax observation may survive on that span. If pronunciation is
unclear, retain uncertainty. Do not globally reject multilingual speech.

## 4. Make the judge output smaller

Use a compact hybrid-specific response contract. Return episode identity,
candidate disposition mappings, issue evidence, concise reason, assessment,
controlled phenomenon ID (or explicit ambiguity), confidence, acoustic dependency
and importance. Keep independent issue decisions inside one utterance finding.

Application-owned IDs, source bounds, taxonomy version, target language and other
known metadata should be supplied by the application rather than repeatedly
generated. Keep optional linguistic details and repair hypotheses nullable;
generate them only when necessary to substantiate the classification or acoustic
check. Do not require every UD field, full corrected sentences, alternative
phrasings, retrieval exercises or long explanations during adjudication.

Map this compact result into the existing domain/persistence contract without
inventing missing detail. Extend the contract narrowly if needed; retain enough
classification to measure learner patterns and enough evidence for tutor questions.
Detailed teaching remains on demand in the existing tutor. Do not introduce a
second mandatory enrichment pipeline just to fill optional fields.

## 5. Measure and configure existing parallelism

Parallelize independent episodes, preserving one coherent decision within each.
Keep the current judge concurrency default of 3 initially; make it configurable
and snapshot it. Benchmark 3 versus 4 only after the ownership/volume repairs.
Do not promise a specific latency reduction from concurrency alone.

Use bounded scheduling with stable output ordering, per-request timeout/retry
budgets and cancellation. Account for total outstanding requests across concurrent
jobs/branches so nested concurrency cannot multiply without a worker-level cap.
Keep lease renewal and ownership checks valid while calls are in flight. On
required-group failure, retain completed traces and fail visibly; no partial
success publication. Wait for or cancel in-flight work before finalizing failure.

Replace shared requestDiagnostics state with per-call returned diagnostics and
explicit aggregation by run/stage/episode/request. Record actual branch start/end,
episode queue wait, request duration, retry count, input/output tokens, reported
reasoning/cache usage and stage wall duration. Do not request hidden reasoning.
Report summed provider time separately from parallel wall time.

Keep current models/reasoning settings for the first repair comparison. Smaller
schemas and eliminating repeated earlier-sentence analysis are the first latency
experiment. Lower reasoning or changing models simultaneously would obscure it.
Pipelining one completed episode into verification while other judges run is an
optional later optimization, not a requirement for this bounded repair.

Official guidance supports concurrent independent requests and reducing generated
output. It does not establish a speedup for these particular runs:
https://developers.openai.com/api/docs/guides/latency-optimization

## 6. Traces, tests and integration

Extend the existing inspector, without a new learner UI, to show episodes,
source candidates, canonical issue mappings, scope violations, shared acoustic
evidence, final decisions and timings. A completed empty episode must differ
from failed/unprocessed evidence. Protected traces retain ownership/deletion rules.

Primary implementation locations:

- packages/backend/src/evaluation/hybrid-evaluation-strategy.ts
- packages/backend/src/evaluation/evaluation.ts (shared impact requires tests)
- packages/backend/src/evaluation/evidence-window.ts
- apps/worker/src/openai-evaluation.providers.ts (extract hybrid-specific adapter
  code into a small dedicated module if useful; avoid growing baseline prompts)
- apps/worker/src/evaluation-strategy.ts and config.ts
- worker repository/service and inspector only as required for persistence/traces

Required fake-provider regressions:

- A later episode returning a prior strawberry finding is rejected by scope.
- Future turns/events cannot reach initial judgment or reassessment.
- Several branch candidates for one vocabulary gap produce one observation.
- One passage with word order and missing predicate retains both annotations.
- Timestamp drift and different annotation sets do not duplicate one issue;
  repeated same-category issues at distinct loci are retained.
- Danish/text disagreement cannot bypass verification through another candidate.
- Audio-only morphology can survive machine-transcript normalization.
- Uncertainty in one annotation does not erase independently supported syntax.
- Shared excerpt verification is reused; rejection/uncertainty is consistent
  across dependent claims; verification caps are visible.
- Candidate order/concurrency completion order does not change ownership, IDs or
  uniqueness; concurrent diagnostics are associated with the correct request.
- Failure, timeout, cancellation and lease loss do not publish partial results.
- Hybrid remains diagnostic-only; baseline selectors and learner review survive.

Add generalized synthetic examples, not only the exact German review phrases.
Run relevant backend/worker tests and typechecks, changed API/inspector checks,
and formatting. Regenerate API contracts if changed. Document architecture in an
ADR and update Phase 3/blueprint narrowly. No VAD calibration, live-roleplay fixes,
new benchmark platform, language-specific special cases or model substitution.

## 7. Controlled replay and completion

Implement replay of a persisted immutable machine transcript artifact with
ownership, session/source identity and provenance validation. The current
one-transcript-per-run policy does not provide shared evidence across reruns.
Reuse discovery outputs only when their complete source/configuration hash
matches; revised discovery prompts require new discovery output.

First compare old versus repaired adjudication on the same saved hybrid
candidates/transcript/audio. Then run a fresh hybrid end-to-end evaluation on
each reviewed conversation to assess discovery. Use the same policy, preferably
communication_first_v1 for these experiments. The two existing hybrid versions
remain reference results. Any baseline rerun must use the same machine transcript
and policy to support a controlled strategy comparison.

The user has authorized these two conversations for evaluator comparison; do not
ask again merely because implementation changed. Run a bounded planned comparison,
document request counts/usage, and do not loop through paid prompt tuning. No
blanket queue draining, historical overwrite or additional-session processing.

Judge success by reviewed moments and failure stage, not accepted-count growth:
no Danish false positive; no duplicate vocabulary/missing-verb observations;
supported long-clause syntax retained; acceptable repairs/fragments unpenalized;
audio-only morphology traced accurately whether accepted or uncertain. Do not
force all uncertain human annotations to become confirmed findings.

Report request/episode counts and wall latency alongside quality. Treat the
previously missed `Ein große`, `kalt Milch` and superlative/relative marker as
diagnostic cases, not phrases to embed in production prompts. The immediate
promotion gate is reliable scope/uniqueness/evidence handling and improved
reviewed results; two rehearsed conversations do not establish general quality.

Finish with changed files, actual checks, diagnostic run versions, per-moment
comparison, remaining misses and latency. Keep production default unchanged and
stop for review before broader pipeline or learner-facing promotion work.
