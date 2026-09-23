-- Preserve pre-taxonomy evaluation data as provenance. The application does
-- not treat these free-form strings as controlled classification or expose
-- legacy proposal-targeted feedback as feedback on regenerated occurrences.

DROP INDEX IF EXISTS evaluation_feedback_proposal_uq;
ALTER TABLE evaluation_feedback
  DROP CONSTRAINT IF EXISTS evaluation_feedback_target_valid;
ALTER TABLE evaluation_feedback
  RENAME COLUMN proposal_key TO legacy_proposal_key;
ALTER TABLE evaluation_feedback
  ADD COLUMN proposal_id uuid REFERENCES evaluation_proposals(id) ON DELETE CASCADE;
ALTER TABLE evaluation_feedback
  ADD CONSTRAINT evaluation_feedback_target_valid CHECK (
    (verdict = 'missed_error' AND proposal_id IS NULL AND legacy_proposal_key IS NULL)
    OR (
      verdict <> 'missed_error'
      AND (
        (proposal_id IS NOT NULL AND legacy_proposal_key IS NULL)
        OR (proposal_id IS NULL AND legacy_proposal_key IS NOT NULL)
      )
    )
  );
CREATE UNIQUE INDEX evaluation_feedback_proposal_uq
  ON evaluation_feedback (evaluation_id, proposal_id)
  WHERE proposal_id IS NOT NULL;

DROP INDEX IF EXISTS evaluation_proposals_key_uq;
ALTER TABLE evaluation_proposals
  RENAME COLUMN proposal_key TO legacy_proposal_key;
ALTER TABLE evaluation_proposals
  ALTER COLUMN legacy_proposal_key DROP NOT NULL;
ALTER TABLE evaluation_proposals
  RENAME COLUMN concept_key TO legacy_concept_key;
ALTER TABLE evaluation_proposals
  ADD COLUMN taxonomy_id text,
  ADD COLUMN taxonomy_version integer,
  ADD COLUMN classification jsonb;
ALTER TABLE evaluation_proposals
  ADD CONSTRAINT evaluation_proposals_classification_consistent CHECK (
    (
      taxonomy_id IS NULL
      AND taxonomy_version IS NULL
      AND classification IS NULL
      AND legacy_proposal_key IS NOT NULL
    )
    OR (
      taxonomy_id IS NOT NULL
      AND taxonomy_version > 0
      AND jsonb_typeof(classification) = 'object'
      AND legacy_proposal_key IS NULL
    )
  );

ALTER TABLE learning_observations
  RENAME COLUMN concept_key TO legacy_concept_key;
ALTER TABLE learning_observations
  ADD COLUMN taxonomy_id text,
  ADD COLUMN taxonomy_version integer,
  ADD COLUMN classification jsonb;
ALTER TABLE learning_observations
  ADD CONSTRAINT learning_observations_classification_consistent CHECK (
    (
      taxonomy_id IS NULL
      AND taxonomy_version IS NULL
      AND classification IS NULL
    )
    OR (
      taxonomy_id IS NOT NULL
      AND taxonomy_version > 0
      AND jsonb_typeof(classification) = 'object'
    )
  );

CREATE INDEX evaluation_proposals_taxonomy_idx
  ON evaluation_proposals (taxonomy_id, taxonomy_version)
  WHERE taxonomy_id IS NOT NULL;
CREATE INDEX learning_observations_taxonomy_idx
  ON learning_observations (taxonomy_id, taxonomy_version)
  WHERE taxonomy_id IS NOT NULL;
