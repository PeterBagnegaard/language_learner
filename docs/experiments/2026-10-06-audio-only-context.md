# Audio-only context experiment — 2026-10-06

User hypothesis: preceding transcript text may confuse the Realtime evaluator into
believing it only received text. Test the same b819 size-request window (58.380–67.400
seconds) used in the isolated reproduction, with no conversation text item at all.
Retain the exact evaluator system instructions, tool schema, model, audio format,
response settings, and audio bytes. Removing context also removes learner/task
metadata; this experiment does not isolate transcript removal from other context.

Budget: one Realtime response for this window only. No transcript/text evaluator,
adjudicator, or session rerun. Save full provider output including extra messages,
regardless of whether validation passes. Compare the no-audio claim, hearing account,
error proposals, and output contract against the previous saved reproduction.
One stochastic sample cannot establish a causal quality improvement.

## Result

Completed in one request (11:34:16–11:34:20 UTC), with exactly one inspection tool
call and no extra message. PCM SHA-256 matched the prior reproduction. No
conversation text item was sent; system instructions/tool schema remained text.

The output still said: "No audio window was provided for inspection. I can only
work from the text-like content provided by the user." Status was `unclear`, with
zero proposed errors, but `heardText` was:

> Ich möchte gern eine sehr große Portion, die größte Portion du hast.

Usage: 861 input tokens (771 text from instructions/schema etc., 90 audio),
251 output tokens, 1,112 total. The previous context-bearing run had 90 audio
tokens too and also claimed transcript-only input. Removing context did not
eliminate that claim in this sample. This weakens the explanation that preceding
transcript content alone causes it; it does not establish the actual cause or
pronunciation capability. Hearing text was generated without that sentence in
conversation text input. No prompt/model changes or additional calls were made.

Full artifact: `test-results/evaluation/b819-size-window/audio-only.json` (ignored
local file); the one-off harness is saved alongside it. No evaluation row or
learner findings were changed.
