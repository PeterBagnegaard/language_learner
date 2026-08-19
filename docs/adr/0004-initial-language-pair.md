# ADR 0004: English-to-German Initial Task Set

- Status: Accepted
- Date: 2026-08-16

## Context

Prompts, fixtures, and evaluation quality need a concrete first language pair, while the product must support additional pairs later.

## Decision

Implement and test the first task set with English (`en`) as L1 and German (`de`) as L2. Store languages as validated BCP 47 tags and pass them explicitly through learner, task, session, and provider configuration. Do not introduce English/German domain defaults or pair-specific columns.

## Consequences

- Initial fixtures and acceptance tests focus on English-to-German behavior.
- Generic contract tests must use at least one alternate language tag to catch accidental hard-coding.
