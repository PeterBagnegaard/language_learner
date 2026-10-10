# ADR 0028: Transcribe learner windows separately

Date: 2026-10-10
Status: Accepted

## Problem

Full-track GPT transcription returns text without word timestamps. Greedy matching
against live transcripts assigned a following “Ich” to the previous learner turn
in b819 v25. Text similarity cannot establish acoustic boundaries.

## Decision

The simple pipeline builds consecutive learner windows first, crops retained
learner audio to each complete window, and makes one transcription request per
window with concurrency two. It never invokes full-track text alignment in this
mode. The same crop is reused by Realtime error detection. Missing/clipped audio
or failed transcription fails the evaluation; partial findings are not published.

One transcript segment owns the complete window, including all adjacent learner
fragments and pauses. Its timestamps are the supplied crop boundaries. The first
source turn ID anchors the existing segment storage contract; sourceTurnIds and
windowId in metadata preserve full ownership. There is no guessed internal
word/fragment alignment. Grouped segments are not copied into a single source
turn's legacy evaluationTranscript cache; publication clears stale learner caches
and only single-turn segments populate that cache. The evaluation transcript is
the complete versioned representation.

All transcriptions finish before text discovery/adjudication so preceding context
is deterministic. Detection/adjudication retain their bounded concurrency. Tutor
text stays sourced from Realtime. Stored full-track runs and adjudicator replay
remain readable and retain their original transcript provenance. Legacy strategies
continue their existing transcription behavior.

## Inspectability

Record each window's crop source, boundaries, media type, byte count, SHA-256,
model/prompt/language fields, response, usage, and latency. Never embed credentials
or raw audio bytes in traces. The inspector exposes per-window transcription
records. Its audio card identifies the full recording as the source for cropped
requests, rather than claiming it is the new request payload.

## Consequences

Less audio is submitted, but more requests are made; cost savings depend on billing
and are not guaranteed. Two concurrent requests bound provider load. Word timestamps
are unnecessary to establish window ownership. Recorder/tutor boundary errors,
audio overlap, and transcription normalization remain possible and are separate
from the removed text-redistribution failure.
