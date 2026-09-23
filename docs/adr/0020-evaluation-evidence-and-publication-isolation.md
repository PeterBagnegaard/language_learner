# ADR 0020: Evaluation evidence and publication isolation

- Status: Accepted
- Date: 2026-09-19

## Context

The transcript-first evaluator conflated acoustic confirmation with linguistic
acceptance, while diagnostic Realtime runs shared learner-session state with
published evaluations. Recorded/VAD turns also proved too small to assume that
one stored turn always equals one linguistic contribution.

## Decision

- Represent targeted audio results as acoustic support (`supported`,
  `contradicted`, or `unresolved`) separately from a proposal's linguistic
  assessment, classification confidence, and recommendation priority.
- Record acoustic support per annotation. Audio establishes what was spoken;
  it does not establish that the spoken form was wrong. When audio resolves the
  only stated uncertainty on an otherwise uncertain proposal, permit one
  bounded linguistic reassessment by the existing text provider. Intent or
  classification ambiguity remains unresolved.
- The blind audio pass receives languages and bounded preceding tutor context,
  but not the disputed learner transcript or either correction hypothesis. A
  separate forced-choice pass may inspect hypotheses and is labelled acoustic
  evidence rather than grammatical adjudication.
- Construct bounded, language-independent learner evidence windows from nearby
  recording fragments. Preserve all source turn IDs and intervals, do not cross
  a completed tutor contribution, and mark overlapping tutor audio as boundary
  uncertainty. Stored turns are not rewritten.
- Persist each evaluation run's immutable purpose (`learner` or `diagnostic`)
  and explicit publication eligibility. Inspector reruns are diagnostic.
  Diagnostics never change session status or become the default learner review.
  Their adjudicated observations remain in evaluation-run metadata rather than
  the learner-owned `learning_observations` table; the inspector projects that
  run-local data only when an explicit diagnostic version is requested.
  The learner-facing query selects the highest completed eligible learner run,
  falling back to its pending learner run only when no completed review exists.
- Persist the chosen strategy in the job payload and reject a retry whose
  strategy or purpose differs from the stored run. Bind a reconstructable
  execution snapshot before the first provider request and reject changes on
  retries.
- Claim a run with a persisted, bounded lease token. Concurrent workers skip a
  live lease, failed attempts clear it, and an expired lease can be reclaimed.
  Status changes, completion, and failure are scoped to the token so a stale
  attempt cannot overwrite a newer one.

## Consequences

- A clear recording can resolve transcript uncertainty without silently
  converting an ambiguous intent into an error.
- Mixed findings can yield an observation for a supported annotation while
  leaving another annotation unresolved.
- Diagnostic comparisons can complete, fail, or arrive out of order without
  hiding a published learner review or changing learner state.
- Evidence windows improve fragment and self-repair handling, but they remain a
  conservative timing heuristic. Automatic VAD calibration and LLM-based
  segmentation remain outside the MVP.
- Existing experimental Realtime runs are migrated to diagnostic,
  publication-ineligible status. Historical transcript-first runs remain
  eligible unless already recorded as experimental.
