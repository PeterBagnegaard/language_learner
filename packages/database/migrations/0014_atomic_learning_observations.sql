ALTER TABLE learning_observations
  ADD COLUMN source_annotation_id uuid
  REFERENCES evaluation_proposal_annotations(id) ON DELETE RESTRICT;

CREATE INDEX learning_observations_source_annotation_idx
  ON learning_observations (source_annotation_id);
