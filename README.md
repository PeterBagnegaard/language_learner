# Language Learner

Language Learner is a work-in-progress app for practising real conversations with
an AI tutor and learning from your own language use. You take a role in a scenario,
such as checking into a hotel or ordering food, and work towards concrete goals.
You can speak to the tutor or use the web app's written conversation mode, ask for
brief help in your preferred language, and review useful learning opportunities
after the conversation.

The review connects feedback to the original conversation. For spoken sessions,
you can replay the relevant audio alongside the transcript. You can also ask a
review tutor to explain a sentence or suggest a more natural expression, and save
words and phrases in a personal dictionary. The longer-term aim is to turn these
moments into retrieval practice and later reuse; review scheduling and that wider
learning loop are still being developed.

## How AI is used

### Conversation and evaluation have different jobs

During a spoken task, a Realtime model acts as the other person in the scenario.
It responds through WebRTC and uses function calls to propose completed task
goals and a natural ending. The backend validates these events and determines the
outcome from the task's required goals. This keeps communicative success separate
from grammatical accuracy, while most correction happens after the task.

### Realtime models also inspect recorded speech

The default spoken evaluator uses a Realtime model in a second role: as an audio
inspector for a completed conversation. It receives a recorded learner
contribution and returns structured error proposals through a function call.
It receives no transcript or text detector findings, so its hearing is independent
of those inputs. This explores speech details that transcription can lose or
normalize, such as word endings, pronunciation, and self-correction.

The same audio contribution is transcribed separately and examined by a text
model. A further model stage reconciles the two sets of proposals, combines
duplicates, and marks findings as supported, uncertain, or not an error. Learner
audio is grouped into contributions using recorded tutor boundaries, preserving
adjacent recording fragments and pauses.

```mermaid
flowchart LR
    A[Recorded learner contribution] --> B[Independent transcription]
    A --> C[Realtime audio inspection]
    B --> D[Text error detection]
    C --> E[Reconcile proposals]
    D --> E
    E --> F[Conversation review]
```

Written conversations use a simpler evaluation strategy: a structured text
analysis of the original messages, with findings checked against exact learner
quotations. No speech or transcription is inferred from typed messages.

### Model judgments remain inspectable

Evaluation is built around retained evidence and replaceable strategies. Runs
record model and prompt versions, stage inputs and outputs, source references,
usage, and timing. A developer inspector makes it possible to trace a finding
back to the audio or text that produced it and compare diagnostic runs without
replacing the learner's published review. Selected strategies also support
replaying saved intermediate results to isolate later-stage changes.

Structured outputs and source checks help catch malformed responses and invalid
evidence links; they do not prove that a linguistic judgment is correct. The
current audio-and-text and written evaluators remain experimental, expose
uncertainty, and do not update learner mastery or longitudinal progress. Other
selectable strategies explore controlled linguistic classification and targeted
audio verification.

## Engineering foundation

The project is a TypeScript monorepo with a Next.js web client, an Expo/React
Native mobile client, a NestJS API, PostgreSQL, and S3-compatible media storage.
Shared backend code owns task rules and evaluation orchestration, with AI
providers behind integration adapters. Background workers run evaluation outside
the live conversation path. Transactional job creation, idempotent commands, and
versioned results support retries and investigation of failures. The web client
currently has the most complete conversation-review experience.

Product behavior is defined in [PRODUCT.md](PRODUCT.md); system boundaries are
defined in [ARCHITECTURE.md](ARCHITECTURE.md). The [architecture decision
records](docs/adr/) explain the main implementation choices and tradeoffs.

## Current status

Phase 0 realtime acceptance passed on web, iOS, and Android. Phases 1 and 2 are
implemented and accepted. Phase 3 post-session evaluation is implemented and
operational behind a replaceable strategy boundary. The simple audio-and-text
evaluator is the experimental learner-review default; hybrid remains selectable.
Final evaluation quality acceptance is deferred, and these results are not yet
eligible for longitudinal progress measurement.

The project is now in early Phase 4. The web client has an annotated,
audio-synchronized conversation review and an interactive evaluation tutor.
Immediate productive retrieval, durable review items and attempts, a due-review
queue, simple scheduling, and the equivalent mobile review flow remain to be
implemented. See
[docs/PHASE2_REALTIME_ROLEPLAY.md](docs/PHASE2_REALTIME_ROLEPLAY.md),
[docs/PHASE3_EVALUATION.md](docs/PHASE3_EVALUATION.md), and
[docs/EVALUATION_PIPELINE_MEMORY.md](docs/EVALUATION_PIPELINE_MEMORY.md).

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

Or start the infrastructure, apply migrations, and run the web client, API, and
evaluation worker with one command:

```sh
pnpm dev:start
```

If a previous development process is stuck or left behind, use:

```sh
pnpm dev:restart  # stop this project's app processes, then start the stack
pnpm dev:stop     # stop app processes only; keep PostgreSQL and MinIO running
```

The equivalent commands are `./scripts/start-local.sh --restart` and
`./scripts/stop-local.sh`. Normal startup detects existing project processes and
asks for an explicit restart instead of launching duplicates. Restart stops the
whole app stack, including the worker, so avoid it during an evaluation you want
to finish. It preserves database and media volumes and does not kill unrelated
projects occupying the same ports. Ctrl-C also cleans up the app's watchers.

Use `pnpm dev:start -- --open` to also open the home and conversation pages in
your browser. The script prints the dashboard, practice, evaluation-inspector,
API-health, and MinIO-console URLs when it starts. Mobile development remains a
separate command because the iOS or Android target must be chosen explicitly.

The API reads configuration from the process environment. For local spike work, set `AUTH_MODE=development`; production rejects that mode. Clerk configuration is required when `AUTH_MODE=clerk`.

Post-session evaluation runs in the modular monolith's separate worker process.
`pnpm dev` starts the API, web client, and worker together so completed sessions
do not remain queued while the review page waits. Mobile development remains an
explicit platform command; to start every development entrypoint, including the
Expo server, use `pnpm dev:all`. To run only the worker, use:

```sh
pnpm dev:worker
```

The worker polls the transactional outbox, submits durable PostgreSQL-backed
jobs, reads retained learner audio from object storage, and persists versioned
evaluation output. It requires the evaluation model variables shown in
`.env.example`. New sessions use `simple_audio_text_v1` by default. Those results are shown in learner
reviews but are explicitly excluded from longitudinal progress measurement
while the evaluator remains experimental. Set `EVALUATION_STRATEGY` to retain a
transcript-first or Realtime baseline when needed.

The inspector also offers **Simple audio + transcript (errors only)**
(`simple_audio_text_v1`). It runs two independent window-level detectors and one
adjudicator, preserves uncertain findings, and includes suggested corrections
without controlled linguistic classifications. Expand each stage to inspect
exact inputs and outputs. Select a completed simple version under persisted
evidence replay to rerun only its
adjudicator. Reruns remain diagnostic. Set `EVALUATION_STRATEGY=simple_audio_text_v1`
in both API and worker configuration to use it for new learner sessions; the
simple pipeline is the default; hybrid remains selectable. See [ADR 0026](docs/adr/0026-simple-error-only-evaluation.md).

For an isolated local evaluator experiment, process only the version selected
in the inspector instead of draining every pending historical job:

```sh
pnpm evaluation:run-session -- <session-id> <evaluation-version>
```

This resolves the exact pending outbox payload, including its immutable purpose,
strategy, policy, and prompt overlay, and does not process jobs belonging to
other sessions.

Web runs at `http://localhost:3000` and the API at `http://localhost:3001`. A physical mobile device must use the development machine's LAN address in `EXPO_PUBLIC_API_URL`.

## Mobile development build

Mobile uses native WebRTC and native learner-audio recording, so it cannot run in Expo Go.

```sh
pnpm --filter @language-learner/mobile native:prebuild
pnpm --filter @language-learner/mobile ios
# or
pnpm --filter @language-learner/mobile android
```

For an Android emulator, use `http://10.0.2.2:3001` for the API and `http://10.0.2.2:9000` as the public object-storage endpoint. A physical device must use the development machine's LAN address for both values:

```sh
OBJECT_STORAGE_PUBLIC_ENDPOINT=http://10.0.2.2:9000 pnpm --filter @language-learner/api dev
EXPO_PUBLIC_API_URL=http://10.0.2.2:3001 pnpm --filter @language-learner/mobile dev
```

Android retained audio is tapped from the same native microphone capture used by WebRTC. To diagnose realtime input without writing the retained file, disable that tap:

```sh
EXPO_PUBLIC_API_URL=http://10.0.2.2:3001 \
EXPO_PUBLIC_ENABLE_LEARNER_AUDIO_RECORDING=false \
pnpm --filter @language-learner/mobile dev --clear
```

Follow [docs/PHASE2_REALTIME_ROLEPLAY.md](docs/PHASE2_REALTIME_ROLEPLAY.md) for the current acceptance procedure. [docs/REALTIME_SPIKE.md](docs/REALTIME_SPIKE.md) preserves the earlier transport-only evidence.

## Domain and realtime foundation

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

Run the explicit provider-backed spoken evaluation dataset with:

```sh
pnpm evaluation:golden
```

This command uses the configured OpenAI API key and incurs model cost. The
checked-in bootstrap audio is synthetic; see
[docs/PHASE3_EVALUATION.md](docs/PHASE3_EVALUATION.md) for measured results and
the remaining human-spoken acceptance work.

Evaluate exactly one retained session without dispatching the rest of the local
outbox backlog:

```sh
pnpm evaluation:run-session -- <session-id> <evaluation-version>
```

This sends that session's retained learner audio to the configured evaluation
providers and persists a new version, so use it only for a session whose audio
you intend to evaluate. Start the web client and open
`http://localhost:3000/evaluation-inspector?sessionId=<session-id>` to replay
available tracks with transcripts and proposal markers. Historical tracks with
unknown offsets are clearly marked and can be aligned with the per-track offset
controls. For playback in the Mac-hosted web browser, start the API with
`OBJECT_STORAGE_PUBLIC_ENDPOINT=http://localhost:9000` and reload the session in
the inspector. The Android-only `10.0.2.2` endpoint is reachable from the
emulator, not from the host browser.

The same inspector is the evaluator experiment workbench. Choose transcript-first,
Realtime discovery, or hybrid evaluation; choose a versioned policy; optionally add a
developer prompt overlay, and queue a diagnostic evaluation version. Diagnostic
runs remain inspectable but cannot replace the learner's published review or
change session state. Keep the worker running with `pnpm dev:worker` in a continuously
running environment, or use the exact-version command shown by the page for an
isolated local run. The queued version appears immediately and the page polls
through completion or failure before exposing all five stage traces. Previous versions remain
selectable for side-by-side comparison, and human feedback is stored separately
from accepted learning observations.

Retained formats that are not portable across supported browsers are preserved
as source evidence and normalized into an AAC/MP4 playback derivative:

```sh
pnpm media:normalize-session -- <session-id>
```

The command performs only local object-storage conversion; it does not send
audio to an AI provider.

### DBeaver connection

Connect DBeaver's PostgreSQL driver directly to the host port exposed by the development container:

- Host: `localhost`
- Port: `5432`
- Database: `language_learner`
- Username: `language_learner`
- Password: `local-development-only`
- SSL: disabled for local development

MinIO is available at `http://localhost:9000`, with its local console at `http://localhost:9001`.

### Personal dictionary

Open **Your dictionary** from the overview, or select a word in a completed
conversation review. Enable **Select multiple words** to save consecutive or
separated words, then create an entry or attach a form to an existing entry.
Forms such as `habe … gesehen` share the entry's description and notes. New transcript entries prefill the description with an editable example sentence. The editor
supports a bounded gap and a preview sentence. Matching is backend-owned and
uses the exact displayed transcript text.

Apply migrations with `pnpm db:migrate` before using the dictionary. The new
schema is `0025_personal_dictionary.sql`. Migration checksum failures indicate
pre-existing database/repository drift and must be reconciled without resetting
learner data or blindly replacing stored checksums.

Run `pnpm check` for type checks and unit tests. For persistence and ownership
verification, set `TEST_DATABASE_URL` to a disposable database whose name ends
in `_test`, then run `pnpm --filter @language-learner/api exec vitest run
src/dictionary/dictionary.integration.test.ts`. With the web dev server running,
`pnpm exec playwright test tests/dictionary-web.spec.ts` checks the editor and
transcript UI using isolated browser fixtures, including a narrow viewport.

### Written task conversations

Apply migrations with `pnpm db:migrate`, then choose **Write** on a task's practice
page (or add `mode=write` to its URL). The session URL retains `sessionId` for
refresh recovery. The API uses `OPENAI_TEXT_CONVERSATION_MODEL` and the worker
uses `OPENAI_WRITTEN_EVALUATION_MODEL`, both defaulting to `gpt-5.4-mini`.
Written feedback is experimental and does not update learner progress. ADR 0031
records the contracts and follow-up evaluation work.
