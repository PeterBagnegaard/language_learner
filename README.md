# Language Learner

An evidence-based spoken language-learning product. Product behavior is defined in `PRODUCT.md`; system boundaries are defined in `ARCHITECTURE.md`.

## Current status

Phase 0 realtime acceptance passed on web, iOS, and Android. Phase 1 is complete: the provider-free learner, task, session, turn, and session-event domains are persisted behind the versioned API, with strict event contracts, ownership checks, idempotent writes, deterministic outcomes, and a generated client used by web and mobile. Phase 2 is next.

## Prerequisites

- Node.js 24 LTS
- pnpm 10.17.1 through Corepack
- An OpenAI API key with Realtime access
- Xcode or Android Studio plus an Expo development build for mobile validation
- Docker-compatible container tooling for the local PostgreSQL and MinIO services

## Setup

```sh
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

Start local infrastructure separately:

```sh
docker-compose -f infrastructure/compose.yaml up -d
pnpm db:migrate
```

The API reads configuration from the process environment. For local spike work, set `AUTH_MODE=development`; production rejects that mode. Clerk configuration is required when `AUTH_MODE=clerk`.

Web runs at `http://localhost:3000` and the API at `http://localhost:3001`. A physical mobile device must use the development machine's LAN address in `EXPO_PUBLIC_API_URL`.

## Mobile spike

The mobile spike uses native WebRTC and cannot run in Expo Go.

```sh
pnpm --filter @language-learner/mobile native:prebuild
pnpm --filter @language-learner/mobile ios
# or
pnpm --filter @language-learner/mobile android
```

Follow [docs/REALTIME_SPIKE.md](docs/REALTIME_SPIKE.md) for the acceptance procedure and evidence status.

## Phase 1 foundation

The initial SQL migrations are in `packages/database/migrations/`. Backend-owned product rules live in `packages/backend/`; clients must not reimplement them. The first seeded task uses English (`en`) as L1 and German (`de`) as L2, while language fields remain generic BCP 47 tags.

The migration runner records checksums in `app_schema_migrations` and serializes concurrent migration attempts with a PostgreSQL advisory lock. To run the persistence integration tests locally, create the isolated database once and pass its URL explicitly:

```sh
docker-compose -f infrastructure/compose.yaml exec postgres \
  createdb -U language_learner language_learner_test
TEST_DATABASE_URL=postgres://language_learner:local-development-only@localhost:5432/language_learner_test \
  pnpm --filter @language-learner/api test
```

The test harness refuses to truncate a database unless its name ends in `_test`.

The backend-owned OpenAPI document is generated at `apps/api/openapi.json`; the corresponding web/mobile client is generated in `packages/api-client/src/generated/`. Regenerate and build both artifacts after changing a durable API contract:

```sh
pnpm generate:api
```

Run all checks, including the PostgreSQL integration flow, with:

```sh
TEST_DATABASE_URL=postgres://language_learner:local-development-only@localhost:5432/language_learner_test \
  pnpm check
```

### DBeaver connection

Connect DBeaver's PostgreSQL driver directly to the host port exposed by the development container:

- Host: `localhost`
- Port: `5432`
- Database: `language_learner`
- Username: `language_learner`
- Password: `local-development-only`
- SSL: disabled for local development

MinIO is available at `http://localhost:9000`, with its local console at `http://localhost:9001`.
