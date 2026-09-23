# ADR 0007: Session Audio References and Upload Finalization

- Status: Accepted provisionally
- Date: 2026-08-21

## Context

Direct client-to-provider WebRTC keeps the backend out of the audio path. The application still needs private, timestamp-addressable source evidence without coupling the Session domain to a provider recording layout. Browser and native WebRTC libraries expose different recording capabilities.

## Decision

- Represent audio as private, session-owned `MediaReference` records with track kind, object-storage location, media type, duration, checksum, retention state, and configurable expiry.
- Use separate learner and tutor session tracks where the client can capture them. Turn timestamps are relative to the session and act as the initial segment index.
- Keep `Turn.audioReferenceId` nullable so later per-turn objects or targeted segments can be attached without changing the Session contract.
- Upload through short-lived S3-compatible PUT URLs. A reference becomes `available` only after the backend verifies object metadata and records finalization metadata.
- Configure the object-storage endpoint used by the backend separately from the public endpoint embedded in signed client URLs. They default to the same value, but emulators and physical devices require a client-reachable host.
- Mark unfinished references `failed` when the session ends. Session ending atomically creates an idempotent `evaluate_session` outbox entry; executing that job begins in Phase 3.

## Consequences

- The web client can record its local and remote tracks with `MediaRecorder` and upload them before ending the session.
- `react-native-webrtc` does not provide the browser `MediaRecorder` API. Android taps PCM from WebRTC's own audio device module so realtime transport and retention share one capture; iOS provisionally uses `expo-audio`. See ADR 0008.
- Native remote tutor-track export is not available through the current libraries. Mobile evaluation must tolerate that absent track and use the persisted tutor transcript; learner audio remains the source evidence required for language evaluation.
- Evaluation must tolerate absent audio and must continue to distinguish live transcripts from future evaluation transcripts.
- Object keys and bucket details remain internal; clients receive only a short-lived upload URL and sanitized media metadata.
