# Simple evaluation integration check — 2026-10-04

Session: `3cde220a-408b-4302-aa42-5a827dabb59d` (reviewed short ice-cream conversation).
Strategy: `simple_audio_text_v1`; diagnostic only, machine transcript, original audio.

Hypothesis: the three-stage contract runs end to end without classification,
correction generation, or dropping uncertain findings. This is an integration
check, not proof of linguistic quality or a controlled comparison with hybrid.

Budget: one fresh session run, at most two Realtime attempts per window, one
transcription and one text/adjudication call per applicable window; no prompt
optimization loop. Stop on provider/schema failure and inspect saved diagnostics.
A single adjudicator-only replay may verify replay integration if the fresh run
completes. Do not process unrelated queued jobs or replace the published review.

Inspect the article-ending example, preferred-language help requests, and the
acceptable payment phrase against the human notes only after the run. Never send
human notes or private intent to a provider. Check all window inputs/outputs,
uncertain decisions, candidate coverage, timing, and provider usage in saved traces.

Results will be recorded below after execution.

## First run: v19

Evaluation ID `68876aba-fcc2-49e8-b648-d0e7c7bbf909`. The existing background worker
claimed the exact queued diagnostic before the selected-session runner could.
It failed after two inspected windows, with no publication, in about 67 seconds
(19:40:14–19:41:21 UTC). Both failures were exact-excerpt validation: the model
wrapped otherwise literal excerpts in quotation marks. Saved raw inputs also
revealed current-profile Spanish conflicting with the saved German task.

Local regressions now accept only matching paired quotation wrappers (not changes
to the evidence), and select the task snapshot's language for transcription and
all three components. The prompts clarify that uncertain findings still require
specific evidence, and transcript spelling is not a speech error. First outputs
included speculative pronunciation claims; linguistic quality is not established.

After this contract audit, permit ONE additional fresh integration run (v20),
then stop fresh runs whether it succeeds or fails. This is not a controlled
quality comparison: language input and prompt revision changed together. The
remaining one adjudicator-only replay is permitted only after completion.

## Completed fresh run: v20; replay: v21

Both runs completed, with `publication_eligible=false` and
`measurement_eligible=false`. Published review v7 remained selected by the ordinary
review endpoint. No additional fresh runs were performed.

- v20: evaluation `8a2b46a5-ecde-4f54-a36d-f233035cc4a5`, 30.367 seconds from
  processing start to completion (excludes queue delay). Eight learner windows.
- v21: adjudicator-only replay of v20, 10.247 seconds processing; all eight text
  inspections and all eight audio inspections reused, with no detector calls.
- Models: text `gpt-5.4-mini`, audio `gpt-realtime-2.1-mini`, adjudicator
  `gpt-5.4-2026-03-05`; prompt revision `simple-errors-v2`, window revision
  `consecutive_learner_contributions_v1`, concurrency two windows. Policy snapshot
  is `balanced_v1` for compatibility; this strategy does not filter by that policy.

| v20 stage       | Requests | Failed attempts included | Reported total tokens | Sum of request durations |
| --------------- | -------: | -----------------------: | --------------------: | -----------------------: |
| Text detection  |        8 |                        0 |                 7,714 |                 20.508 s |
| Audio detection |       12 |                        4 |                16,960 |                 36.035 s |
| Adjudicator     |        2 |                        0 |                 3,191 |                 16.250 s |

Transcription is additional and is not included in this token/request table.
Summed durations overlap because requests run concurrently. Audio counts include
four malformed/unexpected-output attempts retained in the traces; each recovered
on its one bounded fresh-connection retry. No dollar cost is inferred from token
counts. Replay made two adjudicator calls, 3,168 reported tokens, 17.614 seconds
summed duration.

### Per-moment review

- Greeting: no findings in v20 (v19's text branch had proposed a language-switch
  error from its machine transcript; v19 never reached adjudication).
- Chocolate order: audio proposed a questionable word-formation issue; adjudicator
  retained it as uncertain. This is not established linguistic correctness.
- English strawberry help request and “You didn't translate it”: no error findings.
  Text classified both as help/setup. Some audio inspections reported unclear.
- Strawberry order: conflicting `Erdbeer`/`Erdbeere` reports preserved; two proposals
  merged into one uncertain finding. Neither source rewrote the transcript.
- `Ein große Portion`: MISSED. Machine transcript normalized it to `Eine`; the
  audio branch's hearing account was `Ah, große Portion bitte` with no error.
- `Das passt` and `in bar bezahlen`: no findings.
- Both completed versions retained the same two uncertain findings. Replay changed
  their explanatory prose, as expected for a new model response.

### Known quality limits and next work

Several Realtime responses claimed text-only/no-audio input despite request traces
and usage showing submitted PCM and nonzero audio tokens. Some audio descriptions
also included suggested alternatives despite the detection-only instruction.
Do not claim pronunciation quality or full instruction compliance from successful
schema validation. Inspect this acoustic behavior separately before tuning prompts
or changing models. The larger b819 conversation has not been run with the new
strategy. Current tests prove orchestration/contracts and publication isolation,
not linguistic quality.

The browser check confirmed uncertain findings, source proposal links, and exact
stage inputs/outputs. It exposed inspector polling that switched a pending selected
version back to the published review; polling now requests the selected version.
Long raw JSON also exposed horizontal overflow; stage payloads now wrap and scroll
within their cards. No human review labels were submitted by the test.

Final validation on 2026-10-05: `pnpm check` passed all 20 workspace tasks;
10 database integration tests were skipped because their test database was not
configured. `git diff --check` passed. The final browser check measured a 1280px
document width inside a 1280px viewport, confirming the overflow fix.
