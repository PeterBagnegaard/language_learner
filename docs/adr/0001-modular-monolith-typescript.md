# ADR 0001: TypeScript Modular Monolith

- Status: Accepted
- Date: 2026-08-16

## Context

Web and mobile must share backend-owned product behavior. The MVP does not justify distributed services.

## Decision

Use a pnpm/Turborepo TypeScript monorepo with Next.js, Expo/React Native, and a NestJS/Fastify backend. The API and worker are separate process entrypoints over the same backend modules and relational transaction boundary. PostgreSQL, `pg-boss`, and S3-compatible object storage are the initial persistence services.

Domain code must not import framework, database, transport, Clerk, or OpenAI SDK types. Provider adapters point inward through application-owned ports.

## Consequences

- Contracts and tooling can be shared without moving pedagogy into clients.
- Module boundaries require import rules and tests because process boundaries do not enforce them.
- A service may be extracted later only for measured operational reasons.
