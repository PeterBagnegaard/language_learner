ALTER TABLE learning_observations
  DROP CONSTRAINT IF EXISTS learning_observations_evaluation_id_source_proposal_id_key;

DROP INDEX IF EXISTS learning_observations_proposal_uq;

CREATE UNIQUE INDEX learning_observations_annotation_uq
  ON learning_observations (evaluation_id, source_annotation_id);
