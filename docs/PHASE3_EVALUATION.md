# Phase 3 Evaluation

Status: implementation complete; acceptance pending human-spoken evidence

## Accepted approach

The MVP uses the `transcript_first_v1` strategy:

1. retain the realtime transcript as non-authoritative evidence;
2. transcribe the completed learner audio again;
3. contextually scan the complete evaluation transcript against adjacent turns
   and task intent;
4. audit the draft findings for missed utterances and independent linguistic
   mechanisms, recording an explicit per-domain decision for each learner
   utterance;
5. group each flagged utterance into one finding with independently classified
   annotations;
6. request blind targeted-audio extraction per annotation, followed by a
   separately labelled acoustic forced choice where needed;
7. when acoustic evidence resolves the only stated uncertainty, run one bounded
   linguistic reassessment; audio support alone never proves an error;
8. validate evidence and persist one versioned learning observation per
   accepted annotation;
9. select at most four recommendations.

The proposal-generation trace exposes both the initial contextual scan and the
coverage-audited replacement. This makes omissions such as an unclassified
word-order error or a contextually inappropriate but grammatical utterance
inspectable in the evaluation workbench.

Utterance findings remain the conversational review container, while their
accepted annotations are persisted as atomic observations for longitudinal
measurement. Recommendation ranking is applied to those atomic observations,
with a maximum of four selected review items.

`SessionEvaluationStrategy` is the replaceable application boundary. A future
full-audio or speech-to-speech evaluator can implement that boundary without
changing Session, Evaluation persistence, LearningObservation, or client API
contracts. See ADR 0010.

## Experimental realtime audio discovery

`realtime_audio_v1` is a diagnostic strategy under the same boundary. It:

1. creates an independent `gpt-transcribe` transcript;
2. groups obvious adjacent learner recording fragments into bounded evidence
   windows while preserving every original turn and interval;
3. replays the conversation chronologically to a server-side Realtime model;
4. supplies completed prior tutor turns as text and each learner window as a
   bounded audio excerpt plus its independent transcript;
5. forces one `submit_turn_inspection` call per learner evidence window with a
   bounded issue array (an empty array is an explicit clean result), plus a
   final `finish_evaluation` sentinel;
6. correlates tool events with the application-requested response, validates
   accepted calls, quarantines prose alongside a valid forced call, and fails
   visibly on prose-only or malformed output;
7. stores the raw calls in the proposal-generation stage trace; and
8. intentionally returns no proposals or observations during the spike.

Choose `realtime_audio_v1` in the evaluation inspector for a deliberately
selected diagnostic rerun. The strategy is persisted in that run's job payload,
so a shared worker can process both strategies without changing its default.
The committed learner default remains `transcript_first_v1` until representative
conversation reviews show that the new discovery path is reliable. A later
enrichment stage will turn reviewed raw opportunities into controlled
classifications, corrections, adjudicated observations, and recommendations.
See ADR 0019.

## Experimental hybrid discovery and adjudication

`hybrid_audio_text_v1` is a diagnostic-only strategy. It prepares one evaluation
transcript, creates application-owned learner evidence windows, and runs two
independent discovery branches concurrently:

- blind Realtime inspection of each active learner audio window, with the active
  transcript withheld; and
- causal transcript inspection of every learner window, with an explicit warning
  that transcription may have normalised the learner's wording.

The union is grouped into evidence episodes by learner source-turn identity.
Each episode supplies all of its audio and transcript hypotheses to a separately
configured `gpt-5.4-2026-03-05` adjudicator. Independent episodes run with
bounded configurable concurrency. A provider may only return evidence owned by
its active episode; preceding conversation remains context-only. One canonical
finding can contain several independently classified annotations.

Material transcript/audio disagreement applies to the episode rather than one
proposal copy, so disputed acoustic forms receive one consistent bounded check.
Ordinary deterministic adjudication and recommendation selection still run
afterwards. Detailed corrections and teaching can be generated later by the
interactive review tutor. Both discovery branches must complete, and the
strategy cannot publish a learner review. See ADRs 0021–0022.

The workbench can select the hybrid strategy. Its traces expose evidence
preparation, audio discovery, text discovery, candidate merge, linguistic
adjudication, audio verification, deterministic adjudication, and recommendation
selection. The rerun API also accepts a diagnostic-only, provenance-labelled
learner-turn transcript override for controlled machine-versus-reviewed-text
comparisons. The override does not mutate stored transcripts.

The inspector can also select a completed hybrid version as a persisted-evidence
replay source. This reuses its immutable machine transcript and audio/text
discovery candidates after session-evidence identity validation, while rerunning
episode grouping, adjudication, acoustic verification, and deterministic
selection. Use replay for controlled evaluator-code comparisons; select a fresh
run when discovery prompts or models have changed.

## Golden dataset (sidelined)

The harness remains available as infrastructure and representation proof, but
aggregate golden scoring is not the active quality gate. Current development
uses per-conversation human review in the evaluation inspector. A reviewed
evaluation version can be marked representative, creating a small manual
regression set without treating subjective feedback as evaluation truth. See
ADR 0014.

The versioned manifest is at `tests/golden/evaluation/v1/manifest.json`.

The classification-contract proof manifest is at
`tests/golden/classification/v1/manifest.json`. It exercises taxonomy v1 across
German, Spanish, Japanese, and Turkish, including ambiguous surface forms,
multiple acceptable repairs, explicit annotation coverage, and separate
recommendation expectations. It validates the representation only; it is not an
evaluator-quality score. ADR 0013 defines and records the completed migration
from free-form proposal and concept keys to application-owned proposal UUIDs
and controlled, multidimensional classification.

The evaluation manifest declares which linguistic domains were exhaustively
annotated, controlled expected phenomenon IDs, multiple acceptable repairs,
alignment uncertainty, and policy-specific recommendation expectations. Its
scorer reports detection, classification, alignment, and recommendation
quality separately. Timestamps help align occurrences but never serve as their
identity.

The initial cases cover correct speech, transcript normalization, accusative
grammar, successful and unresolved self-correction, permitted code-switching,
and verb-second word order. The initial audio is synthetic and exists to prove
the reusable harness. Human-spoken recordings annotated by a competent German
reviewer are required before the Phase 3 quality gate.

Provider-backed golden runs are explicit because they use the configured API
key and incur model cost. Ordinary unit tests use deterministic providers.

Run the dataset with:

```sh
pnpm evaluation:golden
```

Add `-- --assert` to apply the provisional synthetic thresholds. The runner
prints per-case transcripts, proposal dispositions, observations, and aggregate
detection precision/recall, hierarchical classification accuracy, alignment
accuracy, and recommendation recall. It does not mutate application persistence.

A deliberately selected retained session can be run without starting the full
outbox worker:

```sh
pnpm evaluation:run-session -- <session-id> <evaluation-version>
```

This command resolves only that exact pending outbox payload, preserving its
policy and prompt overlay. It mutates that evaluation version and sends its
retained learner audio to the configured providers without draining unrelated
historical jobs. The annotated web view at `/evaluation-inspector` then
displays the resulting transcript, every proposal disposition, and secure audio
playback. It uses the same contracts intended for the learner-facing Phase 4
conversation review.

The inspector also contains the developer evaluation workbench. It can rerun a
retained session with `balanced_v1` or `communication_first_v1`, add a bounded
developer prompt overlay, select and compare immutable evaluation versions, and
inspect the exact structured output of transcription, proposal generation,
targeted audio verification, deterministic adjudication, and recommendation
selection. New runs persist those traces; historical runs clearly report that
the trace was not recorded. Developer feedback can target an utterance finding
or one of its classifications and remains separate from evaluation truth.

The API persists an inspector rerun's `queued` Evaluation and outbox job in the
same transaction. The version is therefore visible before a worker claims it.
The inspector polls through queued and active states until completion or
failure; when a job remains unclaimed, it displays the exact one-shot command.

Inspector reruns are immutable diagnostic runs. Their success or failure does
not change learner session state or replace the current learner-facing review.
The worker honors the strategy and purpose stored in the outbox payload and
binds model, prompt/schema, policy, queue delay, and evidence identity before
the first provider request. The API's default review selection ignores
diagnostic versions; an explicit version remains inspectable.

## Track-alignment acceptance

New recordings persist the platform clock method and its measured uncertainty.
Before adding audio-content or VAD calibration, capture at least three sessions
on each of web, iOS, and Android and compare visible speech onset with the
corresponding turn marker in the inspector. Record both the persisted
uncertainty and the observed manual adjustment. Clock-based alignment is
adequate for the MVP when representative evidence seeks land within 300 ms or
within the persisted uncertainty, whichever is larger. A systematic failure of
that criterion is the trigger to revisit content-based calibration.

## Bootstrap measurement

On 2026-08-30, one historical run of the seven synthetic cases using `whisper-1`,
`gpt-5.4-mini`, and `gpt-audio-1.5` produced:

| Measure                               | Result |
| ------------------------------------- | -----: |
| Observation precision                 |   1.00 |
| Observation recall                    |   1.00 |
| Recommendation recall                 |   1.00 |
| Evaluation-transcript word error rate |  0.077 |

This is evidence that the harness and provider composition work, not a claim of
product quality. The set is small, synthetic, and was used while refining the
prompt and adjudication rules. Model output is also nondeterministic. The
quality gate therefore remains open until separately held-out, human-spoken
recordings are annotated and evaluated.

## Known first-slice limitations

- Complete PCM WAV tracks use the deterministic in-process slicer. Other
  retained audio formats use the FFmpeg segment adapter to produce a PCM WAV
  excerpt for targeted verification.
- Evidence spans use session-relative time. The audio adapter translates them
  to track-relative offsets with each recording's persisted `timelineStartMs`
  and clips requests to the actual track bounds before extraction.
- `gpt-transcribe` is the evaluation transcription default. It accepts the
  evaluator's error-preservation prompt plus expected-language hints, but does
  not return word timestamps. Its ordered transcript text is therefore aligned
  back onto persisted learner-turn bounds and explicitly marked as estimated;
  audio remains the source evidence for uncertain spans.
- Full-track transcription may use later speech while decoding earlier audio.
  Realtime discovery reveals its aligned text windows chronologically, but this
  does not make the transcription itself strictly causal.
- Blind audio extraction receives only languages and bounded preceding tutor
  context. It does not receive the disputed learner transcript, observed form,
  or expected form. The separate forced-choice check can return neither.
- Learner audio is downloaded once per job and reused for bounded excerpt
  extraction. Independent transcript-first checks run with concurrency three
  while preserving deterministic result order.
- Model, prompt, and estimated turn-alignment quality must be inspected across
  representative reviewed conversations rather than assumed.
- Comprehensive pronunciation discovery remains an MVP non-goal.
- A written-only difference such as whitespace inside an otherwise identical
  compound is rejected because spoken evidence cannot establish spelling.
- An issue proposal is rejected when its observed form is also listed among its
  acceptable expected forms.
- Provider requests retry transient network and 408/409/429/5xx failures up to
  three times without logging transcripts, audio, prompts, or credentials.

## Acceptance still required

- Review retained conversations with natural hesitation, different
  microphones, and accented English/German code-switching; mark a deliberately
  varied subset representative for manual regression checks.
- Run one retained web session and one retained mobile session through the
  worker, then verify evaluation versions, evidence timestamps, nullable audio
  behavior, and rerun idempotency in PostgreSQL/object storage.
