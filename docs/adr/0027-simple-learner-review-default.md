# ADR 0027: Simple evaluation as the learner-review default

Date: 2026-10-08
Status: Accepted

The user explicitly selected `simple_audio_text_v1` as the default. New session
completion jobs use this strategy in API configuration, repository fallback, worker
configuration, and example environment. Explicit configuration and queued strategy
snapshots still take precedence. Hybrid and transcript-first remain selectable.
Simple findings are eligible for learner review but remain excluded from progress
measurement. This is a product default decision, not linguistic validation.

The user also requested the newest completed b819 diagnostic result on its ordinary
review page. Publish a new completed learner version copied from that specific
simple diagnostic, retaining transcript and stage artifacts and explicit source
provenance. Preserve the original diagnostic's purpose and eligibility. Do not
rerun models, copy human-review labels, or create learning observations/progress.
This is an explicitly requested local publication, not automatic publication of
future diagnostic reruns. The ordinary review continues selecting the latest
completed publication-eligible learner evaluation.
