# Evaluation pipeline: resumption memory

Last updated: 2026-10-05. Evaluator implementation has resumed with the simple
strategy below. Older sections retain the 2026-09-22 hybrid review. This is context
and a working method, not an instruction to resume experiments automatically.

## 2026-10-05 update: simple error-only strategy

The user requested and authorized `simple_audio_text_v1`: independent per-window
transcript/audio error detection followed by a text-only adjudicator. Read ADR
0026 and `docs/experiments/2026-10-04-simple-evaluation.md` before continuing.
This strategy is selectable, with the existing hybrid default unchanged. It has
no correction fields, taxonomy, verification loop, or recommendation cap.
Preferred-language help is not an error or a vocabulary-gap finding. Pauses stay
inside consecutive learner windows until tutor speech intervenes. Task snapshot
language overrides the learner's current selected language for these evaluations.

All supported and uncertain findings are exposed for review; rejected/merged
proposals and exact inputs/outputs remain inspectable. Findings are stored as a
validated evaluation artifact rather than fabricated classified observations.
Diagnostic replay reruns only adjudication, validating saved evidence and context.
Neither diagnostic runs nor this strategy update progress.

Inspector UI update (2026-10-05): simple runs now use chronological learner-window
navigation with transcript, Realtime, and adjudicator panels together. Replayed
detector results are labelled reused output, never fabricated request inputs.
Inputs, raw responses, configuration, and full artifacts are collapsed separately;
final findings link to their source proposals. Window playback stops at the window
end. Historical v21 detector traces lack source-version provenance, which the UI
discloses rather than guessing. The audio "text only" issue remains deferred.

Short reviewed conversation 3cde: v19 failed safely on quotation-wrapped evidence;
a local contract fix and task-language fix preceded fresh v20 (completed, 30.367 s).
v21 replayed v20 successfully (10.247 s). Both have two uncertain findings. English
help requests and the payment phrase produced no findings; the known `Ein große`
error was missed. Realtime sometimes claimed text-only input despite nonzero audio
usage, and some descriptions supplied alternatives against instructions. No
pronunciation-quality claim is justified. Do not start another full-run tuning
loop: inspect the saved audio-stage requests/responses first. On 2026-10-06 the user requested a fresh b819 run: v21 failed after both
Realtime attempts for the size-request window returned an unexpected text message
alongside the inspection tool call. No final findings were published. The saved
traces also repeat the no-audio claim despite audio input tokens. See
`docs/experiments/2026-10-06-simple-b819.md`; no second run was made.

The older hybrid review below remains historical context, not a requirement to
reintroduce its complexity into the simple strategy.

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

## 2026-10-06 isolated size-window reproduction

Realtime response diagnostics now retain `providerResponse` (full final response,
including text output and status details), including incomplete responses. The
simple adapter reports separate extra-message, malformed-call, call-count, and
wrong-tool failures; acceptance rules and prompts are unchanged. Historical raw
response summaries cannot recover discarded text.

One user-requested reproduction of b819 v21's size window matched the saved PCM
hash, prompt/schema/context/model. It completed in one attempt with no extra text
message, but its tool output again claimed transcript-only input. The full local
artifact is `test-results/evaluation/b819-size-window/reproduction.json`; see
`docs/experiments/2026-10-06-simple-b819.md`. No new session evaluation was queued.

Audio-only context experiment, 2026-10-06: one further user-requested call omitted
all conversation text items for that same size window, retaining instructions,
schema/model and matching audio bytes. It returned one valid tool call, `unclear`,
no errors, and a recognizable hearing account, but still claimed no audio was
provided. Usage again included 90 audio tokens. Context removal did not eliminate
the claim in this sample. See `docs/experiments/2026-10-06-audio-only-context.md`
and local `test-results/evaluation/b819-size-window/audio-only.json`. No full run.

Minimal instruction experiment, 2026-10-06: same audio-only size window with one
sentence, "Listen to the audio and report any language or pronunciation errors
using submit_inspection." One valid response, `inspected`, two uncertain error
proposals; no no-audio/text-only claim. Hearing account changed to `Ich mösch ...
Die größten Portion du hast.` Not phonetic validation or proof of causality.
Output was German and included corrections. Full artifact in local
`test-results/evaluation/b819-size-window/minimal-instruction.json`; report in
`docs/experiments/2026-10-06-minimal-audio-instruction.md`. Production unchanged.

2026-10-07: user approved keeping the minimal audio-only configuration. Simple
provider revision is now `simple-errors-v3`: Realtime sends no conversation text,
only audio plus the single-sentence instruction and tool schema. Audio corrections
and German prose are allowed. Adjudication writes explanations/optional corrections
in `learner.primaryLanguage`, retaining target-language quotes/examples; transcript
detection remains error-only. See ADR 0026 amendment. No paid run for this change.

2026-10-08: user requested simplified transcript and adjudicator prompts. Revision
`simple-errors-v4` removes the shared preamble; each is now five short sentences
covering its task, preferred-language help, uncertainty, and output requirements.
The audio prompt remains the same single sentence. No provider experiment run.

2026-10-08 full b819 v22 run: saved simple-errors-v4 confirmed. Observed failed on
flavor-order window after both audio attempts included ordinary commentary along
with the inspection tool call. Full logging captured attempt 2's benign preamble,
"I’ll take a quick listen and check for any wording or pronunciation issues."
Attempt 1 again claimed text-only/no audio. No final findings at observation time;
see `docs/experiments/2026-10-08-simple-b819.md`. Background retries can change a
failed version later (prior v21 now reports completed in API).

2026-10-08 commentary handling: simple audio now accepts commentary alongside
exactly one valid `submit_inspection` call. Commentary remains in the complete
response diagnostics and is not converted into findings. Missing/multiple/wrong
or malformed calls and schema-invalid arguments still fail with bounded retries.
User's added instruction "Don't write text, only call the function" is preserved;
provider revision is `simple-errors-v5`. No paid run for this repair.

2026-10-08 default/publication: user selected simple_audio_text_v1 as the default
for new learner evaluations. API/worker defaults, repository fallback, and example
environment now agree. Hybrid remains selectable; measurement stays disabled for
simple. User also requested latest b819 result on ordinary review. Completed v23
was copied atomically to learner-publication v24, including 27 transcript segments,
5 traces, and 21 findings (3 supported, 11 uncertain, 7 not_an_error). v23 remains
diagnostic and unchanged. v24 provider metadata records publicationSource; no model
calls, progress updates, or human-review-label copies. Ordinary API verified v24.
See ADR 0027. Full pnpm check passed; 10 database integration tests skipped.

## 2026-10-08 detector input cleanup

`simple-errors-v6` / strategy revision 3 removes detector note/status/uncertainty;
errors have only evidence and description, each max 500. Audio retains heardText,
uses note_errors, and inserts the task's target language into the requested
pronunciation-focused instruction. No conversation text is sent to Realtime;
its empty conversationTextItems trace field is gone. Provider schemas omit the
generated $schema dialect marker.

Text/adjudication context no longer contains window metadata. Consecutive
same-speaker turns are joined; interrupted tutor context uses its recorded
transcript with timingUncertain preserved. Existing persisted inputs remain
unchanged, so older inspector versions still show their original input. Historical
findings and detector replay remain supported. No paid evaluation was run for
this cleanup; local contract, context, replay, and workspace checks validate code
behavior, not language quality. See the latest ADR 0026 amendment.

## 2026-10-08 adjudicator cleanup

`simple-errors-v7`, strategy revision 4: detector errors include suggested_correction
(max 500), passed into adjudication. New adjudicator input candidates omit IDs;
output is learning_opportunities with error/suggested_correction/status/reason.
User clarified “ignore errors outside the target language.” Both language names
are substituted into the requested short adjudicator prompt. Candidate-coverage
validation no longer applies to new model output; do not fabricate source links.
Window traces retain detector proposals and corrections. Existing storage/API
fields map error→evidence and suggested_correction→description, with empty
candidateIds/candidates for new opportunities; historical reviews remain readable.
Interrupted tutor text was already restored in revision 6 for new requests.
No paid evaluation run was made for this cleanup.

## 2026-10-08 pre-test fixes

User-approved `simple-errors-v8` / strategy revision 5 retains preceding tutor
turns that start before the learner window but end after its start, marking them
timingUncertain. Tutors starting during/later than the active learner window are
still excluded from preceding context. Both text and adjudicator receive this
context. Simple Realtime output budget is 2,400 tokens, recorded in request traces;
legacy adapters retain their existing default. Adjudication explicitly retains
possible errors as uncertain and separates preferred-language explanations from
target-language corrected examples. The user deferred the proposed writing-only
error prohibition; do not add it before observing another such failure.
No evaluation/provider call was made for these changes.

## 2026-10-10 confirmed transcript boundary defect (b819 v25)

User identified trailing Ich at 35.820–47.660 that belongs at 58.380–67.400.
Read-only API inspection confirmed latest completed v25 uses gpt-transcribe on the
complete learner track, wordTimestamps=false, estimated_from_live_turn_order.
Live turn 9c849385-72a9-443d-b6bd-f022a9a9aafe ends “Zitronen Eiscreme.”;
live turn 4d0bf49d-c85b-4397-a5ee-aca3008ebb74 starts “Ich möchte gerne”.
The post-session alignment, not the recorded live split, moves Ich backward.

Reproduced with the actual alignTranscriptionToLearnerTurns function, those two
live turns, and their concatenated saved evaluation text; no provider call.
Correct first span has 8 whitespace tokens versus 9 live tokens; edit distance 4,
score 0.4500. Adding the following Ich gives 9 tokens, still distance 4, score
0.4444, so greedy matching chooses it. Differences Sort/Sorte, gerne/gern, and
Zitronen Eiscreme/Zitronen-Eiscreme contribute; punctuation is stripped inside
whitespace tokens, not used as a boundary. Algorithm considers neither acoustic
word timing nor the next turn's match. Source timestamps are copied unchanged.
Tutor 49.534–58.317 remains correctly separate. Learner source metadata currently
says audio_transcription even though turn alignment is only estimated.

Recommended fix: transcribe each already-defined consecutive learner audio window
separately and retain its window ownership, avoiding text-only redistribution
across tutor boundaries. Word timestamps are not required for window ownership.
Do not patch this one word manually or rely solely on greedy text-score tuning.
No implementation or evaluation rerun was performed for this diagnosis.

## 2026-10-10 original transcription audio playback

Inspector now offers a separate Transcription input audio player above the
conversation timeline. It requests the original retained learner recording via
the ownership/retention-checked playback endpoint (variant=original), never the
normalized playback derivative. It includes native seeking and a direct original
file link, with refresh/error handling. Original and conversation players pause
each other. New transcription metadata records sourceId; historical runs select
only an unambiguous single learner recording. No evaluation rerun is required.

## 2026-10-10 window transcription implementation

Simple strategy revision 6 now crops each consecutive learner window first and
transcribes with bounded concurrency two. No readComplete or text-based turn
alignment occurs in this path. One segment covers each window; first turn ID is
an anchor and metadata sourceTurnIds preserves all fragments. Grouped text is
not split among fragments or copied to a single turn cache. Context includes
each previous window once. All transcription completes before discovery so
preceding context is deterministic; Realtime reuses those same audio crops.
Legacy strategies retain full-track behavior; saved replay remains supported.

Per-window records retain prompt/model/language fields, crop bounds/bytes/hash,
raw response, usage and timing. Inspector selected-window panel exposes these
records and labels its full audio player as the source recording for cropped
runs. Regression tests cover the b819 Ich boundary example, parallel requests,
whole-window ownership, exact crop reuse, and unavailable audio. No paid rerun
was made. See ADR 0028 for remaining limitations and cost caveats.

## 2026-10-10 v26 failure and empty-transcript handling

Observed b819 v26 exhaust four worker attempts. Last attempt completed all 11
window transcriptions; final failure was text evidence grounding at 141.676–143.440.
gpt-transcribe returned an empty string, audio detector reported “mmm” with no
errors, and the text detector incorrectly evaluated earlier context. Grounding
correctly rejected those out-of-window quotations. An earlier observed attempt
also had malformed Realtime JSON exhausting 2,400 output tokens; its local retry
succeeded. Stage snapshots can be overwritten by later whole-job retries.

Strategy revision 7 skips only text discovery for empty/whitespace transcripts,
records reason=empty_transcript, and still runs audio discovery/adjudication.
Empty successful transcripts also stay empty in subsequent context instead of
falling back to live text. Grounding validation remains strict for nonempty text.
Full pnpm check passed (10 DB tests skipped). User requested continued evaluation;
one fresh diagnostic v27 was queued with the same strategy/policy.

## 2026-10-10 v28 completed after grounding fixes

v27 first attempt exposed nonempty-window context leakage too: active transcript
“Okay. Walle.”, but text detector also quoted earlier ice-cream turns. Prompt
revision simple-errors-v9 explicitly restricts findings to the transcript field;
precedingTurns is context only. Text adapter now validates grounding before
recording success, retains invalid raw responses as failed attempts, and retries
only text discovery once on grounding errors. Persistent violations still fail;
no candidates are silently discarded. Provider regression tests cover recovery
and the two-attempt bound. pnpm check passed all 20 tasks (DB integration skipped).

The development watcher restarted during v27's second attempt while this fix
loaded, leaving an orphaned analyzing claim. Confirmed worker process restart,
cancelled only its active pg-boss job, and marked v27 failed through repository
fail with an explicit interruption message; all traces retained.

Fresh diagnostic v28 completed 2026-10-10T14:35:51Z on its first whole-job attempt,
using strategy revision 7 / prompt revision simple-errors-v9. All 11 audio crops
transcribed and evaluated. Empty transcript at 141.676–143.440 skipped text only;
no provider failures recorded in the final run. Seven adjudications persisted:
one supported, five uncertain, one not_an_error. This verifies execution, not
complete linguistic accuracy. Diagnostic run is not published to learner review.

Verified corrected boundary in actual provider responses:
35.820–47.660: “Welche Sorte? Ich möchte gern Schokolade und Zitronen-Eiscreme.”
58.380–67.400: “Ich möchte gern eine sehr große Portion, die größte Portion, die du hast.”
The later Ich stays in the correct window. Inspector link:
http://localhost:3000/evaluation-inspector?sessionId=b819c026-4067-484a-8dfd-bd643b779f54&version=28

## 2026-10-10 detector language and audio-only scope

Prompt revision simple-errors-v10 replaces the transcript preferred-language help
exception with target-language-only error detection, ignoring all other languages.
Realtime now explicitly ignores capitalization, punctuation, and spelling errors
because it only hears audio. No evaluation rerun requested or performed.

## 2026-10-21 written conversation evaluation

ADR 0031 adds written_text_v1 for text sessions only. One structured text call
returns up to four supported/uncertain findings, validated against exact learner
message quotations. A bounded second attempt handles invalid output; messages
are never normalized. The writtenFindings artifact, written_text transcript source,
API output, review tutor, and inspector preserve modality. No audio/transcription
is used. Written runs remain measurement ineligible; diagnostics cannot publish.
Speech strategies/defaults and existing saved evidence are unchanged. Local fake
provider tests cover persistence/publication and evidence contracts; this does
not establish evaluator linguistic quality. Future evaluation refinement should
retain original messages, strategy revisions, and exact request/response traces.

Written smoke check: local hotel session c0027223-592e-4592-adb3-3482b8505584
completed both required goals and published v1 from two typed learner messages.
The initial written prompt produced a Spanish explanation despite the English
preference. written-errors-v2 now names the explanation and correction languages
explicitly in the developer instruction; diagnostic v2 completed with an English
explanation and Spanish quote/correction, preserving published v1. This bounded
check demonstrates execution/localization for one example, not broad linguistic
reliability. No audio calls were used. Do not promote writing into measurement
based on this check.
