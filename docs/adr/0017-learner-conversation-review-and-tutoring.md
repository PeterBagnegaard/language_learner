# ADR 0017: Learner conversation review and evidence-grounded tutoring

- Status: Accepted
- Date: 2026-09-16

## Context

The product specification requires an asynchronous post-task review where a
learner can replay the conversation, inspect accepted learning observations at
their evidence positions, and ask for explanations or alternative phrasing.
The existing evaluation inspector exposes provider traces and rejected or
uncertain proposals for development, but that diagnostic surface is not an
appropriate learner experience.

## Decision

Add a separate learner-facing review route for each completed session. The
route uses the persisted session timeline, signed playback derivatives,
evaluation transcript, and accepted learning observations. It does not expose
rejected proposals, stage traces, evaluator confidence diagnostics, or human
review controls.

The task client polls the backend after session completion and presents an
explicit preparing state until the evaluation completes. The finished review
supports synchronized dual-track playback, transcript seeking, evidence-linked
annotations, and the evaluator's ranked learning priorities.

Questions about any transcript sentence go through a backend-owned
evaluation-tutor port. The MVP tutor request is bounded and stateless: the
client sends a short tutor conversation history and the selected evaluation
transcript-segment identifier. The backend resolves the owned session,
evaluation, learner profile, complete transcript, selected segment, and any
accepted observations associated with that segment before calling the
configured AI adapter. Provider credentials and provider-specific response
types remain inside the adapter.

Tutor answers are explanatory presentation, not learning evidence. They do not
alter the accepted observation, learner model, task result, or mastery state,
and the MVP does not persist tutor chat history.

## Consequences

- Learners and evaluator developers get separate, purpose-built surfaces.
- Tutor answers are grounded in the same immutable evidence shown in the
  review, while the backend remains authoritative for policy and authorization.
- The tutor provider can be replaced without changing the domain or clients.
- Stateless chat keeps the MVP small, but conversations disappear when the page
  is reloaded. Persisted review tutoring can be added later if product evidence
  shows it is valuable.
- Expired audio does not prevent transcript and observation review; playback is
  simply unavailable when retained media has been deleted.
