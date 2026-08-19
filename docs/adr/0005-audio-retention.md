# ADR 0005: Configurable 30-Day Audio Retention

- Status: Accepted provisionally
- Date: 2026-08-16

## Context

Audio is source evidence but is sensitive and need not remain as long as transcripts or derived learning evidence.

## Decision

Set the provisional default audio retention period to 30 days through validated configuration. Store private object references, never public media URLs. Audio references are nullable and carry retention/deletion state. Support deletion by session and account, and allow audio deletion without deleting policy-permitted transcripts, evaluations, or learning evidence.

## Consequences

- Expiry jobs must be idempotent and tolerate already-missing objects.
- Production launch still requires legal/product decisions for consent, residency, and which derived artifacts may outlive audio.
- Code must not assume that historical sessions still have playable audio.
