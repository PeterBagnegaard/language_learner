# Evaluation pipeline: resumption memory

Last reviewed: 2026-09-22. The user is pausing evaluator improvements to work on
other parts of the app. Read this when returning to evaluator work; it is context
and a working method, not an instruction to resume experiments automatically.

## Read this first

The hybrid evaluator is now the **experimental learner-review default**, not a
trusted progress-measurement source. This was a deliberate product decision in
ADR 0023: it gives learners and developers the strongest current review path
while preserving an explicit reliability boundary. Reliability and several
false positives improved, but the latest code review still found incomplete
evidence handling and annotation independence. Do not treat learner-facing
publication or an implementation report's “all required outcomes passed” claim
as linguistic validation.

`PRODUCT.md` and `ARCHITECTURE.md` remain authoritative. This memory records the
latest review and working lessons; it does not authorize product scope changes.
Verify current code and persisted versions before acting: this is a dated
snapshot, not a guarantee that services, database contents, or models are unchanged.

## Product intent and user preferences

- Realtime tutoring holds the conversation and helps with the task. Post-session
  evaluation owns error analysis. Detailed corrections and explanations belong
  in the review tutor, which can discuss any sentence in the conversation.
- Learners may ask short grammar or vocabulary questions in their preferred
  language. Those intentional L1 help/meta turns are not attempts at L2
  production and must not be reported as learner errors.
- Findings concern learner utterances and can contain multiple issues. Do not
  force every utterance into one issue or require a polished correction to detect
  a problem. Distinguish specific errors, knowledge gaps, self-repairs, acceptable
  variants, and merely more natural alternatives.
- Classification primarily supports measuring learner improvement across error
  types. Use stable language-independent categories; avoid free-form model keys
  as identities. A broad communication difficulty and the grammar causing it
  are not automatically two independent errors to count.
- Teaching priority is separate from whether an issue exists. The user values
  phrasing, vocabulary, and being understood over minor German case/article
  mistakes. Keep evaluation policies explicit when comparing results.
- Quality matters more than cost within reason; latency still matters. Existing
  bounded parallel adjudication is useful. Do not add model stages without
  evidence that they solve an identified failure.
- A comprehensive golden-dataset effort is deferred. Use a small collection of
  representative reviewed conversations and focused regression fixtures. The
  reviews are incomplete qualitative references, not exhaustive ground truth.
- User annotations and private intent must never enter normal evaluator prompts.
  Compare them with machine results only afterward. The task scenario alone does
  not prove that a learner's unusual request is a vocabulary mistake.

## Current system and evidence

Preserve the selectable `transcript_first_v1` and `realtime_audio_v1` baselines.
`hybrid_audio_text_v1` is learner-facing and publication-eligible by default,
but its evaluation rows have `measurement_eligible = false`; future progress or
pattern aggregation must enforce that flag. Diagnostic reruns remain isolated
from the published learner review. The Realtime baseline is discovery-only;
zero final proposals does not mean zero detected candidates.

The intended future state is for the hybrid evaluator to become eligible for
longitudinal progress measurement once its findings and classifications are
reliable enough. This is unfinished evaluator work, not a permanent exclusion.
Promotion must be an explicit quality decision based on representative reviewed
conversations and focused regressions for false positives, missed important
issues, annotation independence, acoustic disagreement, and classification
stability. When that threshold is met, update the evaluation strategy allowlist,
database constraint, and regression tests together; do not infer measurement
eligibility merely because a hybrid result was published to learner review.

Hybrid currently performs post-session transcription, independent audio/text
discovery, application-owned evidence episode grouping, parallel linguistic
adjudication, targeted audio verification and optional reassessment, deterministic
decisions, and recommendation selection. Blind audio discovery withholds the
active learner transcript and receives preceding context in chronological order.
Preserve causal context boundaries and source ownership.

### Preferred-language help gating is required

Before expensive audio/text discovery, classify each learner contribution as an
L2 production attempt, an intentional preferred-language help/meta question, or
mixed/uncertain. Confident L1 help turns—such as an English question about the
meaning or grammar of German—must be excluded from error discovery. Keep them as
conversation context for later turns, but do not generate proposals from their
English wording or from quoted German examples inside the question. This should
reduce provider work, token use, and predictable false positives.

Do not implement this as “discard every turn containing L1.” A learner using L1
to complete the task instead of asking for help may still reveal a vocabulary
gap, and a mixed turn may contain a genuine L2 production attempt. Use the
learner profile's preferred and target languages together with transcript
language/intent, surrounding tutor context, and structured language-switch or
hint events where available. Ambiguous mixed turns should remain inspectable and
conservative rather than being silently erased.

Add focused regression cases before implementing the gate: a pure L1 grammar
question, a pure L1 vocabulary question containing a quoted L2 phrase, an L1
task answer caused by a missing word, and a mixed self-repair that returns to L2.
Trace the gate decision so a missed finding can be distinguished from an
intentionally skipped contribution.

The latest reviewed runs were:

| Session                                | Earlier fresh hybrid | Controlled replay | Latest completed fresh hybrid |
| -------------------------------------- | -------------------- | ----------------- | ----------------------------- |
| `3cde220a-408b-4302-aa42-5a827dabb59d` | v16                  | v17 from v16      | v18                           |
| `b819c026-4067-484a-8dfd-bd643b779f54` | v13                  | v14 from v13      | v19                           |

These hybrid runs used `communication_first_v1`; earlier baselines used
`balanced_v1`. Differences are not a controlled strategy-only comparison.
Completed fresh lifecycle times were approximately 72 and 92 seconds, including
about 50 and 54 seconds of linguistic adjudication at concurrency three.
Separate processing, queue delay, retry/outage time, and summed parallel request
duration when reporting latency or cost.

Real improvements: the duplicate strawberry gap after tutor failure disappeared;
the connected three-euro response was no longer accused of being unfinished;
Danish setup speech and `vale` produced no accepted errors; final-clause syntax
survived the prior placeholder-based rejection. Invalid Realtime output has a
bounded fresh-connection retry and retained diagnostics. Failed hybrid runs must
not publish partial observations.

## Latest review: unresolved problems

### Acoustic verification can endorse the wording it is shown

The saved b819 v19 evidence is particularly useful:

| Blind extraction               | Prompted verification                                                 | Interpretation                                            |
| ------------------------------ | --------------------------------------------------------------------- | --------------------------------------------------------- |
| `kalt Milch`                   | Confirms `kalte Milch`, confidence 0.91                               | Material disagreement about the ending                    |
| `jetzt gemacht ... Eiscreme`   | Confirms `jetzt gemerkt`, confidence 0.95                             | Material disagreement about the verb                      |
| Preserves `dass du kannst ...` | Sequence check gives 0.54; application accepts using blind score 0.62 | Acceptance does not establish precise acoustic resolution |

These confidence values are uncalibrated model claims. The first two examples
suggest proposal-induced confirmation bias; they do not establish which model
always hears better.

In `apps/worker/src/openai-evaluation.providers.ts`, blind phrase matching marks
support only when a complete candidate phrase occurs. If neither occurs, blind
support is “unresolved”; a confident prompted answer can then win even when the
blind text supplies a materially different word. An inconclusive prompted check
can also fall back to phrase matching. Prompt wording about precise contrasts
does not fix these application rules.

Next work should make each acoustic question explicit (ending, word identity,
order, or presence), retain competing readings and self-repair, and distinguish
insufficient hearing from actual contradiction. Generic sentence resemblance
must not settle a disputed detail. A null correction is legitimate and must not
turn verification into “the only supplied phrase must be right.”

### Annotation independence is incomplete

- `packages/backend/src/evaluation/evaluation.ts`: a proposal-level uncertain
  assessment still makes every annotation uncertain before individual checks.
- Audio checks inherit proposal-wide uncertainty reasons.
- `applyReassessment` in `transcript-first-strategy.ts` removes `not_issue`
  annotations but does not carry each surviving annotation's individual
  assessment and confidence into final adjudication.

Per-annotation persistence exists, but it does not yet guarantee independent
decisions throughout the pipeline. Preserve annotation-specific evidence,
linguistic decisions, uncertainties, reassessment, and final dispositions.
Test both directions: one uncertain issue must not suppress a supported sibling,
and one supported issue must not promote an uncertain sibling.

### Grouping remains heuristic

Increasing the default window cap from 12 to 15 seconds joined the 12.56-second
three-euro contribution. It also joined the milk request and subsequent
`Einmal Eiscreme`, materially changing self-repair interpretation. Do not raise
the limit repeatedly to fit reviewed examples. A processing limit is not a
linguistic boundary; preserve explicit boundary/continuation uncertainty.

Inspect actual source turns, assembled windows, and the exact judge input before
blaming model judgment. Current tutor-boundary logic should be checked against
actual completion/interruption metadata, not just its explanatory comment.

### Remaining linguistic quality

`Ein große` was discovered but targeted verification remained uncertain.
`kalt Milch` was heard but its adjective issue was not retained independently.
The size passage's malformed superlative and missing relative marker were
normalized in model readings. Distinguish hearing failure from discovery,
adjudication, verification, and application-validation failures for each moment.
Do not summarize all remaining misses as an upstream audio-model limitation.

Two accepted annotations in the final clause also do not by themselves prove
that two distinct reviewed syntax issues were recovered: inspect their actual
categories and explanations. Vague discourse/communication labels are less
useful for longitudinal measurement than specific, independently supported issues.

## How to work efficiently when resuming

1. **Inspect before editing.** Trace one concrete failure from audio and source
   turns through the actual stage inputs and outputs. Locate the first lost
   distinction or unsupported inference. Read traces selectively; avoid dumping
   whole execution snapshots into the terminal.
2. **Write a small experiment record.** State session/version/turn, evidence,
   hypothesis, one coherent change, expected outcome, regression risks, and a
   finite local-test/provider-call budget. Define a stop condition in advance.
3. **Reuse saved failures as local tests.** Provider JSON errors, contradictory
   readings, annotation uncertainty, and timing boundaries usually do not require
   paid calls. Tests should exercise the failure, not mirror the implementation.
4. **Audit contracts together.** Check prompt, provider JSON schema, runtime
   validation, orchestration, persistence, and final selection before rerunning.
   Earlier runs wasted time exposing empty explanations and invalid references
   that these checks could have found. Never fabricate missing provider evidence.
5. **Change one coherent variable at a time.** Hold evidence/policy/models steady
   where possible. Grouping changes alter evidence and must be reported as such.
   A fresh run also introduces model variability; improvement is not proof of
   causation. Replay cannot establish that new discovery behavior works.
6. **Use the smallest valid replay.** Existing replay reuses saved transcript and
   discovery from a completed hybrid run, with source/configuration validation.
   Arbitrary stage replay is a desired workflow, not assumed existing tooling.
   Prefer a focused harness over building a broad experiment platform.
7. **Reserve end-to-end runs for integration confirmation.** If a new contract
   failure appears, stop the run/fix/run loop and audit the related contracts
   locally. Repeatedly naming another run “final” does not make an experiment
   bounded. Do not tune prompts until two known conversations happen to pass.
8. **Report a reviewable result.** Give exact versions and configuration, changed
   inputs, per-moment/annotation outcomes, regressions, requests/usage, stage wall
   time, and unresolved acceptance criteria. Distinguish tested behavior from
   code inspection and model hypotheses. Passing tests is not linguistic proof.

For planning/implementation handoffs: agree on the evidence and contracts before
paid experiments, keep requirements small and testable, and identify new scope
explicitly. Review the artifacts rather than accepting another agent's completion
report as proof. Avoid quietly expanding a repair into another pipeline redesign.

## Suggested first session back

Start with the saved `kalt/kalte` and `gemacht/gemerkt` disagreements and local
regressions for acoustic conflict and per-annotation decisions. Review the
contracts before implementing the next repair. Then conduct a bounded excerpt
experiment if needed to compare blind listening with explicit contrast questions.
Do not begin with another whole-conversation rerun or model replacement.

The user previously authorized evaluator comparisons using both reviewed
conversations above; do not ask for the same consent again. That is not an
instruction to drain unrelated queued jobs or run unlimited paid experiments.
Use exact session/version processing (`pnpm evaluation:run-session -- <id>
<version>`) after confirming the job and configuration. Check current README and
package scripts for startup details; do not assume background services are up.

## Navigation

- `tests/reviewed/evaluation/v1/manifest.json`, `corrected_transcripts/`: human
  reviews and their limitations; never normal provider input.
- `docs/HYBRID_EVALUATOR_COMPARISON.md`: historical runs, traces summarized,
  latency. Its latest completion claims are qualified by this subsequent review.
- `docs/HYBRID_EVALUATOR_RELIABILITY_HANDOFF.md`: last requested repair scope;
  implementation was completed, but review found the gaps above.
- `docs/adr/0021-diagnostic-hybrid-audio-text-evaluation.md` and
  `docs/adr/0022-hybrid-evidence-episode-ownership.md`: intended evidence boundaries.
- `docs/adr/0023-hybrid-learner-review-default.md`: learner publication and
  progress-measurement separation.
- `packages/backend/src/evaluation/hybrid-evaluation-strategy.ts`: orchestration.
- `packages/backend/src/evaluation/evidence-window.ts`: source grouping.
- `packages/backend/src/evaluation/evaluation.ts` and
  `transcript-first-strategy.ts`: final decisions and shared reassessment.
- `apps/worker/src/openai-realtime-evaluation.provider.ts`: blind Realtime
  discovery, chronology, output validation, bounded retries.
- `apps/worker/src/openai-evaluation.providers.ts`: transcription, linguistic
  judgment, blind audio extraction, prompted verification, schemas.
- Database: `evaluations`, `evaluation_stage_traces`, `evaluation_proposals`,
  `evaluation_proposal_annotations`, `learning_observations`. Migration
  `0021_annotation_adjudication.sql` introduced persisted annotation decisions.

Update this memory when review conclusions or the implementation materially
change. Keep dated evidence separate from intended future behavior.
