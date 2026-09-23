# ADR 0019: Realtime Audio Opportunity Discovery

- Status: Accepted for diagnostic spike
- Date: 2026-09-17

## Context

The transcript-first evaluator has become a multi-provider pipeline and can
miss speech evidence that transcription normalizes or discards, including
pronunciation, self-correction, hesitation, and the exact path through a spoken
repair. The application already has a replaceable `SessionEvaluationStrategy`
boundary, but its alternative audio strategy had not been implemented.

Provider function-call arrival time is not a reliable evidence timestamp. Tutor
responses after a learner turn are also unnecessary to decide what was present
in that learner turn and risk introducing hindsight. Independent transcription
can itself be wrong, so it must remain supporting evidence rather than ground
truth.

## Decision

- Add the configurable `realtime_audio_v1` strategy alongside
  `transcript_first_v1`; keep transcript-first as the committed default during
  validation.
- Run the Realtime evaluator server-side through an OpenAI integration adapter.
  Provider events and types do not enter the domain boundary.
- Replay evidence chronologically. Supply tutor turns as text. For each learner
  turn, supply an application-bounded learner-audio excerpt, its independent
  `gpt-transcribe` text, and only task/context evidence available through that
  point. Never supply future turns while inspecting the active turn.
- Make the application-owned active evidence window authoritative for evidence
  identity. The provider no longer repeats a turn ID in tool arguments; the
  application binds each accepted call to the window and retains all source
  turn IDs.
  Treat provider call arrival time only as an operational diagnostic.
- Restrict each window to one forced `submit_turn_inspection` function call
  containing a bounded array of probable learner problems or genuine
  target-language knowledge gaps. An empty array explicitly represents a clean
  window. Correct, natural task steps must not be recorded merely as positive
  examples. Discovery must not propose corrections or assign controlled
  linguistic classifications.
- Require a final, content-free `finish_evaluation` function call so incomplete
  runs fail visibly.
- Keep the complete detector instructions at session scope. Per-response work
  directives are supplied as application context because Realtime
  `response.create.instructions` would replace, rather than extend, the session
  instructions. Correlate tool calls and completion with the created response
  ID and fail on malformed calls, unsupported tools, missing forced calls, or
  prose-only responses. If a response contains the one valid forced call plus
  ordinary content, quarantine and ignore the ordinary content while recording
  the protocol violation in the protected run trace.
- During the first spike, persist raw opportunities only inside the versioned
  proposal-generation trace and return no evaluation proposals or learning
  observations. Promotion requires a later enrichment, classification,
  adjudication, and recommendation stage.
- Convert excerpts to mono 24 kHz PCM inside the media adapter. Do not log raw
  audio, unrestricted transcripts, credentials, or provider prompts in normal
  worker logs.

## Consequences

- The two evaluator approaches can be compared without deleting the existing
  pipeline or changing client contracts.
- The Realtime model can inspect pronunciation, self-repair, fluency, and other
  audio details while retaining chronological task context.
- Evidence-window quality is now a direct input to discovery quality. Padding
  is capped at adjacent learner windows, and overlap uncertainty is retained,
  but representative web, iOS, and Android sessions must still be inspected
  before making this strategy the default.
- Raw diagnostic opportunities are not yet learner-facing. The separate
  enrichment stage remains necessary for stable cross-language classification
  and longitudinal learner measurement.
- Provider use incurs Realtime audio-input cost in addition to independent
  transcription cost.
