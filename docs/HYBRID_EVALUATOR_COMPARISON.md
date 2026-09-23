# Hybrid evaluator comparison

Date: 2026-09-21

This report compares `hybrid_audio_text_v1` with the repaired
`transcript_first_v1` and `realtime_audio_v1` baselines on the two reviewed
conversations in `tests/reviewed/evaluation/v1/manifest.json`.

The comparison is qualitative. The reviewed manifest is deliberately not a
complete golden dataset, and unannotated moments are not certified error-free.
The baseline runs used `balanced_v1`; the hybrid runs used
`communication_first_v1`, so the comparison is useful but not a perfectly
controlled strategy-only experiment.

## Runs

| Session                                | Strategy         | Version | Runtime | Raw/final result                                                           |
| -------------------------------------- | ---------------- | ------: | ------: | -------------------------------------------------------------------------- |
| `3cde220a-408b-4302-aa42-5a827dabb59d` | transcript first |       8 |    83 s | 2 proposals, 2 accepted                                                    |
|                                        | realtime audio   |      10 |    16 s | 4 raw opportunities; intentionally no final proposals                      |
|                                        | hybrid           |      12 |    93 s | 6 candidates, 5 proposals, 3 accepted, 1 rejected, 1 merged                |
| `b819c026-4067-484a-8dfd-bd643b779f54` | transcript first |       5 |   154 s | 2 proposals, 1 accepted, 1 uncertain                                       |
|                                        | realtime audio   |       8 |    33 s | 22 raw opportunities; intentionally no final proposals                     |
|                                        | hybrid           |      10 |   220 s | 29 candidates, 13 proposals, 4 accepted, 5 uncertain, 1 rejected, 3 merged |

The Realtime baseline is a discovery-only diagnostic. Its zero persisted
proposals and observations do not mean it found nothing; its raw opportunities
are stored in the proposal-generation trace.

## Conversation `3cde…`

### Transcript first

- Correctly found the explicit request for the German word for “strawberry.”
- Incorrectly treated “You didn't translate it” as a learner pragmatic error,
  although it was a justified repair after the tutor failed to translate.
- Missed the audio-only `Ein große Portion` agreement error.
- Missed the uncertain/incomplete `Erdbeer` form.

### Realtime audio

- Found the vocabulary request and `Erdbeer`.
- Also proposed a written-form issue for `Schokoladeeis`, which is not a safe
  spoken-language finding, and repeated the false interpretation of “You didn't
  translate it.”
- Missed `Ein große Portion`.

### Hybrid

- Correctly found the vocabulary request.
- Correctly stopped the transcript candidate “You didn't translate it” from
  becoming a final proposal.
- Recovered the audible incomplete `Erdbeer` form, but promoted it with medium
  importance and high confidence even though the human review marks it as
  mumbled and low priority.
- The audio branch noticed a possible article problem around the portion
  request, but heard `Ah, große Portion` rather than `Ein große Portion`; the
  adjudicator then dropped it. The important agreement error therefore remains
  missed.
- Produced two accepted observations for the same strawberry vocabulary gap,
  plus a third merged copy. Candidate deduplication is insufficient.
- Correctly left `in bar bezahlen` unflagged, matching the reviewed decision.

Result: materially better than transcript-first on contextual precision and
better than raw Realtime on selectivity, but duplicate handling and acoustic
precision still distort the final learner record.

## Conversation `b819…`

### Transcript first

- Correctly found the contextual item-choice problem in `eine kalte Milch`.
- Missed the audible adjective ending in `eine kalt Milch` because transcription
  normalized it.
- Left the long final explanation uncertain and did not produce a learning
  observation for its definite word-order and missing-verb problems.
- Missed the audible superlative and relative-clause-marker problems because the
  transcript normalized both.

### Realtime audio

- Generated 22 raw opportunities and had substantially higher recall than the
  transcript-only path.
- Correctly noticed the item-choice problem, the malformed superlative, and
  problems in the long final explanation.
- Was far too noisy: it penalized Danish setup speech, acceptable fragments,
  `Einmal Eiscreme`, `Wie viel kleiner?`, and `vale`, and made several inaccurate
  claims about what was spoken.

### Hybrid

- Correctly accepted the contextual `kalte Milch` item-choice problem.
- Recovered the malformed superlative and missing relative marker from audio,
  but kept the proposal uncertain instead of producing a final observation.
- Correctly accepted both the subordinate-clause word-order problem and missing
  predicate in the long final explanation. This is the clearest improvement over
  transcript-first.
- Correctly prevented `Einmal Eiscreme`, `Wie viel kleiner?`, the connected
  three-euro contribution, and `vale` from becoming accepted observations.
- Still missed the audible adjective inflection in `eine kalt Milch`.
- Incorrectly accepted a German word-order observation (`hören mich`) for the
  Danish setup turn. Other duplicate proposals for the same turn were sent to
  audio verification and correctly heard `kan du høre mig`, but the accepted
  duplicate was not audio-verified. This is a cross-candidate consistency bug,
  not an absence of good audio evidence.
- Produced duplicate observations for the missing predicate in the long final
  explanation.
- Some audio candidates remain over-sensitive to hesitation, concise spoken
  contributions, and task relevance rather than actual learner-language issues.

Result: the hybrid path substantially improves useful recall without exposing
all Realtime noise, but one serious false positive and duplicate observations
mean it must remain diagnostic-only.

## Latency

The two discovery branches ran concurrently as intended:

- `3cde…`: audio discovery 11.6 s; text discovery 11.6 s.
- `b819…`: audio discovery 25.1 s; text discovery 25.1 s.

The bottleneck is linguistic adjudication, not discovery:

- `3cde…`: 69.3 s adjudication, 9.8 s targeted audio verification.
- `b819…`: 174.7 s adjudication, 14.1 s targeted audio verification.

The long conversation therefore took about 220 seconds end to end. Candidate
volume (29 candidates) currently expands adjudication latency and duplication.

## Decision and next repairs

Keep `hybrid_audio_text_v1` as the preferred experimental direction, but do not
make it learner-facing or the production default yet. Preserve both baselines.

Repair in this order:

1. Group candidates by evidence window and semantic issue before adjudication.
   The judge must make one decision per issue cluster, not independent decisions
   for near-identical candidates.
2. Propagate branch disagreement to every candidate in the cluster. Any proposed
   target-language form contradicted by blind audio must require verification;
   no duplicate may bypass it.
3. Apply verified audio evidence cluster-wide, then create at most one final
   observation per distinct issue and evidence span.
4. Tighten audio discovery to report linguistic evidence rather than task
   compliance, harmless hesitation, or acceptable language switching.
5. Improve audio-only morphology checks for short contrasts such as `Ein` versus
   `Eine` and `kalt` versus `kalte`, while retaining uncertainty when acoustics
   are weak.
6. Reduce latency by adjudicating deduplicated issue clusters in bounded parallel
   batches. Re-evaluate model size only after candidate volume is controlled.
7. Re-run both conversations under the same policy before making a promotion
   decision.

## Repair implementation and controlled replay (2026-09-21)

The repair described in `HYBRID_EVALUATOR_REPAIR_HANDOFF.md` is implemented
behind the diagnostic `hybrid_audio_text_v1` strategy. Discovery candidates are
now grouped into application-owned learner-turn episodes. Each episode is judged
once with preceding context only, strict active-evidence IDs, bounded configurable
parallelism, per-request diagnostics, one canonical finding, and shared acoustic
verification. Detailed tutoring remains on demand in the review UI.

The inspector and rerun API now support provenance-validated replay of a
completed hybrid version's immutable machine transcript and discovery candidates.
This makes adjudicator changes comparable without paying for or varying upstream
transcription/discovery. Session turn/media identity is hashed and validated by
both API and worker. Replay provenance and discovery-configuration hashes appear
in the execution snapshot and transcription trace.

Attempted runs:

| Session                                | Version | Mode                               | Result                                                                     |
| -------------------------------------- | ------: | ---------------------------------- | -------------------------------------------------------------------------- |
| `3cde220a-408b-4302-aa42-5a827dabb59d` |      13 | fresh repaired hybrid              | OpenAI transcription HTTP 429                                              |
| `b819c026-4067-484a-8dfd-bd643b779f54` |      11 | fresh repaired hybrid              | OpenAI transcription HTTP 429                                              |
| `3cde220a-408b-4302-aa42-5a827dabb59d` |      14 | replay v12 transcript + candidates | replay stages succeeded; OpenAI Responses HTTP 429 at episode adjudication |
| `b819c026-4067-484a-8dfd-bd643b779f54` |      12 | replay v10 transcript + candidates | queued for the same controlled comparison                                  |

The v14 trace proves that replay used the saved v12 transcript and candidates,
formed four stable evidence episodes, and made no transcription or discovery
provider request. At that point it could not establish repaired linguistic
quality because the provider account rejected every adjudication request.
Versions 13 and 11 were superseded and removed from the pending outbox; the
later completed runs are recorded below.

## Completed repaired runs after provider credit restoration

Provider credit was restored later on 2026-09-21. The finalized controlled
replays and one fresh end-to-end run per conversation then completed:

| Session                                | Controlled replay | Fresh repaired hybrid |
| -------------------------------------- | ----------------: | --------------------: |
| `3cde220a-408b-4302-aa42-5a827dabb59d` |  v15 (source v12) |                   v16 |
| `b819c026-4067-484a-8dfd-bd643b779f54` |  v12 (source v10) |                   v13 |

The first fresh b819 attempt returned a malformed Realtime tool payload in one
window. The strategy failed without publication. Its single bounded retry
completed. This is still a provider-output reliability defect to address.

### Structural result

- 3cde produced four episodes in both controlled and fresh runs; b819 produced
  eleven controlled episodes and ten fresh episodes.
- No same-passage duplicate proposal survived episode canonicalization.
- The Danish opening in b819 was acoustically contradicted. It remained only an
  uncertain, non-recommended proposal in the controlled run and disappeared in
  the fresh completed run.
- Parallel linguistic adjudication wall time was about 20.4 s / 76.9 s for the
  controlled runs and 29.2 s / 58.1 s for the fresh runs (3cde / b819).
- Fresh discovery branch wall time was about 14.0 s for 3cde and 28.3 s for
  b819. Fresh b819 audio verification added about 16.1 s.

### Quality result against the reviewed transcripts

The repair improves ownership and removes the known duplicate/verification
bypass, but recall and semantic discrimination remain insufficient:

- 3cde correctly found the explicit “strawberry” retrieval gap, but incorrectly
  treated “You didn't translate it” as another learner retrieval gap. It did not
  surface the uncertain, mumbled, low-priority `Erdbeer` form and missed the
  supported `Ein große` agreement issue. It correctly left the accepted variant
  `in bar bezahlen` unflagged.
- b819 correctly found the misleading `kalte Milch` lexical choice and the long
  breakdown around returning the ice cream. It also surfaced uncertainty around
  the superlative pronunciation/form in the fresh run.
- b819 still missed `kalt` → `kalte` and the missing relative marker around
  `du hast`. `Welche Sort` remains a linguistically and acoustically uncertain
  reduced form that warrants inspection rather than an automatic error. The
  reviewed manifest explicitly does not require ordinary spoken `möcht` to be
  flagged and accepts the Spanish `vale` switch. The machine transcript
  normalized several genuinely disputed forms, and fresh audio discovery did
  not reliably restore them.
- The controlled long-clause proposal was incorrectly rejected by the
  deterministic “written-only” rule because the expected-form placeholder
  `dass du ... kannst` normalized to the same letters as `dass du kannst`.
  The fresh run accepted the passage, but this deterministic bug remains.
- `Einmal Eiscreme` and the price-response ending generated low-value uncertain
  findings, showing that naturalness/disfluency filtering still needs work.

These runs are now sufficient for architectural and quality review. They support
the episode-ownership direction, but not promotion of hybrid to the production
default.

## Reliability and evidence repair comparison (2026-09-22)

The focused repair in `HYBRID_EVALUATOR_RELIABILITY_HANDOFF.md` is implemented.
Hybrid remains diagnostic-only and neither baseline nor the production default
was changed.

### Final comparison runs

| Session                                | Controlled downstream replay | Fresh repaired hybrid |
| -------------------------------------- | ---------------------------: | --------------------: |
| `3cde220a-408b-4302-aa42-5a827dabb59d` |           v17, replaying v16 |                   v18 |
| `b819c026-4067-484a-8dfd-bd643b779f54` |           v14, replaying v13 |                   v19 |

The controlled replays exercise the repaired adjudication, targeted audio
verification, and annotation-level deterministic decisions against fixed source
evidence. They do not claim to test the changed Realtime discovery context. The
fresh runs exercise the complete pipeline, including chronological context and
new evidence windows.

Developmental b819 runs v15, v17, and v18 are not quality-comparison results:

- v15 failed visibly when one Realtime response reached
  `incomplete/max_output_tokens`. That condition is now an output-contract
  failure with exactly one fresh-connection retry, covered by a mocked test.
- v17 exposed two empty annotation explanations. The generation JSON schema is
  now aligned with the non-empty Zod contract instead of repairing model output.
- v18 named a preceding turn outside the episode's permitted causal context.
  Invalid IDs are now removed and recorded in episode diagnostics; they cannot
  authorize a finding or transfer ownership.

No failed run published partial hybrid observations.

### Per-moment result

For 3cde:

- The explicit strawberry vocabulary request is the only accepted observation
  in both v17 and v18.
- “You didn't translate it” is correctly treated as continued assistance after
  tutor failure, so the previous duplicate strawberry gap is gone.
- `Erdbeer` remains uncertain and low priority, matching the cautious reviewed
  judgment rather than being forced into a confirmed error.
- Fresh blind audio heard `Ein große Portion bitte` and discovery/adjudication
  carried the agreement issue forward. The targeted forced choice found some
  support for `ein`, but only at 0.45 confidence and could not rule out an
  indistinct `eine`; the annotation therefore remains uncertain. This is an
  acoustic-resolution limitation, not a discovery miss.
- `in bar bezahlen` remains unflagged and no new false positive was accepted.

For b819:

- The Danish setup, accepted `vale` switch, `Wie viel kleiner?`, and
  `Einmal Eiscreme` do not become standalone final findings.
- The three adjacent price fragments now form one bounded evidence window. The
  judge sees `Ich habe Geld, aber nur drei Euro` as one connected contribution,
  returns `acceptable`, and creates no fragment-only accusation.
- Blind audio hears `kalt Milch`, but the learner immediately continues with
  `Einmal Eiscreme`. The canonical episode retains the item-choice/self-repair
  issue as uncertain; it still does not isolate the adjective ending as a
  trusted observation.
- Blind audio hears the size passage as `größte größte Portion, die du hast`.
  This captures repetition but normalizes both the reviewed malformed
  superlative and the disputed relative marker. The adjudicator consequently
  returns no finding. The residual miss is primarily acoustic recognition,
  followed by adjudication correctly declining an unsupported hypothesis.
- The long final explanation survives as one canonical finding with two
  independently accepted annotations. The subordinate-clause word-order issue
  is no longer rejected by the placeholder/written-only rule.
- The remaining uncertain `Aber du hast jetzt ...` finding is
  communication-relevant but acoustically unstable (`gemerkt` versus
  `gemacht`). It is not promoted to an accepted observation.

The existing fresh blind traces directly answer the three requested acoustic
checks (`Ein große`, `kalt Milch`, and the superlative/relative-clause passage),
so no additional paid diagnostic requests were made.

### Reliability and annotation behavior

- Realtime invalid JSON, schema-invalid arguments, missing/wrong calls, and
  `incomplete/max_output_tokens` are distinguished in diagnostics. Only bounded
  output-contract failures receive one retry, and successful windows are not
  rerun.
- Invalid tool calls are acknowledged with content-free unsuccessful output.
  Both attempts, response/call identifiers, usage, duration, and schema issues
  are retained when available.
- Discovery waits for all in-flight windows before a failed branch is finalized;
  completed-window diagnostics are retained and partial hybrid publication stays
  prohibited.
- Adjudication is persisted per annotation. One accepted annotation can survive
  beside an uncertain or rejected sibling without promoting that sibling.
- Acoustic support resolves only the acoustic reasons it actually answers;
  linguistic, intent, and naturalness ambiguity remain explicit.

### Timing and usage

| Session/mode    | Active lifecycle | Discovery branch wall | Linguistic adjudication | Audio verification | Unique HTTP / Realtime responses | Summed request time | Input / output tokens |
| --------------- | ---------------: | --------------------: | ----------------------: | -----------------: | -------------------------------: | ------------------: | --------------------: |
| 3cde v17 replay |           56.6 s |            0 s replay |                  51.0 s |              4.8 s |                            6 / 0 |              78.2 s |        23,063 / 6,476 |
| 3cde v18 fresh  |           71.7 s |                14.1 s |                  50.5 s |              4.3 s |                           18 / 8 |             139.7 s |       66,361 / 12,902 |
| b819 v14 replay |           71.1 s |            0 s replay |                  58.2 s |             11.2 s |                           19 / 0 |             178.3 s |       67,359 / 15,301 |
| b819 v19 fresh  |           92.5 s |                22.0 s |                  54.3 s |             10.8 s |                          28 / 11 |             231.2 s |      121,676 / 20,157 |

Summed request duration is intentionally larger than wall time because discovery
and episode adjudication run concurrently. Active lifecycle excludes queue delay;
the earlier failed developmental runs are not folded into these latency figures.

### Stop-point assessment

The required reliability and evidence-ownership outcomes are met: no Danish
error, no duplicate strawberry repair gap, no connected-price fragment error,
retained independent long-clause findings, no placeholder rejection, and bounded
recovery for invalid Realtime output. Short morphology remains uncertain or
missed when audio models normalize it. The hybrid pipeline should remain
diagnostic-only pending Astra/user review; the next improvement should target
acoustic recognition of short contrasts rather than add more downstream
classification complexity.
