# ADR 0025: Realtime role perspective and tool scope

- Status: Accepted
- Date: 2026-09-30

## Decision

Task authoring uses the learner’s first-person perspective: “I/me/my” means the
learner, while “you/tutor” means the AI. Localized UI examples and persistent help
teach this convention. The shared backend prompt explicitly assigns both roles,
uses a compact JSON task object with separate tutor and learner fields, and gives
explicit roles precedence over conflicting legacy scenario wording. As of
2026-10-01, lengthy pronoun explanations and examples are omitted from the prompt;
examples remain in the authoring UI. Criteria use one-based numbers in the prompt and tool arguments. The backend
maps each number to its stored UUID using the immutable session task snapshot;
unknown numbers are rejected. Persisted criterion events retain UUIDs. Spoken
responses still use each character’s natural first person.

The realtime tool allowlist now contains only `mark_task_criterion_complete` and
`complete_task`. Remove hint, language-switch, and vocabulary-save tools from
provider definitions, argument conversion, realtime HTTP validation, and generated
web/native contracts. Small spoken hints remain permitted; the tutor cannot claim
to record them or save vocabulary. Dictionary editing remains a separate flow.

## Consequences

Existing session snapshots and historical hint/vocabulary/language-switch events
remain intact and readable. No database migration or automatic pronoun substitution
is needed. General event ingestion and historical evidence schemas remain separate
from the reduced realtime tool endpoint. Already-connected provider sessions retain
their original configuration until a new connection; removed tool submissions are
rejected by the updated backend. Prompt regression tests verify configuration,
not a guarantee of a model’s future behavior.
