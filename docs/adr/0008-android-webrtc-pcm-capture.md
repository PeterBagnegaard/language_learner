# ADR 0008: Android Learner Recording From WebRTC Capture

- Status: Accepted provisionally
- Date: 2026-08-21

## Context

The Android Phase 2 client must send live microphone audio to OpenAI while retaining learner audio for later evaluation. Running `expo-audio` and WebRTC as two simultaneous microphone consumers was unreliable on the Android emulator: either consumer could acquire an ineffective capture path, producing sessions with no learner VAD or transcript.

## Decision

- Configure `react-native-webrtc` with a custom Android `JavaAudioDeviceModule`.
- Tap that module's PCM sample callback and write the same microphone capture used by WebRTC to a temporary PCM16 WAV file.
- Expose only `arm`, `stop`, and `remove` through a small React Native integration module. Keep upload, media-reference finalization, retention, and session behavior in existing application/backend boundaries.
- Generate the native Android integration through a tracked Expo config plugin because the native build directory is not committed.
- Register the recorder package before `react-native-webrtc` and construct the custom audio device from the React Native module initialization path. Creating it earlier from Android `Application.onCreate` binds WebRTC's audio thread checker to the main thread and causes a native abort when remote playout starts.
- Continue using `expo-audio` on iOS until that platform's retained-audio path is tested independently.
- Log stable recorder error codes and non-content lifecycle metadata. Do not log PCM samples or transcript content from this recorder.

## Consequences

- Android has one microphone capture rather than competing WebRTC and retention recorders.
- The retained learner file is uncompressed WAV and may be larger than the previous compressed recording. It remains temporary, is uploaded at session end, and is then removed from the app cache.
- Android native builds must run Expo prebuild after config-plugin changes.
- The implementation is coupled to the `react-native-webrtc` Android audio-device extension point behind the mobile integration boundary and must be revalidated when that dependency changes.
- Package order and module-thread initialization are correctness requirements for this integration, not only startup optimizations.
- A human-spoken emulator/device run is still required before Phase 2 acceptance.
