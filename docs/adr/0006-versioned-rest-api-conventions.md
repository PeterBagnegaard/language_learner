# ADR 0006: Versioned REST API Conventions

Status: accepted  
Date: 2026-08-19

## Context

Web and mobile need one backend-owned contract for durable operations. Realtime media remains a separate transport, while session events crossing that boundary must still be validated and persisted through application commands.

## Decision

- Durable HTTP routes use versioned REST paths under `/v1`.
- The backend owns an OpenAPI document; generated clients will consume it once the initial Phase 1 shapes stabilize.
- Collection endpoints use opaque cursor pagination when pagination becomes necessary. Page-number semantics are not part of the contract.
- Mutation retries use an `Idempotency-Key` where the operation creates a new aggregate. Realtime event ingestion additionally requires a client/provider event ID unique within its session.
- Errors will use one application envelope containing a stable code, human-readable message, optional bounded details, and request/correlation ID. Provider errors are mapped rather than exposed directly.
- Compatible changes are additive within `/v1`. Removing or changing existing fields requires a new API version or an explicit migration window.

## Consequences

Clients share generated transport types without sharing backend product rules. Phase 1 implements a generated OpenAPI client, a common error filter, aggregate-creation idempotency, and idempotent session-event ingestion. Opaque cursor helpers remain deferred until a collection actually requires pagination.
