# ARCHITECTURE.md

## 1. Architecture Goal

The system must support both web and mobile clients without duplicating core product logic.

Pedagogical behavior, learner state, task state, evaluation, review scheduling, and AI orchestration must live in shared backend services.

Web and mobile are clients of the same platform.

> No pedagogical business logic should exist exclusively in the web or mobile client.

---

## 2. High-Level Architecture

```text
┌──────────────────┐       ┌──────────────────┐
│     Web App      │       │    Mobile App    │
└────────┬─────────┘       └────────┬─────────┘
         │                          │
         └────────────┬─────────────┘
                      │
             HTTPS + realtime
                      │
             ┌────────▼────────┐
             │   Platform API  │
             │ + Realtime GW   │
             └────────┬────────┘
                      │
        ┌─────────────┼────────────────┐
        │             │                │
        ▼             ▼                ▼
   Task Domain    Session Domain   Learner Domain
        │             │                │
        └─────────────┼────────────────┘
                      │
            ┌─────────▼─────────┐
            │ AI Orchestration  │
            └───────┬─────┬─────┘
                    │     │
        conversation│     │evaluation
                    ▼     ▼
             Realtime AI  Evaluation Pipeline
                               │
                               ▼
                        Learning Observations
                               │
                               ▼
                          Review Domain
```

This diagram shows logical boundaries, not necessarily separate deployable microservices.

For the MVP, a modular monolith is acceptable and likely preferable.

---

## 3. Core Architectural Principles

### 3.1 Shared backend domain

The following must not be implemented independently in web and mobile:

- task definitions;
- task completion logic;
- learner model updates;
- session event interpretation;
- evaluation rules;
- review scheduling;
- learning-item lifecycle;
- AI tool definitions;
- prompt/policy configuration where shared behavior is required.

### 3.2 Clients remain replaceable

The backend should not depend on assumptions specific to:

- browser UI;
- iOS;
- Android;
- one frontend framework.

### 3.3 Conversation and evaluation are separate concerns

The realtime path is optimized for:

- low latency;
- natural turn-taking;
- conversational understanding;
- anxiety reduction.

The evaluation path is optimized for:

- faithful evidence;
- conservative judgment;
- reproducibility;
- traceability;
- pedagogical usefulness.

The system must not assume that the same model/provider must always perform both jobs.

### 3.4 Evidence must remain traceable

A learning observation should be traceable to one or more of:

- learner turns;
- transcript spans;
- audio spans;
- hint events;
- task events;
- review attempts.

### 3.5 AI judgments are proposals, not unquestioned state changes

LLM output should be validated against schemas and application rules before changing durable learner state.

---

## 4. Suggested MVP Deployment Shape

Use a modular monolith unless scale or operational needs justify separation.

Possible deployment units:

```text
web client
mobile client

backend application
  ├── auth
  ├── task module
  ├── session module
  ├── learner module
  ├── evaluation module
  ├── review module
  └── AI orchestration module

relational database
object storage
background job runner
```

A separate realtime gateway may be introduced if required by the speech provider or transport design.

Do not introduce distributed microservices solely for conceptual cleanliness.

---

## 5. Core Domain Model

### 5.1 Learner

Represents persistent learner preferences and accumulated evidence.

Conceptual fields:

```text
Learner
- id
- primary_language
- target_language
- approximate_level
- tutor_preferences
- created_at
- updated_at
```

### 5.2 Task

Represents a reusable speaking activity.

```text
Task
- id
- type
- title
- scenario
- learner_role
- agent_role
- objective
- difficulty
- task_definition
- asset_reference?
- active
```

### 5.3 TaskCriterion

Represents an explicit success condition.

```text
TaskCriterion
- id
- task_id
- key
- description
- required
```

### 5.4 Session

Represents one learner attempt at one task.

```text
Session
- id
- learner_id
- task_id
- status
- started_at
- ended_at
- task_outcome
```

Possible session states:

```text
created
active
ending
awaiting_evaluation
evaluating
review_ready
completed
failed
```

### 5.5 Turn

Represents one learner or agent contribution.

```text
Turn
- id
- session_id
- speaker
- started_at_ms
- ended_at_ms
- detected_language
- live_transcript
- evaluation_transcript?
- audio_reference?
- metadata
```

`audio_reference` must be nullable.

### 5.6 SessionEvent

Represents structured evidence emitted during a session.

```text
SessionEvent
- id
- session_id
- turn_id?
- event_type
- event_payload
- created_at
```

Initial event types:

```text
hint_used
learning_candidate
task_criterion_completed
user_saved_vocabulary
task_completion_requested
language_switch
```

### 5.7 Evaluation

Represents one version of post-session analysis.

```text
Evaluation
- id
- session_id
- version
- status
- created_at
- model_metadata
```

Evaluations should be versionable so the system can later re-run analysis without destroying prior output.

### 5.8 LearningObservation

Represents a verified finding from evaluation.

```text
LearningObservation
- id
- evaluation_id
- learner_id
- type
- concept_key?
- observed_form?
- expected_form?
- confidence
- importance
- evidence
- recommended_for_review
```

Possible types:

```text
grammar
vocabulary_gap
word_choice
syntax
comprehension
fluency
pronunciation
successful_reuse
```

Pronunciation may exist in the schema before full pronunciation evaluation is implemented.

### 5.9 LearningPattern

Represents aggregated evidence across observations.

```text
LearningPattern
- id
- learner_id
- concept_key
- status
- evidence_count
- first_seen_at
- last_seen_at
```

Possible statuses:

```text
new
learning
improving
stable
uncertain
```

Do not calculate overly precise mastery percentages in the MVP.

### 5.10 ReviewItem

Represents an item selected for deliberate practice.

```text
ReviewItem
- id
- learner_id
- source_observation_id?
- source_saved_vocabulary_id?
- concept_key?
- prompt
- expected_response
- context
- due_at
- status
```

### 5.11 ReviewAttempt

```text
ReviewAttempt
- id
- review_item_id
- learner_id
- response
- audio_reference?
- result
- confidence
- attempted_at
```

---

## 6. Realtime Conversation Path

Conceptually:

```text
Learner microphone
      │
      ▼
Web/mobile client
      │
      ▼
Realtime transport
      │
      ▼
Realtime speech model
      │
      ├── speech/text response
      │
      └── structured tool events
             │
             ▼
        backend session state
```

The exact transport may be WebRTC, WebSocket, or a provider-specific mechanism.

The architecture should not expose provider-specific semantics beyond an integration boundary where avoidable.

---

## 7. Session Creation

A typical flow:

```text
POST /sessions
      │
      ▼
backend validates learner + task
      │
      ▼
create Session
      │
      ▼
construct realtime tutor configuration
      │
      ▼
return RealtimeSessionConfiguration
      │
      ▼
client connects realtime transport
```

The realtime tutor configuration may include:

- task definition;
- learner profile;
- allowed languages;
- tutor behavior policy;
- available tool definitions;
- session identifiers;
- completion criteria;
- optional target concepts.

Secrets or long-lived provider credentials must not be exposed to clients.

---

## 8. Realtime Tool/Event Contracts

Tool calls from the model should be treated as requests to create structured application events.

The backend must validate:

- session ownership;
- tool schema;
- referenced turn IDs where available;
- criterion IDs;
- allowed enum values;
- field size limits;
- session state.

### 8.1 Hint event

Logical contract:

```text
record_hint(
  turn_id?,
  hint_type,
  requested_by,
  source_language?,
  source_expression?,
  target_language?,
  target_expression?,
  timestamp_ms?
)
```

### 8.2 Candidate learning event

```text
record_learning_candidate(
  turn_id,
  candidate_type,
  observed_text?,
  suggested_text?,
  concept?,
  confidence,
  start_timestamp_ms?,
  end_timestamp_ms?,
  impact?
)
```

This event must never directly create a durable learner weakness.

### 8.3 Task criterion event

```text
mark_task_criterion_complete(
  criterion_id,
  evidence_turn_ids,
  confidence
)
```

The backend should make this operation idempotent for the same criterion/session.

### 8.4 Explicit vocabulary save

```text
save_user_vocabulary(
  turn_id?,
  expression,
  language,
  context?,
  reason
)
```

This represents explicit learner intent.

### 8.5 Task completion request

```text
complete_task(
  reason,
  evidence_turn_ids?
)
```

The backend computes the final outcome from recorded criteria and session state.

---

## 9. Transcript Strategy

The system must distinguish between:

```text
live_transcript
evaluation_transcript
```

### 9.1 Live transcript

Purpose:

- live captions;
- UI;
- rough conversation history;
- model context where applicable.

It may contain normalization or transcription errors.

It must not be treated as the sole authoritative record for evaluation.

### 9.2 Evaluation transcript

Created after or near the end of the session using a transcription process optimized for faithful representation of learner speech.

Requirements:

- preserve grammatical mistakes;
- preserve incorrect word forms;
- preserve code switching where practical;
- include timestamps;
- align to learner turns;
- avoid silently correcting learner language.

If the transcription system provides uncertainty/confidence information, preserve it.

---

## 10. Audio Strategy

### 10.1 Source evidence

Learner audio is the underlying source evidence for what was said.

Audio storage should support timestamp-based access.

Recommended logical storage shape:

```text
Session
  └── audio
       ├── learner segments / track
       └── agent segments / track
```

The implementation may store:

- per-turn files;
- a session-level recording plus timestamp indexes;
- provider recordings plus references.

The domain model should not depend on one physical storage layout.

### 10.2 Selective audio evaluation

The evaluator should not need to run a full multimodal analysis over all session audio by default.

Preferred pipeline:

```text
audio
  ↓
evaluation transcription
  ↓
text-based language analysis
  ↓
identify uncertain or acoustic-sensitive spans
  ↓
retrieve targeted audio segments
  ↓
audio-aware verification where needed
```

Direct audio inspection is appropriate for:

- uncertain transcription;
- short morphological distinctions;
- pronunciation;
- stress;
- rhythm;
- fluency;
- pauses;
- self-correction.

### 10.3 Audio retention

Audio retention policy should be configurable.

The architecture must support:

- deleting audio without deleting the entire learner account;
- deleting a session and its associated artifacts;
- retaining transcript/evaluation while removing audio if policy allows;
- nullable audio references.

Detailed legal/privacy retention periods are outside this architecture document and must be defined before production launch.

---

## 11. Evaluation Pipeline

The evaluator consumes:

```text
Task definition
Learner profile
Evaluation transcript
Realtime transcript
Session events
Task criterion evidence
Relevant learner patterns
Optional targeted audio
```

Suggested pipeline:

```text
session ends
    ↓
finalize audio + turns
    ↓
generate evaluation transcript
    ↓
scan complete learner transcript
    ↓
load realtime learning candidates
    ↓
load hints + task events
    ↓
verify / reject / merge candidate observations
    ↓
discover missed observations
    ↓
group related observations
    ↓
prioritize 2–4 learning points
    ↓
persist Evaluation + LearningObservations
    ↓
propose learner-pattern updates
    ↓
create ReviewItems
```

### 11.1 Realtime candidates are hints, not truth

The evaluator must independently inspect the relevant evidence.

Possible candidate states:

```text
accepted
rejected
uncertain
merged
```

### 11.2 Evaluation should discover missed errors

Evaluation must scan the complete learner transcript rather than only processing realtime candidates.

### 11.3 Evaluation output is structured

The model should produce schema-constrained output.

Example:

```json
{
  "type": "grammar",
  "concept_key": "german.accusative.masculine.indefinite_article",
  "confidence": 0.97,
  "evidence": [
    {
      "turn_id": "turn_018",
      "observed": "ein Film",
      "expected": "einen Film"
    }
  ],
  "recommended_for_review": true
}
```

Prose explanations can be generated from structured observations.

---

## 12. Learner Model Update Pipeline

Do not use:

```text
evaluator output
   ↓
directly overwrite learner mastery
```

Use:

```text
Evaluator
   ↓
LearningObservation
   ↓
validation / aggregation
   ↓
LearningPattern update
```

The learner model should be evidence-backed.

A developer or future user-facing explanation should be able to answer:

> Why does the system think this learner struggles with this concept?

with references to source observations.

---

## 13. Review Pipeline

```text
LearningObservation
        │
        ▼
priority selection
        │
        ▼
ReviewItem
        │
        ▼
due queue
        │
        ▼
learner attempt
        │
        ▼
ReviewAttempt
        │
        ▼
LearningPattern evidence
```

The first scheduling implementation can be simple.

Example schedule:

```text
immediate
1 day
7 days
later interval based on success
```

The scheduling implementation should be replaceable later without changing the client contract significantly.

---

## 14. Task Completion

Task completion must be deterministic at the application level where possible.

Example:

```text
choose_flavour        ✓
choose_size           ✓
respond_to_price      ✓
complete_purchase     ✓
                       ↓
completed
```

Possible outcome rules:

```text
all required criteria met
    => completed

some required criteria met + interaction ended
    => partially_completed

learner explicitly exits
    => abandoned

system-defined time/session limit
    => timed_out
```

The AI may provide evidence, but the backend owns the outcome transition.

---

## 15. API Surface

The exact routes may change, but the platform should expose concepts similar to:

```text
GET  /tasks
GET  /tasks/{taskId}

POST /sessions
GET  /sessions/{sessionId}
POST /sessions/{sessionId}/end

GET  /sessions/{sessionId}/turns
GET  /sessions/{sessionId}/evaluation
GET  /sessions/{sessionId}/events

GET  /learning/observations
GET  /learning/patterns

GET  /review/due
POST /review/{reviewItemId}/attempt

GET  /me/learner-profile
PATCH /me/learner-profile
```

Realtime speech transport is separate from ordinary HTTP request/response APIs.

---

## 16. Background Jobs

The backend should support asynchronous job execution for operations that do not belong in the realtime path.

Examples:

- finalize recording metadata;
- produce evaluation transcript;
- run session evaluation;
- generate explanations;
- create review items;
- aggregate learner patterns;
- delete expired audio.

The realtime conversation must not block on post-session evaluation.

---

## 17. AI Provider Abstraction

Avoid spreading provider-specific code throughout the domain.

Suggested interfaces:

```text
RealtimeTutorProvider
EvaluationTranscriptionProvider
EvaluationModelProvider
AudioAnalysisProvider
ImageGenerationProvider
```

The MVP may implement only one provider per interface.

The purpose of the abstraction is to keep the domain stable, not to build a premature multi-provider framework.

---

## 18. Storage

### 18.1 Relational database

Use a relational database for:

- learners;
- tasks;
- criteria;
- sessions;
- turns;
- events;
- evaluations;
- observations;
- learning patterns;
- review items;
- review attempts.

### 18.2 Object storage

Use object storage for:

- audio;
- images;
- generated media;
- large session artifacts if needed.

Database records should contain references rather than raw large media blobs.

---

## 19. Idempotency and Event Safety

Realtime events may be retried or duplicated.

Event ingestion should therefore support:

- unique event IDs;
- idempotent processing;
- session-state validation;
- duplicate suppression.

Task completion and criterion events are especially important to make idempotent.

---

## 20. Observability

At minimum, log:

- session lifecycle transitions;
- realtime connection failures;
- tool/event validation failures;
- evaluation job status;
- transcription failures;
- evaluation model failures;
- review item creation failures.

Avoid logging raw learner audio or unrestricted transcript content in ordinary application logs.

Sensitive content should remain in the appropriate data stores with controlled access.

---

## 21. Security and Privacy Requirements

Before production:

- use authenticated access for learner data;
- use short-lived credentials for realtime provider access where applicable;
- encrypt traffic in transit;
- apply appropriate storage encryption;
- restrict access to audio and transcripts;
- support session deletion;
- support account deletion;
- define media-retention policies;
- avoid exposing internal provider credentials to clients.

Medical roleplay content must be treated as language-learning content rather than clinical advice.

---

## 22. Web and Mobile Client Responsibilities

Clients should own:

- UI rendering;
- microphone permissions;
- playback;
- realtime connection lifecycle;
- local interaction state;
- displaying transcript and task progress;
- displaying evaluation and review UI.

Clients should not own:

- deciding what constitutes a learning error;
- learner mastery logic;
- task success rules;
- review scheduling;
- long-term learner state;
- authoritative evaluation;
- shared AI tutor policy.

---

## 23. Recommended Repository Documentation

Keep concerns separated:

```text
PRODUCT.md
  What the product should do and why.

ARCHITECTURE.md
  How the system is logically structured.

AGENTS.md
  Instructions for coding agents working in the repository.

README.md
  How developers run and understand the project.

docs/
  Deeper technical decisions and ADRs as needed.
```

Do not turn `PRODUCT.md` into a database-schema or frontend-component specification.

Do not turn `ARCHITECTURE.md` into an implementation diary.

---

## 24. Suggested Implementation Order

### Phase 1 — Domain foundation

Implement:

- learner;
- task;
- task criteria;
- session;
- turns;
- session events.

### Phase 2 — Realtime task

Implement:

- session creation;
- realtime connection;
- roleplay tutor;
- event/tool ingestion;
- transcript persistence;
- task completion.

### Phase 3 — Evaluation

Implement:

- evaluation transcription;
- candidate verification;
- full transcript analysis;
- structured observations;
- prioritized learning points.

### Phase 4 — Post-task learning

Implement:

- explanations;
- immediate retrieval;
- review items;
- simple scheduling;
- review attempts.

### Phase 5 — Learner continuity

Implement:

- learning patterns;
- repeated-error aggregation;
- future-task reuse of prior concepts.

### Phase 6 — Visual tasks

Add:

- image asset support;
- visual-description task definition;
- target concept metadata.

Visual tasks should reuse the same session/evaluation/review infrastructure.

---

## 25. Architectural Definition of Done for MVP

The architecture is sufficient for the first product prototype when:

1. web and mobile can both use the same backend contracts;
2. a task is represented independently of any client;
3. a session can stream realtime speech;
4. session turns and structured events are persisted;
5. hints and candidate learning events are captured;
6. task criteria are stored and evaluated;
7. audio can be referenced by timestamp;
8. live and evaluation transcripts are distinct concepts;
9. post-session evaluation produces structured observations;
10. observations retain source evidence;
11. review items can be created and scheduled;
12. review attempts can update evidence about learner patterns;
13. no client contains authoritative pedagogical business logic;
14. AI provider integrations can be changed without rewriting the domain model.
