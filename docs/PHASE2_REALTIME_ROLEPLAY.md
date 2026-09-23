# Phase 2 Realtime Roleplay

Status: implementation and human-spoken acceptance complete.

## Implemented vertical slice

- Web and Expo/React Native use the same generated API and the same seeded English-L1/German-L2 roleplay.
- The backend builds tutor policy and provider-neutral tools, mints short-lived OpenAI credentials, owns session state, and validates every proposed structured event.
- OpenAI realtime transcripts and timing events are mapped at the integration boundary and persisted as live session evidence.
- Web records learner and tutor session tracks. On Android, retained learner audio is tapped from the same native capture used by WebRTC; iOS provisionally uses `expo-audio`. Media uses private S3-compatible objects, configurable 30-day retention, and nullable turn references.
- Session ending finalizes unfinished media state and atomically creates an idempotent `evaluate_session` outbox entry. Phase 3 will execute that job.

## Validation evidence

| Target               | Result                     | Evidence                                                                                                                                                                                                      |
| -------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web                  | Passed                     | Live OpenAI WebRTC run persisted learner/tutor turns and a backend-validated hint event, finalized both audio tracks, ended the session, and created one evaluation job.                                      |
| Android native build | Realtime audio path passed | A 130.5-second spoken run used one WebRTC capture, persisted learner/tutor turns, produced a 2,088,684-byte PCM WAV, uploaded and finalized it, and logged no capture, recorder, or playback-underrun errors. |
| iOS native build     | Passed                     | Simulator build linked and compiled both native modules. Direct speech, interruption, tool relay, and clean termination were already accepted in the Phase 0 iOS transport run.                               |
| Mobile spoken task   | Passed                     | An iOS simulator run completed all four criteria, recorded an L1 hint and explicit vocabulary save, finalized learner audio, ended naturally, and created one evaluation job.                                 |

The combined Android WebRTC and learner-recording path has now captured usable
learner turns and finalized retained audio. A later acceptance run exposed a
separate response-orchestration defect: every tool result requested a new model
response immediately, allowing responses to overlap or end before the final
spoken acknowledgement. The shared OpenAI integration now waits for the
originating response and all of its tool outputs, requests exactly one
continuation, reports the provider's actual completion status, and ends a
completed task only after the final tool-free response. Later spoken runs
verified this behavior.

Subsequent Android attempts showed that simply changing recorder startup order
did not eliminate the microphone conflict. The client no longer opens
`expo-audio` as a second Android microphone consumer. A native WebRTC audio-device
callback now writes the exact PCM capture being sent through WebRTC to a WAV
file. A human-spoken run validated continuous conversational input and retained
audio upload. A later run completed all four criteria.

That run also exposed a learner transcription equal to the configured
transcription prompt and one tutor utterance that ended mid-sentence near a tool
call. The provider transcription prompt is now a short description of the
recording context. The shared OpenAI integration normalizes completed learner
transcripts, filters an exact prompt echo from UI and persistence, and emits a
content-free `transcription_prompt_hallucination` diagnostic. Response creation,
completion status, tool-call observation, tool-output submission, and
continuation decisions now emit response/call-ID diagnostics on both clients.
Learner speech that starts while a tutor response is active now emits an
explicit `learner_interruption` diagnostic containing only provider IDs and the
provider-relative audio start time.

An Android smoke test then exposed a native `Wrong thread` abort when applying
the OpenAI SDP answer. The custom audio device had been constructed from
`Application.onCreate`, so its playout thread checker was bound before WebRTC
owned the device. The recorder package now initializes first on React Native's
native-module thread. A post-fix emulator run reached remote playout and
microphone capture, remained alive, finalized a 22.75-second WAV, uploaded it,
removed the temporary file, and ended the application session cleanly.

A later Android acceptance run completed all four task criteria, saved
`Waffel`, finalized a 123.92-second learner recording, and created one
evaluation job. It also showed that a natural closing response can finish with
provider status `incomplete`; the client previously waited for another
`completed` response and kept the microphone open for about 29 additional
seconds. Once the backend has accepted `complete_task`, both `completed` and
`incomplete` tool-free closing responses now end the application session.
`failed` and `cancelled` responses do not count as successful natural endings.
Later runs verified the shutdown change and recorded the required hint evidence.

A subsequent 4/4 Android run verified the revised shutdown path. The fourth
criterion was persisted at 07:31:37.875 UTC, `complete_task` was accepted at
07:31:52.454, the one intended closing tutor turn was persisted at
07:31:53.864, retained audio finalized at 07:31:55.071, and the application
session ended at 07:31:55.139. No transcript was persisted after session end.
The delay before `complete_task` remains tutor-orchestration latency rather than
post-session audio leakage.

A later iOS acceptance run completed all four criteria, recorded a requested
translation hint, saved `Becher`, finalized learner audio, and ended without a
post-session transcript. The learner interrupted buffered tutor audio after the
provider had already emitted `response.done`, exposing an observability race:
the integration had cleared its active response at generation completion and
therefore omitted the content-free interruption diagnostic. The integration now
correlates the learner's `input_audio_buffer.speech_started` event with WebRTC's
subsequent `output_audio_buffer.cleared` response ID, while retaining the
immediate active-response diagnostic and suppressing duplicates. A subsequent
spoken web check emitted exactly one content-free interruption diagnostic for
each of three interrupted response IDs, including the `response.done`-before-
buffer-clear ordering that exposed the race.

ADR 0009 moves linguistic error discovery entirely into post-session
evaluation. The realtime tutor no longer produces `learning_candidate` events,
so candidate capture is not part of Phase 2 acceptance.

The Android emulator needs **Extended Controls → Microphone → Enable Host Microphone Access**. `OBJECT_STORAGE_PUBLIC_ENDPOINT` must be reachable from the client: use `http://10.0.2.2:9000` for Android Emulator, `http://localhost:9000` for an iOS simulator, or the development machine's LAN address for a physical device.

## Accepted mobile verification procedure

1. Start PostgreSQL and MinIO, apply migrations, and start the API with the correct public object-storage endpoint.
2. Start the Expo development client with the matching client-reachable API URL.
3. Tap **Start roleplay** and complete the ice-cream order in German: choose flavour and size, acknowledge the price, and complete the purchase.
4. During the task, ask one short English question, explicitly ask to save one German word, and interrupt one tutor response once.
5. Confirm learner and tutor turns appear, a hint and structured evidence are recorded, all four criteria eventually complete, and the session ends naturally.
6. Confirm `learner_audio recording finalized` appears. In DBeaver, verify the session is ended, turns/events exist, the media reference is `available`, and exactly one `evaluate_session` outbox row exists for the session.

If realtime speech fails while native recording is active, stop before Phase 3 and revisit native audio capture. A missing native tutor recording alone is not foundational because tutor text is persisted and learner audio remains available as source evidence.

## Android microphone-conflict diagnostic

Earlier Android tests opened simultaneous `expo-audio` and WebRTC microphone
sessions, produced a native microphone-conflict warning, and intermittently
failed to relay learner speech. Android now records through WebRTC's existing
capture. Keep the following switch to disable only retained-file writing while
diagnosing the emulator or realtime transport.

To isolate WebRTC capture, restart the mobile bundler with retained learner recording disabled:

```sh
EXPO_PUBLIC_API_URL=http://10.0.2.2:3001 \
EXPO_PUBLIC_ENABLE_LEARNER_AUDIO_RECORDING=false \
pnpm --filter @language-learner/mobile dev --clear
```

Start a short roleplay, wait for `Status: connected`, and say `Ich möchte ein Schokoladeneis.` The evidence should show `Learner audio recording disabled (diagnostic)`, learner speech start/stop, the learner transcript, and a completed tutor response. `learner_audio recording finalized` is intentionally absent in this mode. This is an isolation test only, not Phase 2 acceptance.

## Android recorder diagnostics

The in-app evidence list reports recorder/upload failures with stable `E_...`
codes. Native lifecycle and error details are available without logging audio or
transcript content:

```sh
adb logcat -s WebRtcPcmRecorder
```

A healthy retained-audio run logs `RECORDER_ARMED`,
`WEBRTC_AUDIO_CAPTURE_STARTED`, `PCM_CAPTURE_STARTED`, and
`RECORDER_FINALIZED`. `E_RECORDER_NO_AUDIO` means WebRTC delivered no PCM samples;
`E_WEBRTC_AUDIO_INIT`, `E_WEBRTC_AUDIO_START`, and `E_WEBRTC_AUDIO_RUNTIME`
identify native capture failures; `E_RECORDER_WRITE` and
`E_RECORDER_FINALIZE` identify local-file failures.

After an Android connection starts, the client now inspects the first two
seconds of PCM from WebRTC's existing microphone capture. The in-app evidence
reports whether capture started and samples arrived, warns when the section is
silent, and identifies a persistent high-level monotone. The emulator's missing
host-microphone route produces a repeatable approximately 220 Hz tone; that
warning directs the tester to **Extended Controls → Microphone → Enable Host
Microphone Access**. This is diagnostic only and does not add a second audio
consumer or retain additional audio.

Realtime orchestration diagnostics appear in the in-app evidence list and the
client console with a `[realtime]` prefix. They contain provider response/call
IDs, statuses, counts, transition decisions, and interruption timing, but no
transcript or tool argument content. A filtered prompt echo appears as `Transcription prompt
hallucination filtered` and is neither displayed as a learner turn nor persisted
as session evidence.
