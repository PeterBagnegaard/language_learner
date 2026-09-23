# ADR 0011: Session Media Timeline and Annotated Playback

- Status: Accepted
- Date: 2026-08-31

## Context

Post-session evaluation produces timestamped transcript segments, proposals,
and observations. Learners should be able to replay retained conversation audio
and hear accepted observations in context. An internal evaluation inspector
also needs to expose uncertain and rejected proposals without confusing them
with verified learner errors.

Web currently retains separate learner and tutor tracks, while mobile retains a
learner track. Formats vary by platform. Existing media records store duration
but not the track's precise offset relative to the session evidence timeline.
Objects are private and the client has no playback operation.

## Decision

- Use one logical millisecond timeline per session for turns, transcript spans,
  proposals, observations, and media tracks.
- Store nullable `timeline_start_ms` and a required alignment quality of
  `exact`, `estimated`, or `unknown` on each media reference. Existing media is
  `unknown`; clients must disclose approximate alignment.
- For new MVP recordings, persist the clock evidence behind an estimated start:
  the alignment method and a nullable uncertainty in milliseconds. Web bounds
  start between the `MediaRecorder.start()` request and `onstart`; Android uses
  the first native PCM callback adjusted by its buffer duration; iOS bounds the
  stop operation and subtracts the recorder-reported media duration.
- Time realtime tutor turns from the WebRTC output audio buffer rather than
  response generation. `output_audio_buffer.started` establishes the audible
  start and `output_audio_buffer.stopped` or `output_audio_buffer.cleared`
  establishes the audible end. Treat that interval as a playback run: one run
  may contain several provider responses when a spoken response invokes a tool
  and its continuation is queued before the output buffer drains. Persist the
  run as one tutor turn, combining contributing response transcripts and their
  completed items in provider order. Audio generation may begin before the
  previous run stops, so generation and transcript events only mark a response
  as pending; the response IDs on subsequent buffer stop/start events establish
  the actual run boundary. An incomplete sibling item is excluded after normal
  playback; interrupted playback retains its partial transcript as explicitly
  interrupted evidence. Transcript-completion and
  response-completion events supply text and status, but are not playback
  timestamps.
- Do not add automatic speech-activity/VAD calibration in the MVP. Measure the
  clock-based offsets on web, iOS, and Android first. Add content-based
  calibration only if representative recordings regularly exceed the accepted
  alignment tolerance; keep it behind the media integration boundary if it is
  later required.
- Return media through an ownership-checked API operation that creates a
  short-lived signed GET URL. Do not expose durable storage credentials or an
  unsigned public location; the signed URL may contain the opaque storage path
  required for direct playback.
- Keep original retained formats as evidence. Generate a persisted AAC/MP4
  playback derivative when the retained format is not reliably playable across
  supported browsers. Store derivative state and its opaque object key on the
  media reference, select it behind the media integration boundary, and never
  expose that key to clients. Targeted segment extraction remains behind the
  media/evaluation integration boundary rather than in a client or domain
  model.
- Build reusable annotated-conversation presentation from backend contracts.
  The learner-facing view shows accepted observations; an internal diagnostic
  mode may additionally show uncertain and rejected proposals.
- Treat audio as nullable and expirable. Transcript and evidence review must
  degrade clearly when audio is deleted or unavailable.

## Consequences

- New recordings can synchronize multiple tracks and seek directly to evidence
  spans. Historical tracks remain reviewable with explicitly approximate manual
  alignment.
- Alignment quality is observable without implying sample-perfect timing. A
  missing platform confirmation falls back to the recorder request time and is
  stored without a numeric uncertainty.
- Tutor highlights now follow the interval during which the remote audio buffer
  was actually playing. This is playback-run-level timing: it deliberately
  avoids claiming exact response or word boundaries while the provider keeps a
  continuous output buffer active.
- Playback authorization and retention enforcement remain centralized in the
  backend and object storage.
- Playback derivatives follow the source audio's ownership, retention, and
  deletion lifecycle. A failed derivative must not replace or damage the
  retained source evidence.
- Supporting another codec or a future mixed conversation track does not change
  evaluation, observation, or client timeline contracts.
- The first inspector can become part of the Phase 4 product experience instead
  of being discarded, while diagnostic-only proposal states remain separate
  from verified learner feedback.
