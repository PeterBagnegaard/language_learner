# ADR 0003: Clerk Authentication Infrastructure

- Status: Accepted
- Date: 2026-08-16

## Context

The MVP needs web, mobile, and backend authentication without making identity-provider concepts part of the learning domain.

## Decision

Use Clerk for authentication. A Clerk adapter verifies requests and returns an application-owned authenticated principal containing an internal subject string. A later persistence adapter maps that subject to an internal user ID and learner ID.

No domain entity stores Clerk SDK objects or depends on Clerk claim shapes. Provider keys and authorized-party configuration are runtime infrastructure settings.

## Consequences

- Web and mobile may use their platform Clerk SDKs while the API uses `@clerk/backend`.
- Account deletion requires an explicit workflow linking Clerk deletion to internal account and media deletion.
- Tests use the authentication port, not Clerk network calls.
