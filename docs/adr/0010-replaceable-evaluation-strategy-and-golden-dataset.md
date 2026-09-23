# ADR 0010: Replaceable Evaluation Strategy and Golden Spoken Dataset

- Status: Accepted
- Date: 2026-08-29

## Context

The Phase 3 MVP needs conservative, reproducible post-session evaluation. The
selected first approach compares the live transcript with a new evaluation
transcript, discovers linguistic proposals from the complete transcript, and
uses targeted audio verification when the textual evidence is uncertain.

Speech-to-text can normalize learner errors or introduce errors, and this
pipeline may later be replaced by a full-session speech/audio evaluator. That
replacement must not require changes to Session, persistence, observations, or
client contracts. Evaluation quality also needs to improve without repeatedly
performing a live roleplay by hand.

## Decision

- Define an application-owned `SessionEvaluationStrategy` boundary. Every
  strategy consumes the same session evidence and returns an evaluation
  transcript, structured proposals, optional audio-verification results, and
  bounded provider metadata.
- Implement the MVP as a transcript-first strategy composed from separate
  transcription, proposal, audio-evidence, and audio-verification ports.
- Use `gpt-transcribe` as the default evaluation transcription adapter. Because
  it does not provide word timestamps, align its ordered transcript text to the
  persisted learner-turn boundaries using the live transcript only as an
  alignment reference. Mark this alignment as estimated and retain the distinct
  evaluation text; do not silently replace it with live text except when no
  evaluation text can be aligned to a turn.
- A future full-audio or speech-to-speech strategy may replace the MVP strategy
  behind configuration. It must still produce the application-owned result and
  pass the same validation and persistence rules.
- Treat audio as source evidence, transcripts and model output as untrusted
  interpretations, and unresolved audio-dependent proposals as `uncertain`.
- Verify uncertain audio in two stages: blind evidence extraction followed by
  a high-confidence acoustic forced choice. The application rejects
  written-only distinctions that spoken evidence cannot establish.
- Create a versioned golden spoken dataset with authoritative transcripts,
  expected observations, expected non-errors, and ambiguity annotations.
- Run provider-neutral contract tests on every change. Provider-backed golden
  runs are explicit because they use network access and incur model cost.
- Weight false-positive avoidance more heavily than exhaustive error recall for
  the MVP.

## Consequences

- Provider and modality changes stay behind one high-level boundary instead of
  leaking through domain records or HTTP contracts.
- The transcript-first strategy can be tested with deterministic fakes and the
  same spoken cases used for provider comparisons.
- Evaluation segments retain turn-level timeline positions, but their internal
  word timing is approximate when produced by `gpt-transcribe`. Uncertain
  linguistic proposals still require targeted checks against source audio.
- Synthetic recordings can bootstrap the harness, but human-spoken recordings
  and competent German annotation are required before the Phase 3 quality gate.
- Targeted audio verification cannot discover unknown pronunciation problems.
  Comprehensive pronunciation analysis remains an MVP non-goal.
