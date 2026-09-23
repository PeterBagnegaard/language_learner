# ADR 0009: Post-Session Evaluator Owns Linguistic Error Analysis

- Status: Accepted
- Date: 2026-08-27

## Context

The initial Phase 2 design asked the realtime tutor to converse, manage task
progress, provide help, and silently propose linguistic error candidates. Spoken
acceptance runs reliably produced task, hint, vocabulary, and completion events
but produced no learning candidates despite conspicuous transcript errors.
Realtime candidate detection would also duplicate the complete-transcript scan
that post-session evaluation must perform regardless.

## Decision

- The realtime tutor owns natural conversation and interaction evidence only:
  hints actually given, task criteria, explicit vocabulary saves, language
  switches, task completion, turns, timing, and media.
- The post-session evaluator is the sole owner of linguistic error discovery.
  It scans the complete learner evidence, produces structured proposals, checks
  them against source evidence and application rules, and persists only verified
  learning observations.
- Remove `record_learning_candidate` from realtime instructions, provider tools,
  and public event-ingestion contracts.
- Retain the existing `learning_candidate` database enum and historical read
  shape for compatibility. No destructive migration is required; new realtime
  sessions do not create this event.
- Realtime task completion remains independent of linguistic accuracy.

## Consequences

- Realtime prompting and orchestration are simpler and stay focused on low
  latency, turn-taking, and communicative success.
- Phase 2 no longer requires a realtime learning-candidate acceptance probe.
- Phase 3 must discover errors from the entire evaluation transcript, including
  errors never noted during the conversation, and use targeted learner audio
  where text evidence is uncertain or acoustically sensitive.
- Evaluation may take longer and perform more analysis, but it is asynchronous,
  versionable, retryable, and easier to test reproducibly.
- A future optimization may add provider-generated indexing hints, but they must
  not become required input to error discovery or durable learner state.
