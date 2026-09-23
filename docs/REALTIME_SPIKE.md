# Realtime WebRTC Spike

Status: passed on web, iOS, and Android. The Phase 1 gate is open.

This document preserves the historical Phase 0 transport spike. The in-memory spike endpoints and UI have since been replaced by the durable Phase 2 roleplay described in `docs/PHASE2_REALTIME_ROLEPLAY.md`.

## Scope

This spike proves only the direct client-to-OpenAI transport decision. It does not implement a learner profile, task, evaluation, review, recording, or durable persistence.

The backend creates an application-owned in-memory spike session and mints a short-lived OpenAI client secret. Audio then flows directly between each client and OpenAI. The data channel carries provider events. The single test function is relayed to the backend, validated, deduplicated within the application session, and acknowledged to the model. Ending closes tracks, the data channel, the peer connection, and the backend spike session.

## Acceptance procedure

Run the API and one client with `OPENAI_API_KEY` configured. For each platform:

1. Start the spike and grant microphone permission.
2. Confirm the evidence log reaches `connected`, receives a remote audio track, and records speech start/stop events.
3. Speak and confirm an audible model response.
4. Speak over a model response and confirm the log records an interruption while the response is active.
5. Say “record the spike event” and confirm `Function call validated by application backend` appears.
6. End the spike and confirm `Application session ended cleanly` appears with no continuing microphone indicator or audio.
7. Repeat after a failed/abandoned connection to check cleanup and reconnection.

Record the device/OS/browser and result in the matrix below. Do not mark a capability as passed from source inspection alone.

## Evidence matrix

| Platform                       | Duplex speech | Turn interruption | Function event | Clean end | Evidence status                                                                                                                                     |
| ------------------------------ | ------------- | ----------------- | -------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web                            | Passed        | Passed            | Passed         | Passed    | Automated Chromium run on macOS, 2026-08-16; remote playback and provider events observed                                                           |
| Expo iOS development build     | Passed        | Passed            | Passed         | Passed    | iPhone 17 Pro simulator, iOS 26.5, 2026-08-19; native speech/response, interruptions, backend-validated function call, and clean end observed       |
| Expo Android development build | Passed        | Passed            | Passed         | Passed    | Android 36 ARM emulator, 2026-08-19; learner speech, audible tutor responses, interruption, backend-validated function call, and clean end observed |

The web acceptance uses a spoken PCM fixture injected as a browser `MediaStream`; the application still invokes the normal `getUserMedia` boundary. This makes audio timing and interruption reproducible without depending on macOS microphone automation. A physical microphone/audibility check remains part of platform QA, but the automated run proves outbound speech recognition, inbound audio playback, interruption events, backend-validated function calling, and termination.

Run it with:

```sh
PLAYWRIGHT_FAKE_AUDIO_FILE=/absolute/path/to/spoken-pcm.wav pnpm test:realtime:web
```

## Known platform constraints

- Mobile requires an Expo development build. Expo Go cannot load `react-native-webrtc`.
- The latest community config plugin accepts Expo SDK 57 through its peer range, but its published compatibility table currently names SDK 56 as the newest explicit pairing. Native prebuild succeeds on SDK 57; binary/device behavior remains an acceptance gate.
- The community config plugin adds camera permission on iOS and Android even though this spike requests audio only. Before production, replace or narrowly patch that configuration so the product does not request an unused permission.
- A physical device cannot use `localhost` for the API; set `EXPO_PUBLIC_API_URL` to a reachable LAN or tunnel address and configure allowed origins/network policy accordingly.
- Native microphone permissions are compiled into the development build, so permission changes require a rebuild.
- Android Emulator 37 zeroes host audio input unless it is launched with `-allow-host-audio`. Even with that flag, acceptance requires a real host-microphone signal; macOS synthesized speaker output is not automatically looped into the microphone input.
- Remote audio routing, interruption behavior, Bluetooth/headset routing, backgrounding, and app interruption are native-platform concerns and must be tested on real iOS and Android devices before the topology is considered proven.
- The spike does not record audio. Recording/export and timestamp alignment remain a separate Phase 2 decision gate.
- The in-memory spike session store is deliberately non-durable and must not be reused as the Phase 1 Session domain.

## Checks completed on 2026-08-16

- All TypeScript checks passed for API, web, mobile, and the OpenAI integration package.
- Seven unit tests passed: three provider-event/function-output tests and four backend configuration/session-safety tests.
- Production builds passed for the API, web app, shared integration package, and mobile TypeScript bundle boundary.
- Expo SDK 57 public configuration and native iOS/Android prebuild completed, including the WebRTC plugin. CocoaPods installation could not run because CocoaPods and full Xcode are absent; Android compilation could not run because the Android SDK/JDK toolchain is absent.
- The API loaded `OPENAI_API_KEY` from the interactive shell, started successfully, and minted a short-lived OpenAI client secret without returning or logging the standard API key.
- The automated web acceptance passed in Chromium: outbound spoken PCM generated learner speech events; remote audio playback started; interruption was detected during an active response; the provider function call was validated through the backend; and the application session ended cleanly.
- A rejected web or mobile connection now closes local media, data-channel, and peer resources and attempts to terminate its application session, allowing a clean retry.
- Repository type checks, seven unit tests, all production builds, formatting, and Git whitespace checks passed after the live run.

## Native retry on 2026-08-19

- CocoaPods 1.17.0 installed the iOS native dependencies, including `react-native-webrtc`/JitsiWebRTC.
- Xcode 26.6 built the iOS development app successfully for an iPhone 17 Pro simulator running iOS 26.5.
- The iOS runtime established the direct OpenAI WebRTC connection, received a remote audio track, observed learner speech and tutor response events, detected interruptions, validated `record_spike_event` through the application backend, and ended the application session cleanly.
- JDK 17 and the installed Android SDK built the Android debug APK successfully with Gradle (455 tasks).
- An Android 36 ARM development emulator launched the app successfully. The runtime acquired the microphone stream, received the OpenAI SDP answer and remote audio track, opened the data channel, reached `connected`, and ended cleanly through the backend.
- The Android Studio-launched emulator completed the manual microphone pass after **Extended Controls → Microphone → Enable Host Microphone Access** was enabled. The run observed learner speech, audible tutor responses, an interruption during an active response, backend validation of `record_spike_event`, and clean termination.

## Architecture impact

No specification change is currently required. The live web and native connection results support the direct WebRTC topology and provider boundary already recorded in `ARCHITECTURE.md` and `IMPLEMENTATION_BLUEPRINT.md`. The unused camera permission and Android emulator audio flag are integration/test-environment concerns, not domain-boundary changes.

The web, iOS, and Android acceptance runs passed the matrix, so the Phase 1 implementation gate is open.
