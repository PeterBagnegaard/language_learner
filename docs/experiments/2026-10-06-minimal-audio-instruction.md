# Minimal audio instruction — 2026-10-06

User requested replacing the complete evaluator instructions with one simple
sentence. Repeat the same b819 size-window audio-only experiment using:

> Listen to the audio and report any language or pronunciation errors using submit_inspection.

Keep the saved tool schema, model, PCM bytes/hash, and response settings unchanged.
No conversation text input. Budget: one response, no retry or full-session run.
Save full output and compare the no-audio claim with the prior audio-only result.
This tests a single stochastic sample and does not establish causal improvement.

## Result

One completed response; contract valid, status `inspected`. The no-audio/text-only
claim did not appear. The hearing account was:

> Ich mösch gern eine sehr große Portion. Die größten Portion du hast.

Two proposed errors concerned possible pronunciation of `möchte` and the final
clause construction. Both included uncertainty. Output was German and included
corrections, since the minimal instruction omitted the prior language and
no-correction constraints. These phonetic/linguistic claims are not validated.
The changed behavior supports investigating prompt effects, but does not isolate
which removed instruction mattered or establish consistent improvement.

Usage: 552 input tokens (90 audio), 429 output tokens, 981 total. Full artifact:
`test-results/evaluation/b819-size-window/minimal-instruction.json`. Only this
isolated request used the minimal instruction; production prompts are unchanged.
