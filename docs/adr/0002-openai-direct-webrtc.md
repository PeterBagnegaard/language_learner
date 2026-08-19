# ADR 0002: Direct OpenAI WebRTC Realtime Topology

- Status: Accepted, conditional on Phase 0 spike
- Date: 2026-08-16

## Context

Realtime speech needs low latency on browsers and native mobile clients. Application session state must remain backend-authoritative, and standard API keys must never reach clients.

## Decision

Prefer direct client-to-OpenAI WebRTC. An authenticated backend endpoint creates an OpenAI client secret containing backend-owned session configuration. Clients use that short-lived secret for SDP exchange directly with OpenAI and use the WebRTC data channel for realtime events.

OpenAI session configuration, event parsing, and function-call protocol live behind an integration boundary. Function calls are proposals: durable application events are sent to and validated by the backend before persistence. The spike uses a non-durable test function only.

The decision becomes unconditional only after both web and Expo development builds prove bidirectional speech, interruption/turn-taking, function calls, and clean termination.

## Consequences

- The backend is outside the steady-state audio path but remains authoritative for application state.
- Expo Go is unsupported because the mobile transport requires `react-native-webrtc`; a development build and physical-device/simulator validation are required.
- A backend gateway remains the fallback if mobile WebRTC or evidence capture is unreliable.
