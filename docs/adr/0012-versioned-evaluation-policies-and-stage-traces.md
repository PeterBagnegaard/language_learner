# ADR 0012: Versioned evaluation policies and stage traces

Status: accepted

## Context

Evaluator quality must be tuned against retained conversations without asking a
learner to repeat each task. A model prompt alone is not enough to reproduce an
evaluation: transcription instructions, proposal policy, audio verification,
deterministic thresholds, and recommendation selection all affect the result.

Developer diagnostics must not move authoritative evaluation logic into the web
client or expose credentials and audio bytes.

## Decision

Each evaluation run snapshots a named, versioned evaluation policy and an
optional developer prompt overlay. The fixed evidence-grounding instructions
cannot be replaced by the overlay.

The worker records a structured trace for five stages:

1. evaluation transcription;
2. proposal generation;
3. targeted audio verification;
4. deterministic adjudication;
5. recommendation selection.

Stage traces contain the effective non-secret configuration and structured
outputs. They never contain API credentials or embedded audio bytes. Normalized
domain tables remain authoritative; traces are diagnostic evidence.

Evaluation versions are immutable and can be compared. Developer feedback is
stored separately from model proposals and learning observations.

The first policies are `balanced_v1` and `communication_first_v1`. Learner-facing
preferences may later select a vetted policy, but arbitrary prompt editing is a
developer tool and not part of the learner product surface.

## Consequences

- Retained sessions can be reevaluated under different pedagogical policies.
- A result can be traced to the prompts, models, thresholds, and intermediate
  outputs that produced it.
- Diagnostic data is larger and inherits the session's access and deletion
  lifecycle.
- Prompt and policy changes require a new versioned identifier rather than
  silently changing the meaning of historical runs.
