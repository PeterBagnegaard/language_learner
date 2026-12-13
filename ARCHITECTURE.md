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

It owns conversation and interaction evidence, not linguistic error discovery.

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
pragmatics
discourse
comprehension
fluency
pronunciation
successful_reuse
```

Pronunciation may exist in the schema before full pronunciation evaluation is implemented.

Evaluation detection uses an utterance-level finding before creating an
observation. One finding owns the evidence span, inferred communicative intent,
assessment, and disposition. It may contain multiple independently classified
annotations. An annotation identifies one linguistic phenomenon and may retain
an optional internal repair hypothesis; that hypothesis is diagnostic evidence,
not a canonical learner-facing correction. This avoids forcing interacting
problems in one utterance into artificial one-error proposals.

After adjudication, each accepted annotation becomes one atomic
LearningObservation linked back to its containing finding and source annotation.
The finding preserves utterance context; the atomic observation is the unit used
for longitudinal measurement, pattern aggregation, and recommendation ranking.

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

Only `mark_task_criterion_complete` and `complete_task` are exposed to the realtime
tutor or accepted by the realtime tool endpoint. Historical hint, vocabulary and
language-switch event schemas/storage remain compatible for readback. Removing
these tools does not delete existing evidence.

The shared prompt builder defines task text as the learner’s first-person
perspective, groups role/scenario/objective fields in learner/tutor JSON task data, and makes explicit
roles authoritative over ambiguous legacy wording. Clients display localized
examples; they do not rewrite arbitrary user text or decide role semantics.

Tool calls from the model should be treated as requests to create structured application events.

The backend must validate:

- session ownership;
- tool schema;
- referenced turn IDs where available;
- criterion IDs;
- allowed enum values;
- field size limits;
- session state.

### 8.1 Task criterion event

```text
mark_task_criterion_complete(
  criterion_id,
  evidence_turn_ids,
  confidence
)
```

The backend should make this operation idempotent for the same criterion/session.

### 8.2 Task completion request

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

Every session-level track should store its signed start offset relative to a
shared session timeline and an alignment quality (`exact`, `estimated`, or
`unknown`). Historical tracks without an offset remain usable, but clients must
not imply exact synchronization. Turn, transcript, proposal, and observation
evidence timestamps use that same logical timeline.

MVP track offsets should be derived from platform recording clocks rather than
audio-content analysis. Persist the derivation method and available timing
uncertainty: recorder start bounds on web, a first-sample callback on native PCM
capture, or recorder duration against bounded stop time. Automatic
speech-activity/VAD calibration is deferred unless cross-platform measurements
show that these estimates regularly exceed the acceptable review-seek tolerance.

Private media playback uses an ownership-checked API operation that returns a
short-lived signed object-storage URL. Clients never receive durable storage
credentials or an unsigned public location; the signed URL may contain the
opaque storage path required for direct playback. Playback URLs should support
ordinary HTTP range requests so web and mobile can seek to evidence spans.
The original retained object remains the evidentiary source. When that format
is not reliably playable across supported clients, a background media adapter
creates an AAC/MP4 playback derivative and records its state on the same media
reference. The playback operation selects the derivative without exposing its
object key. Derivatives inherit the source object's ownership, retention, and
deletion lifecycle; conversion failure must leave the source untouched.

### 10.2 Replaceable audio evaluation

The production-default evaluator should not need to run a full multimodal
analysis over all session audio until an audio-first strategy has demonstrated
better evidence quality on representative conversations.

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

The `SessionEvaluationStrategy` boundary also permits an experimental
chronological Realtime evaluator. That strategy receives tutor turns as text
and learner turns as bounded audio excerpts plus independently produced
evaluation text. It may use only the conversation, task events, and visual
context available up to the active learner evidence window. A window may group
adjacent recording fragments without crossing a completed tutor contribution;
it retains every source turn and interval and marks overlap uncertainty.
Provider function-call timing is diagnostic latency, not the source timestamp;
the application-owned active evidence window identifies the evidence span.

Realtime opportunity discovery is deliberately narrower than evaluation
enrichment. It records evidence-grounded descriptions without corrections or
taxonomy identifiers. A later provider-neutral stage must enrich, classify,
adjudicate, and select recommendations before any learner observation is
created. The transcript-first strategy remains selectable through
configuration.

The diagnostic `hybrid_audio_text_v1` strategy prepares one transcript artifact,
then runs text discovery and blind active-window audio discovery concurrently.
The audio request cannot receive the active transcript, corrections, human
labels, or text-branch proposals. Both branches are causal: they receive only
preceding context plus the active learner window. Their candidate union is
adjudicated by a separately configurable text model before bounded acoustic
resolution, deterministic validation, and recommendation selection. Both
branches must complete; partial failure is visible rather than silently falling
back. Hybrid learner runs are publication-eligible under ADR 0023, but remain ineligible
for progress measurement; diagnostic runs cannot publish.

Hybrid discovery candidates are grouped into application-owned evidence episodes
by learner source-turn identity before adjudication. One episode owns one learner
passage and may yield one finding with several independently classified issues.
Preceding turns are context-only; provider output and reassessment are validated
against the active episode. Material audio/transcript disagreement applies to the
whole episode so duplicate hypotheses cannot bypass acoustic verification.
Independent episodes may be adjudicated concurrently under a snapshotted limit.

For controlled diagnostic comparisons, a new hybrid version may replay the
immutable transcript and discovery artifacts of a completed hybrid version from
the same session. Both API and worker validate a hash of the retained turn/media
identity; changed or incomplete evidence fails visibly. Replay provenance and
the discovery-configuration hash are persisted. Later stages always rerun, and
the result remains ineligible for learner publication.

A corrected-transcript override is permitted only for diagnostic hybrid runs.
It is provenance-labelled, scoped to learner turn IDs, and used as an ephemeral
evaluation input. It cannot replace persisted live or evaluation transcripts.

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

Production transcript-first pipeline:

```text
session ends
    ↓
finalize audio + turns
    ↓
generate evaluation transcript
    ↓
scan complete learner transcript
    ↓
contextual utterance scan against adjacent turns + task intent
    ↓
produce schema-constrained draft findings
    ↓
coverage audit across independent linguistic phenomena
    ↓
load hints + task events
    ↓
verify / reject / merge findings against evidence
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

Evaluation runs snapshot a versioned pedagogical policy and any bounded
developer experiment overlay. The fixed evidence-grounding rules are not
replaceable by that overlay. Persist a structured diagnostic trace for
transcription, proposal generation, targeted audio verification, deterministic
adjudication, and recommendation selection. Traces inherit session ownership
and deletion rules and must not embed credentials or raw audio bytes.

Every run also has an immutable purpose and explicit publication eligibility.
Learner evaluations may publish a review; diagnostic comparison runs may not
change session state, publish a review, or update learner evidence. The current
learner review is the highest-version completed eligible learner run, so a
pending, failed, diagnostic, or late-finishing older run cannot hide it. The
queued strategy and the provider/prompt/evidence snapshot are honored on retry
rather than being replaced by a worker's current default.

Transcript-first proposal generation uses an inspectable contextual scan followed by a coverage
audit. The scan evaluates each learner utterance against the task and adjacent
conversation turns, including whether a grammatical sentence performs the
intended communicative function. The audit returns the complete replacement
finding set, merging duplicate utterance findings and checking each problematic
utterance for independently classifiable lexical, morphosyntactic, syntactic,
pragmatic, discourse, fluency, and comprehension phenomena. Both pass outputs
are retained inside the proposal-generation diagnostic trace; only the audited
findings proceed to verification and adjudication.

The coverage-audit trace records an explicit decision for every taxonomy domain
on every learner utterance. This diagnostic distinguishes an examined
`no_issue` decision from an omitted domain and is not itself learner evidence.

Human quality feedback is separate from findings, annotations, observations,
and learner state. Feedback may target either the whole finding or one
annotation. An evaluation version may be marked as a representative reviewed
conversation for later regression review, but that designation is not itself
evaluation truth or an automatic golden score.

Targeted audio verification records acoustic support independently for every
annotation. It answers what was spoken, not whether that form is a linguistic
issue. Blind extraction does not receive the disputed learner transcript or
repair hypotheses; hypothesis-aware forced choice is a separate acoustic
check. If acoustic evidence resolves the only uncertainty, the existing text
provider may perform one bounded linguistic reassessment. Intent and
classification ambiguity remain separate and are not promoted mechanically.

### Simple error-only alternative

`simple_audio_text_v1` implements the same backend strategy boundary with shared
consecutive-learner windows, independent transcript/audio error detection, and a
text-only adjudicator. Each learner window is cropped and transcribed separately
with concurrency two, producing one window-owned segment without greedy alignment
against live text. Multi-turn ownership is retained in segment metadata; the first
turn ID is a storage anchor, not a claimed word boundary. The crop is reused for
audio detection. See ADR 0028.
Realtime receives audio with a minimal instruction and no
conversation text context. Adjudication localizes explanations and optional
corrections to the preferred language. It does not run classification, a separate correction stage,
targeted verification, reassessment, or recommendation filtering. Uncertain
findings are retained and displayed explicitly during development.

Its validated `simpleFindings` artifact is persisted on the evaluation and exposed
as a typed API field, separate from legacy classified proposals and learning
observations. Each finding owns a window, a decision, an error explanation, and a suggested
correction. Detector candidates remain inspectable at window level; current
adjudicator output does not assign per-candidate source references. Exact provider inputs and raw/parsed outputs are retained in
stage traces. Diagnostic replay reuses detector artifacts with evidence/context
identity validation. Providers remain inside worker adapters; clients render
backend decisions. See ADR 0026 for contracts and limits.

### 11.1 Evaluation findings are not truth

The evaluation model's utterance findings and their annotations must be checked
against the relevant evidence and application rules before they become learning
observations.

Possible candidate states:

```text
accepted
rejected
uncertain
merged
```

### 11.2 Evaluation discovers errors from complete evidence

Evaluation must scan the complete learner transcript. Realtime conversation does
not perform linguistic error discovery.

### 11.3 Evaluation output is structured

The model should produce schema-constrained output.

Example:

```json
{
  "finding_kind": "error",
  "utterance": "Welche Eis du hast?",
  "confidence": 0.97,
  "annotations": [
    { "phenomenon": "syntax.word_order", "confidence": 0.97 },
    { "phenomenon": "morphosyntax.agreement", "confidence": 0.91 }
  ],
  "evidence": [
    {
      "turn_id": "turn_018",
      "transcript_excerpt": "Welche Eis du hast?"
    }
  ],
  "recommended_for_review": true
}
```

Prose explanations can be generated from structured observations.

The evaluator's initial explanation may remain concise. Complete corrections,
natural alternatives, and detailed teaching can be generated interactively in
the post-task tutor from the accepted observation and its conversation evidence.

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
- synchronized media playback and rendering backend-provided timeline evidence.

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
- evaluation-proposal verification;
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
5. hints and interaction evidence are captured without realtime linguistic error analysis;
6. task criteria are stored and evaluated;
7. audio can be referenced by timestamp;
8. live and evaluation transcripts are distinct concepts;
9. post-session evaluation produces structured observations;
10. observations retain source evidence;
11. review items can be created and scheduled;
12. review attempts can update evidence about learner patterns;
13. no client contains authoritative pedagogical business logic;
14. AI provider integrations can be changed without rewriting the domain model.

## 26. Personal Dictionary

The dictionary is a separate learner-owned domain. PostgreSQL stores entries
with shared notes and bounded structured forms. A form contains
literal parts and a maximum intervening-word count; ellipsis is editor syntax,
not executable regular expression syntax. Entry updates use revisions to reject
stale writes. Learner deletion cascades to dictionary entries.

The shared backend owns Unicode tokenization, validation, and matching. APIs
return every matching occurrence with UTF-16 offsets into the unchanged input
text. Occurrences are computed on demand and are not persisted, so transcript
or dictionary edits cannot leave durable stale highlights. Clients own selection,
pattern editing, and rendering only. Lookup text is not persisted by the matching
endpoint. Dictionary entries do not update evaluator findings or learner mastery.
See ADR 0024 for matching limitations and initial delivery scope.

Dictionary entries also carry an optional self-referencing parentId. Mutations
serialize per learner and enforce a two-level, same-owner, same-language hierarchy
inside transactions. Parent deletion requires explicit reassignment or detachment
of children. Matching prioritizes children and then shorter occurrences in the
backend. The shared client renders direct-match tabs and expandable parent notes.

Dictionary management lists are searched and paginated by the API. The web
client requests a bounded page (50 entries by default) and requests subsequent
pages only when needed; query filtering runs against names, descriptions, and
forms on the server. List results include parent names and child counts for
display without loading the rest of the dictionary. Transcript matching returns
only matched entries and their parent context, so clients do not preload the
dictionary to render lookup results.

Dictionary example sentences live in description text. Migration 0027 preserves
legacy examples there and removes their separate storage/API field. Description
limits accommodate the migrated text. Changed rows increment revision to reject
stale edits made before migration.

Transcript lookup filters by learner and required language in SQL and uses
resumable matching. Bounded work/result pages expose continuation tokens bound to
the input and dictionary revisions; they never silently discard later matches.
The shared API client assembles a complete lookup using backend ordering keys.
Clients display pending/failure states until completion, with retry after changes
or failures. Matching metadata is separate from the notes fetched for matches.
See ADR 0024 for continuation consistency and performance limits.

The default for new learner evaluations is `simple_audio_text_v1` (ADR 0027).
Explicitly configured strategies and immutable queued runs retain their selection.
Simple learner findings can be published for review but do not update progress;
diagnostic reruns remain isolated unless explicitly copied into a new published
learner version with source provenance.

## 27. Optional Task Keywords

Learner-owned tasks are edited by creating a new row with the same stable key and
next version, then unpublishing the previous row. Stale writes are rejected.
Sessions and their completion events retain references to the original task
revision, so edits affect future sessions and leave existing review context
unchanged. See ADR 0030.

Task vocabulary uses bounded target/meaning string pairs stored on tasks. A
backend provider interface supports optional draft generation and translation
of a supplied meaning; the API adapter owns provider details. Session snapshots
retain the task keywords from session start, while generated or added keywords
update the task for future sessions. Authenticated, locked task-row merges
preserve concurrent additions without changing session lifecycle state. Clients
render the list and reuse dictionary saving; they do not generate translations
themselves. See ADR 0029.


## 28. Written Conversations

A session has conversationMode speech or text; historical sessions default to
speech. Tasks and deterministic outcome rules are shared. Text start and message
commands are authenticated HTTP operations with backend-owned persisted history,
roleplay policy, provider orchestration, and event validation. The client sends
only the new learner message. Speech evidence, Realtime, and media entrypoints
reject text sessions.

Ordered text turns retain original messages and have no audio references. Text
receipt timestamps are compatibility metadata, not spoken-duration evidence.
Durable per-session request IDs, session locking, and claim leases serialize
messages and make retries idempotent. Provider calls occur outside transactions;
reply, task events, request completion, session end, and evaluation outbox commit
atomically. Late replies cannot overwrite another attempt or an ended session.

The written_text_v1 strategy uses original messages and one bounded structured
analysis call with a bounded retry on failure. Exact learner quotations and turn
ownership are validated before storing a separate writtenFindings artifact.
The written_text transcript source preserves original evidence without audio
transcription. Evaluation versions, publication isolation, traces, and the review
tutor remain shared. Written findings are publication eligible for learner runs
and measurement ineligible. Clients render backend findings without performing
linguistic judgment. See ADR 0031.
