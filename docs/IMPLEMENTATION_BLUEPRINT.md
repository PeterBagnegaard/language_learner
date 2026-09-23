# MVP Implementation Blueprint

Status: approved for initial implementation  
Sources: `PRODUCT.md` and `ARCHITECTURE.md`  
Scope: implementation planning only; no application behavior is implemented here.

Implementation progress: Phase 0, Phase 1, and Phase 2 implementation and acceptance completed. Phase 3 is implemented; its quality gate remains pending human-spoken golden cases and an end-to-end retained-session run.

## 1. Constraints Carried Forward

- The backend is a modular monolith. Its modules are logical boundaries, not independently deployed microservices.
- Web and mobile use the same backend contracts. Pedagogy, task outcomes, evaluation, scheduling, learner state, AI tools, and shared tutor policy are backend-owned.
- Realtime conversation and post-session evaluation are separate paths with separate provider interfaces.
- Audio is source evidence. Live transcripts and evaluation transcripts are distinct and neither may silently become the other.
- AI output is an untrusted proposal until it passes schema, ownership, state, and application-rule validation.
- Evaluation proposals, verified observations, aggregated patterns, and review items are separate records with traceable evidence.
- Task success is deterministic at the application level where possible and independent of linguistic accuracy.
- Post-session work is asynchronous and must not block the realtime interaction.
- The MVP selects approximately 2–4 learning priorities per completed task.

The MVP explicitly excludes formal placement testing, comprehensive pronunciation or accent scoring, a complete course or grammar curriculum, complex gamification, social features, runtime image generation, many exercise types, sophisticated adaptive spaced repetition, precise mastery percentages, and exhaustive correction.

## 2. Core Domains

| Domain        | Owns                                                                                                                                  | Does not own                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Identity/Auth | Authentication boundary, authenticated learner identity, authorization checks                                                         | Learner pedagogy or provider credentials exposed to clients                              |
| Learner       | L1, L2, approximate level, tutor preferences, evidence-backed patterns                                                                | Precise proficiency scores                                                               |
| Task          | Roleplay and visual-description definitions, criteria, difficulty, target concepts, asset references                                  | Client-specific presentation or session outcome                                          |
| Session       | Lifecycle, turns, live/evaluation transcript references, structured events, criterion evidence, deterministic outcome                 | Final language judgments                                                                 |
| Realtime      | Provider session configuration, short-lived access, conversation policy, interaction-evidence tools, connection lifecycle integration | Linguistic error discovery, durable learner-model mutations, or authoritative evaluation |
| Evaluation    | Versioned evaluation runs, complete-transcript error discovery, proposal verification, structured observations, prioritization        | Direct overwrite of learner patterns                                                     |
| Review        | Review items, due queue, immediate retrieval, simple scheduling, attempts                                                             | Sophisticated adaptive scheduling                                                        |
| Learning      | Evidence aggregation from observations and attempts into simple pattern states; future-task reuse signals                             | A full curriculum or opaque mastery percentages                                          |
| Media         | Object references, upload/finalization, timestamp-addressable audio, image assets, retention/deletion                                 | Large blobs stored in relational rows                                                    |

Cross-cutting capabilities are schema validation, idempotency, background jobs, privacy/deletion, auditability, observability, and provider adapters.

## 3. Recommended Technology Stack

The default recommendation is an end-to-end TypeScript monorepo. It minimizes contract drift across two clients, the API, workers, provider adapters, and tests without moving domain decisions into shared UI code.

| Concern              | Recommendation                                                                                           | Rationale                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Runtime/tooling      | Node.js 24 LTS, TypeScript (strict), pnpm workspaces, Turborepo                                          | One language and reproducible tasks across apps/packages                                              |
| Web                  | Next.js with React                                                                                       | Mature web delivery, routing, accessibility, and server-rendering where useful                        |
| Mobile               | Expo + React Native                                                                                      | Fast iOS/Android MVP iteration and shared non-UI TypeScript contracts                                 |
| Backend              | NestJS using the Fastify adapter                                                                         | Explicit modules and dependency boundaries suit a modular monolith; Fastify provides a lean HTTP base |
| HTTP contracts       | OpenAPI generated by the backend; generated client package                                               | Backend remains contract authority and both clients consume the same API                              |
| Runtime schemas      | Zod at external/provider boundaries, mapped to domain commands                                           | Treats all client/model/provider data as untrusted                                                    |
| Database             | PostgreSQL                                                                                               | Relational integrity plus JSONB for bounded provider metadata and event payloads                      |
| Data access          | Drizzle ORM and SQL migrations                                                                           | Typed access while keeping constraints, indexes, transactions, and SQL visible                        |
| Background jobs      | `pg-boss`, run by a separate worker process from the same backend codebase                               | Durable jobs and retries without adding Redis for the MVP                                             |
| Object storage       | S3-compatible storage; local development via MinIO or an emulator                                        | Portable object references, signed access, lifecycle policies, and range reads                        |
| Realtime media       | WebRTC where provider/mobile support is proven; WebSocket fallback behind `RealtimeTutorProvider`        | WebRTC best fits low-latency duplex audio, but transport must not leak into domains                   |
| Authentication       | Clerk behind an application-owned authentication port                                                    | Provider code remains infrastructure; domains use internal user and learner IDs                       |
| Testing              | Vitest, Supertest, Testcontainers/PostgreSQL, Playwright for web, Maestro for a small mobile smoke suite | Covers domain rules, API integration, persistence, and critical client journeys                       |
| Observability        | OpenTelemetry, structured logs, correlation IDs, error tracking adapter                                  | Trace session and job failures without logging unrestricted transcript/audio content                  |
| Local infrastructure | Docker Compose for PostgreSQL and S3-compatible storage                                                  | Small, reproducible local dependency set                                                              |

`pg-boss` is an MVP simplification. A separate queue service is only warranted after measured throughput, isolation, or operational requirements demand it.

## 4. Proposed Repository Structure

```text
.
├── apps/
│   ├── web/                       # Next.js client
│   ├── mobile/                    # Expo / React Native client
│   ├── api/                       # HTTP + optional realtime gateway composition root
│   └── worker/                    # Background-job process composition root
├── packages/
│   ├── backend/
│   │   ├── auth/
│   │   ├── learner/
│   │   ├── task/
│   │   ├── session/
│   │   ├── realtime/
│   │   ├── evaluation/
│   │   ├── learning/
│   │   ├── review/
│   │   ├── media/
│   │   └── shared-kernel/         # IDs, clock, transactions; kept deliberately small
│   ├── database/                  # Schema, migrations, connection and test helpers
│   ├── api-client/                # Generated OpenAPI client; no handwritten pedagogy
│   ├── contracts/                 # Realtime/event schemas and stable transport DTOs
│   ├── config/                    # Typed configuration loading and validation
│   ├── observability/             # Logging, tracing, metrics primitives
│   ├── test-support/              # Factories and integration harnesses
│   └── ui-tokens/                 # Optional visual tokens only, not product behavior
├── infrastructure/
│   ├── compose.yaml
│   └── object-storage/
├── docs/
│   ├── adr/
│   └── IMPLEMENTATION_BLUEPRINT.md
├── PRODUCT.md
├── ARCHITECTURE.md
├── AGENTS.md
├── README.md
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

The backend packages are modules within one application and one transaction boundary. `apps/api` and `apps/worker` are two process entrypoints over the same modules, not separate services. Imports should follow the direction `interface/adapters -> application -> domain`; domain code must not import NestJS, database, transport, or AI SDK types.

Avoid a broad generic `shared` package. Only transport contracts, technical primitives, and visual tokens should cross app boundaries. Product rules stay in their owning backend module.

## 5. Initial Persistence and Event Requirements

The initial relational model should cover `learners`, `tasks`, `task_criteria`, `sessions`, `turns`, `session_events`, `evaluations`, `learning_observations`, `learning_patterns`, `review_items`, and `review_attempts`.

Implementation requirements:

- Use opaque IDs, UTC timestamps, foreign keys, explicit enums/check constraints where stable, and optimistic/version checks for mutable session state.
- Store model/provider payloads only in bounded JSONB columns; promote fields used for integrity, joins, filtering, or lifecycle rules to typed columns.
- Give each ingested realtime event a client/provider event ID unique within a session. Insert and processing must be idempotent.
- Make criterion completion unique per session and criterion, while retaining the evidence that supported it.
- Version evaluations per session and never destroy previous evaluation output during a rerun.
- Store observation evidence as validated references to turns, transcript/audio spans, events, or attempts.
- Keep every audio reference nullable and represent provider, object key, media type, duration, checksum, and retention state without exposing public bucket URLs.
- Use an outbox/job-enqueue transaction pattern when a state transition must reliably schedule follow-up work.
- Define legal session state transitions in the Session domain; reject tool events that are invalid for the current state.

## 6. Principal Flows

### Realtime session

1. The authenticated client requests a session for a learner and task.
2. The Session module validates ownership/task status and creates a `created` session.
3. The Realtime module builds provider configuration from backend-owned task, learner, policy, and tool definitions.
4. The backend returns only short-lived connection material or brokers the connection, depending on the transport decision.
5. Turns and provider/model tool requests are ingested as validated, idempotent session commands.
6. The Session module owns criterion completion and computes `completed`, `partially_completed`, `abandoned`, or `timed_out`.
7. Ending a session finalizes media metadata and atomically queues post-session work.

### Evaluation

1. A worker finalizes turns/media and produces a faithful timestamped evaluation transcript.
2. The evaluator scans the entire learner transcript and separately loads hints, task evidence, profile, and relevant prior patterns.
3. It produces structured proposals, then accepts, rejects, marks uncertain, or merges them against source evidence.
4. Schema-constrained output is validated against source evidence and application limits.
5. A versioned evaluation and observations are persisted transactionally.
6. The application selects approximately 2–4 priorities, then queues explanations/review creation and pattern aggregation.
7. Jobs are retryable and idempotent; failures leave inspectable status and can be replayed without duplicate durable results.

### Review and continuity

1. A priority observation creates an immediate productive-retrieval item plus simple due dates (initially immediate, 1 day, 7 days, then a coarse success-based interval).
2. Attempts retain the learner response, optional audio reference, result, confidence, and time.
3. Validated observations and attempts update evidence counts and a coarse pattern state (`new`, `learning`, `improving`, `stable`, or `uncertain`).
4. Task selection/configuration may later include a small set of eligible prior concepts to elicit naturally; clients do not decide this.

## 7. Decisions Required Before Feature Implementation

The following choices should be recorded as ADRs before their dependent phase begins.

| Decision                                 | Recommended MVP default                                                                                                    | Needed by                      | Validation needed                                                                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Realtime provider and topology           | OpenAI-direct WebRTC using backend-minted short-lived credentials, with validated event relay to the backend               | Phase 0 spike                  | Prove browser and Expo development-build support, tool-event delivery, interruption/turn-taking, and clean termination before Phase 1             |
| Audio capture/storage shape              | Private learner/agent session tracks plus relative turn timestamps and nullable future per-turn references                 | Phase 2                        | Web captures both tracks; mobile captures the learner track. Remote tutor-track export on native clients remains an evaluation-quality follow-up. |
| Authentication                           | Clerk; a provider adapter maps Clerk subjects to internal user IDs                                                         | Phase 0                        | Configure account deletion semantics, mobile deep links, authorized parties, and deployment origins                                               |
| API style                                | Versioned REST/OpenAPI for durable operations; realtime transport separate                                                 | Phase 1                        | Set error, pagination, idempotency-key, and compatibility conventions                                                                             |
| Evaluation transcription/model providers | One adapter implementation each, selected through configuration                                                            | Phase 3                        | Test mistake preservation, code switching, timestamps, structured-output reliability, cost/latency                                                |
| Data residency and retention             | Configurable 30-day default audio retention; private objects; signed, short-lived reads; session/account deletion workflow | Before storing real user audio | Product/legal decision on consent, regions, and transcript/evidence retention after audio deletion                                                |
| Review grading                           | Conservative structured model/rules result with `correct`, `incorrect`, and `uncertain`                                    | Phase 4                        | Decide when speech needs transcription/audio review and whether learners can self-correct                                                         |
| Explicit saved vocabulary representation | Keep it as a validated `user_saved_vocabulary` session event initially; ReviewItems reference that event                   | Phase 1                        | Confirm whether vocabulary later needs an independent lifecycle beyond review and evidence                                                        |
| Supported language pair(s)               | English L1 and German L2 for the first task set; generic BCP 47 language fields                                            | Phase 1                        | Prompts, fixtures, evaluation quality, and seeded tasks must test the generic model                                                               |
| Visual assets                            | Curated, licensed assets uploaded through an admin/seed workflow                                                           | Phase 6                        | Licensing, attribution, moderation, and image dimensions                                                                                          |
| Deployment platform                      | One region, API and worker from one artifact, managed PostgreSQL and S3-compatible storage                                 | Before shared environment      | Provider compatibility, secrets, migration and backup process                                                                                     |

The realtime topology is the highest-risk technical decision. A short executable spike precedes Phase 1. The web spike uses browser WebRTC APIs; the mobile spike uses an Expo development build with `react-native-webrtc` because Expo Go cannot load its native module. If direct OpenAI WebRTC cannot deliver audio, interruption, tool events, and clean termination consistently on both platforms, stop before Phase 1 and reconsider the gateway boundary without changing Session-domain contracts.

## 8. Explicit MVP Assumptions

- One learner profile per authenticated account is sufficient initially, but database ownership should not rely on that remaining true forever.
- Seeded, version-controlled task definitions are sufficient; an admin authoring UI is not part of the MVP.
- Languages and locales use BCP 47 tags, while stable concept keys are provider-independent strings.
- The first implemented and tested pair is English (`en`) as L1 and German (`de`) as L2; neither value is a domain default.
- A task definition is snapshotted or version-referenced when a session starts so later edits do not change historical evaluation.
- Task completion is computed from required criterion records and termination reason; confidence thresholds are backend configuration.
- Post-task evaluation may take seconds or minutes, so clients poll a stable status endpoint initially. Push notifications are not required.
- Review responses can be text or speech, but productive speech is preferred where client capability permits. The backend owns grading.
- Pronunciation remains a schema-compatible observation type but is not actively scored in the first vertical slice.
- Targeted audio verification is an extension point in the first evaluation implementation; full-session multimodal evaluation is not the default.
- Operational/admin actions use scripts or internal endpoints initially; no general admin product is implied.
- Audio expires after 30 days by provisional default. The duration is configuration, audio references remain nullable, and media deletion does not imply deletion of policy-permitted transcripts or evidence.

## 9. Phased Implementation Plan

Each phase should end with a demonstrable vertical outcome and contract/integration tests, not only isolated tables.

### Phase 0 — Foundations and risk spikes

- Record ADRs for the monorepo/stack, HTTP contract, authentication, realtime topology, media representation, and first language pair.
- Bootstrap workspace tooling, strict TypeScript, linting/formatting, test runners, configuration validation, Docker Compose, and CI.
- Prove a minimal browser and Expo development-build duplex-audio session with short-lived credentials and one structured tool event.
- Establish privacy-safe logging, IDs, clocks, error envelopes, and migration conventions.

Exit: both clients call a health/version endpoint; CI passes; the realtime spike resolves the transport decision.

### Phase 1 — Domain foundation

- Implement Learner, Task, TaskCriterion, Session, Turn, and SessionEvent modules and migrations.
- Seed a very small set of roleplay tasks for the chosen language pair.
- Implement profile/task APIs, session creation/read APIs, legal state transitions, ownership checks, and idempotent event ingestion.
- Define backend-owned schemas for all initial realtime events and deterministic task outcome rules.

Exit: API tests prove a learner can create a session, persist turns/events, satisfy criteria, and receive the correct outcome without any AI provider.

### Phase 2 — Realtime roleplay vertical slice

- Implement the selected `RealtimeTutorProvider`, backend policy/configuration builder, and short-lived connection flow or gateway.
- Add microphone/playback/connection lifecycle UI to web and mobile.
- Persist live transcripts, turn timing, hint/criterion/save/completion events, and media references.
- Finalize session/media state and enqueue evaluation without blocking the conversation.

Exit: web and mobile complete the same seeded spoken roleplay through shared backend behavior, including L1 help and recorded evidence.

### Phase 3 — Evaluation

- Record the replaceable evaluation-strategy boundary. Retain the versioned
  golden harness as representation infrastructure, while using representative
  per-conversation human review as the current quality workflow.
- Implement durable job execution, retries, status, and idempotency.
- Add faithful evaluation transcription and maintain the live/evaluation transcript distinction.
- Implement complete-transcript error discovery, proposal disposition, evidence validation, and versioned output.
- Enforce conservative schemas and selection of approximately 2–4 priorities.
- Add targeted audio retrieval hooks for uncertain/acoustic-sensitive spans.
- Snapshot versioned evaluator policies and persist safe structured traces for
  all five evaluation stages so retained sessions can be compared without
  repeating the roleplay.
- Keep developer judgments about useful, unimportant, incorrect, and missed
  findings separate from authoritative observations.
- Add a hybrid evaluator that runs blind learner-audio and
  transcript discovery in parallel, groups candidates into application-owned
  learner evidence episodes, and uses a separately configured adjudicator with
  bounded concurrency. Enforce active-episode output ownership and share
  acoustic disagreement across duplicate hypotheses. Use it as the experimental
  learner-review default with `communication_first_v1`, while explicitly
  excluding its observations from longitudinal progress measurement. Preserve
  both baselines as selectable diagnostic/configuration options.
- Support provenance-validated replay of a completed hybrid run's immutable
  transcript and discovery artifacts so adjudication changes can be compared on
  identical evidence without repeating provider discovery.
- Run repeatable golden evaluations that measure error preservation, false
  positives, proposal recall, correction quality, evidence alignment, and
  uncertainty handling without requiring a new live roleplay.

Exit: ending a session asynchronously yields traceable structured observations and a task outcome; reruns create a new evaluation version without duplication or data loss.

### Phase 4 — Post-task learning and review

- Generate concise explanations grounded in learner evidence.
- Implement immediate productive retrieval, ReviewItem and ReviewAttempt APIs, due queue, and the simple schedule.
- Build shared-flow web/mobile evaluation and review screens while retaining platform-native audio controls.
- Build an annotated conversation timeline with secure retained-audio playback,
  transcript following, and seekable accepted-observation markers. Internal
  diagnostics may reuse it to show all proposal dispositions.
- Preserve original audio evidence and create background AAC/MP4 playback
  derivatives for retained formats that are not portable across supported
  clients.
- Persist the platform clock method and uncertainty used for session-track
  alignment. Validate clock-based alignment across web, iOS, and Android before
  considering content-based/VAD calibration; VAD calibration is not MVP scope
  unless measurements demonstrate a material problem.

Exit: a learner retrieves each selected item immediately, later sees it due again, and stores a graded attempt as new evidence.

### Phase 5 — Learner continuity

- Aggregate observations and attempts into coarse, evidence-backed LearningPatterns.
- Detect repeated patterns and successful reuse without precise mastery percentages.
- Feed a bounded set of eligible patterns into later task/tutor configuration to create natural reuse opportunities.

Exit: the system can explain every pattern from source evidence and a later task can deliberately elicit a prior item.

### Phase 6 — Visual-description tasks

- Add private curated-image upload/seed support and signed delivery.
- Add visual-description definitions and target-concept metadata.
- Reuse the existing session, realtime, event, evaluation, review, and continuity paths.

Exit: both clients complete a visual-description task without a parallel pedagogy or evaluation implementation.

### Phase 7 — Production readiness for the prototype

- Implement session/account/media deletion and the agreed retention policy.
- Complete access controls, rate/size limits, storage encryption configuration, backups, migrations, and secret rotation.
- Add service/job dashboards and alerts for the minimum failure signals in `ARCHITECTURE.md`.
- Instrument the specified learning and secondary product metrics without using session duration as the primary success measure.
- Run accessibility, mobile interruption, degraded-network, provider-failure, and deletion tests.

Exit: all product and architectural MVP definitions of done are demonstrably covered.

## 10. First Implementation Slice

After the decisions in Phase 0, the first code slice should be provider-free:

1. workspace and local PostgreSQL setup;
2. Learner and Task migrations plus one roleplay fixture;
3. Session aggregate with explicit transition tests;
4. idempotent criterion-completion event ingestion;
5. deterministic task outcome calculation;
6. OpenAPI generation and one generated-client call from minimal web/mobile shells.

This slice tests the most important architectural boundary—shared backend-owned product behavior—without prematurely coupling the domain to a speech or AI provider.
