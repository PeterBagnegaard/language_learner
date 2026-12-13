# ADR 0031: Written conversation mode

Date: 2026-10-21
Status: Accepted and implemented for the initial written-conversation release.

## Context and recommendation

Offer speech and writing as two ways to attempt the same task. Put the mode on
the session, not the task, so tasks, goals, private ownership, task snapshots,
dictionary vocabulary, and history remain shared. Keep a session in one mode
for the first delivery.

The inspected practice URL selects task `ec1136f7-71c2-450d-a6a1-ce0672f748a0`,
“Check in at a hotel,” with Spanish conversation and English help. Writing should
use its existing roles and goals, including the optional pool question. Task
goals remain authoritative even when the objective mentions other activities.

PRODUCT.md now recognizes written conversations and original written evidence.
ARCHITECTURE.md describes the text transport, durable requests, and evaluator.

## Existing implementation

- `apps/web/app/practice/page.tsx` creates a session, connects OpenAI Realtime
  through WebRTC, captures both audio tracks, relays completed turns and tutor
  tool calls to the API, uploads recordings, ends the session, and polls review.
- `apps/api/src/phase1/phase1.service.ts` and the shared `Session` domain own the
  session lifecycle. `Phase1Repository.mutateOwnedSession` persists changes and
  queues evaluation through the transactional outbox when a session ends.
- `packages/backend/src/realtime/realtime.ts` owns roleplay instructions and the
  two task tools. The backend computes success from required criteria.
- The configured default is `simple_audio_text_v1`. It crops/transcribes learner
  contributions, runs separate text/audio detectors, then adjudicates. It explicitly
  requires retained learner audio; its name does not imply written-mode support.
- `SessionEvaluationStrategy` is the existing replacement boundary. Versioned
  evaluations, stage traces, publication isolation, and measurement eligibility
  should remain shared.
- Review already has a text question/answer tutor, dictionary-enabled transcript,
  and simple findings. Its timeline, play buttons, and evidence contracts still
  assume speech in several places.

## Small first user workflow

1. On the existing practice page, show **Speak | Write** before Start. Default to
   Speak. The mode is fixed once the session starts.
2. Write starts the same scenario and displays the tutor's short opening message.
   It requires no microphone or recording setup.
3. Show the existing conversation panel with a textarea and Send. Enter sends;
   Shift+Enter adds a line. Disable a second send while a reply is pending; retain
   the submitted message and offer Retry on failure.
4. The tutor continues in the task's target language, gives brief preferred-language
   help when asked, and leaves linguistic correction to post-task review. Goals
   and helpful phrases remain visible. Dictionary lookup stays available after
   the conversation, as in the current product.
5. A natural ending persists the final tutor reply, then ends the session and
   queues evaluation. Explicit Leave retains the existing abandoned outcome;
   it must not silently count as successful completion.
6. Reuse Preparing review → Open review. Written review shows messages, linked
   feedback, dictionary lookup, and Ask tutor. Selecting a finding scrolls to its
   message. Hide playback controls and the audio-unavailable warning for writing.
7. Display the mode in history. Retain a sessionId in the written practice URL
   so refresh can fetch saved turns and recover the current request state.

## Conversation implementation

Add `conversationMode: 'speech' | 'text'` to session creation, domain state,
storage, read contracts, and history. Default/backfill existing sessions to
speech. Text turns preserve the exact submitted message, have no audio reference,
and carry written-source metadata. An explicit per-session turn sequence orders
messages; speech timestamps remain available for legacy playback. Text timestamp
fields, where required for compatibility, describe receipt time and are never
used as evidence of speech duration or fluency.

Use ordinary authenticated HTTP for the first delivery:

```text
POST /v1/sessions
  { taskId, conversationMode: "text" }
POST /v1/sessions/:sessionId/text/start
  { requestId }
POST /v1/sessions/:sessionId/text/messages
  { requestId, text, expectedSessionVersion }
GET  /v1/sessions/:sessionId
GET  /v1/sessions/:sessionId/turns
POST /v1/sessions/:sessionId/end
```

The start command activates the text session and obtains its opening. Message
commands load owned persisted history on the server; the client supplies only
the new learner message. Clients cannot submit tutor messages, completed goals,
or provider history through these commands. Guard the existing direct turn/event,
Realtime, and media entrypoints so they cannot bypass written orchestration.

Add a small backend `TextConversationProvider` boundary and an API integration
adapter. Extract common role/task instructions from the realtime prompt builder;
keep transport and speech-specific instructions in their respective adapters.
For minimal orchestration, one schema-constrained provider response contains:

```ts
type TextTutorReply = {
  reply: string;
  completedCriteria: { criterionNumber: number; confidence: number }[];
  completionRequested: boolean;
};
```

The backend validates this response and maps criterion/completion proposals into
the same domain events as the two current tutor tools. Associate evidence with
the persisted learner turn, validate criterion numbers, and reject progress
proposals from an opening with no learner evidence. Apply criteria before ending;
the shared domain still determines the outcome. Provider schemas and credentials
stay inside the adapter. No browser provider SDK, streaming, or WebSocket is
needed initially.

Use a durable request record unique by session/requestId, with payload identity
and pending/completed/failed state. In short transactions, reserve the request and
learner turn, then later commit the tutor reply, events, and optional session end
atomically. Make the provider call outside the database transaction. Serialize
in-flight messages per session; conflicting requests receive a conflict response.
Retry reuses the original request and learner turn; completed retries return the
stored result, including after session end. Bound pending-request recovery with a
lease/token so stale responses cannot overwrite a later attempt. A provider call
may repeat after a failure, but durable turns and goal events must not duplicate.

## Minimal written evaluation

Add `written_text_v1` behind `SessionEvaluationStrategy`. Select it for text
sessions when enqueuing, snapshot the choice, and honor it on retry. Keep configured
speech strategy selection for speech. Reject incompatible mode/strategy selections
in rerun and diagnostic routes too.

```text
session ends
  → snapshot exact ordered messages + task + learner language/level
  → one structured text-analysis call
  → validate learner evidence and output
  → persist versioned findings and trace
  → publish written conversation review
```

Treat submitted text as original evidence, with transcript source `written_text`.
Prepare review segments by copying messages exactly, preserving tutor messages as
context. Do not transcribe, normalize spelling, infer audio, or copy corrections
back into source text. Empty/no-learner-message sessions yield an explicit empty
evaluation without a provider call. Enforce a visible input limit rather than
silently truncating a long conversation.

The initial evaluator examines all learner messages but returns at most four
useful supported or uncertain findings; an empty list is valid. It considers
grammar, word choice, phrasing, and contextually meaningful writing errors.
Spelling, capitalization, and punctuation can be genuine written evidence, but
minor stylistic preferences should not displace useful communication feedback.
Ignore intentional preferred-language help and its quoted examples. Do not assess
pronunciation, spoken fluency, accent, or typing speed.

Use a small separate `writtenFindings` artifact rather than fabricating audio
references to satisfy `simpleFindings`. Example provider-neutral record:

```ts
type WrittenFinding = {
  id: string; // application assigned
  turnId: string;
  quote: string;
  explanation: string;
  suggestedCorrection: string | null;
  status: 'supported' | 'uncertain';
  reason: string;
};
```

Validate turn ownership, learner speaker, exact quote presence, bounded fields,
and duplicate findings. Reject invalid output, retain the failure trace, and use
a bounded retry; do not silently erase malformed findings. Exact substring
highlighting can wait when a quote occurs more than once: the turn link is still
unambiguous. Explain in the preferred language and keep quotations/corrections in
the target language. Uncertain findings are visibly labeled. Schema/evidence
validation does not establish linguistic correctness.

Add writtenFindings to strategy results, completion persistence, typed API output,
review rendering, and review-tutor context. Keep classified observations empty.
Extend the worker's simple-result branching so it does not run classified
adjudication/recommendation logic against written results. Retain model/prompt
revision, exact inputs, raw/parsed outputs, usage, duration, and evidence identity
including message text, order, and mode.

Set measurementEligible=false. Learner runs may publish; diagnostic runs may not
replace the published review. This first version does not update patterns or
mastery and does not automatically create scheduled review items, consistent
with the current simple evaluator's experimental boundary.

## Implementation order and affected areas

1. Update product/architecture documentation and record this decision.
2. Add mode, message ordering, and request-state migration; update session domain,
   repository hydration, API schemas, and generated client contracts.
3. Implement backend text start/message orchestration and its provider adapter;
   wire the mode selector and composer into practice without changing speech.
4. Add the written evaluator, strategy/config/job and rerun validation, original
   text transcript source, persistence, and publication integration.
5. Adapt review, tutor context, history, inspector, and localization for writing.
   Written traces show text inputs/output without audio panels or seek controls.

Primary existing integration points are the practice and review pages,
`packages/backend/src/session/session.ts`, `packages/backend/src/realtime/realtime.ts`,
`packages/backend/src/evaluation/{evaluation,evaluation-policy}.ts`,
`apps/api/src/phase1/`, `apps/api/src/evaluation/`,
`apps/worker/src/{evaluation-strategy,evaluation-job-payload,evaluation.service,evaluation.repository}.ts`,
and `packages/database/src/schema.ts`. Add new text conversation and written
evaluation modules instead of expanding the speech implementation with branches.
Regenerate OpenAPI and the API client after changing contracts.

## Acceptance checks

- The linked hotel task works in both modes with identical required/optional goals.
- Text mode requests no microphone, creates no audio objects, and restores exact
  ordered messages after refresh.
- Retried start/send, overlapping sends, a provider failure, and a late response
  cannot duplicate turns/events or lose the learner's message.
- Natural completion includes the final reply and enqueues evaluation once;
  optional goals do not block completion and explicit Leave remains abandoned.
- Written evaluation invokes no transcription/audio service, can return zero
  findings, rejects nonexistent/tutor evidence, and ignores L1 help examples.
- Written review links feedback to messages and supports dictionary/Ask tutor
  without audio warnings; speech playback remains intact.
- Failed/diagnostic reruns preserve the last published learner review; writing
  never becomes progress evidence through publication alone.

Use focused domain/provider-contract tests, repository integration checks for
request concurrency and atomic completion, and one browser flow per mode. No
paid evaluator experiments are needed to establish wiring correctness.

## Later evaluation work

Retain source messages, versioned runs, and request traces now so later detector /
adjudicator experiments can reuse identical evidence. Later work can add
per-message analysis, separate discovery and adjudication, independent issue
classification, better prioritization, retrieval exercises, scheduling, and a
quality-based decision on measurement eligibility. Keep writing and speaking
evidence distinguishable before comparing learning progress. None of these
extensions is required for the first written conversation release.
