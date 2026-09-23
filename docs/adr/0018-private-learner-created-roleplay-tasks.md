# ADR 0018: Private learner-created roleplay tasks

## Status

Accepted

## Context

The MVP needs to let a learner create a speaking task without exposing that task
to other learners. Task definitions are authoritative backend data and are used
by both clients and realtime orchestration, so task creation cannot live only in
the web client.

The product supports roleplay and visual-description tasks, but runtime visual
task authoring belongs to a later phase. AI-generated task design is not needed
to validate the initial creation flow.

## Decision

- A task may have a nullable owning application user. Tasks without an owner are
  global curated tasks; owned tasks are private to that user.
- The authenticated backend creates and validates learner-owned task definitions.
- A created task inherits the learner profile's primary and target languages.
- The learner supplies the roleplay scenario, roles, objective, difficulty, and
  one to eight required completion goals.
- The backend generates stable internal criterion identities and stores a task
  snapshot when a session starts.
- The first task-creation UI creates roleplay tasks only. It does not generate
  tasks with an AI or create visual-description assets.

## Consequences

Web and mobile can later share the same creation API. Realtime orchestration and
deterministic completion continue to consume the existing task aggregate. Adding
AI-assisted drafting later can produce the same validated command without
changing task ownership or session behavior.
