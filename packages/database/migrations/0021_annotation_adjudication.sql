ALTER TABLE evaluation_proposal_annotations
  ADD COLUMN disposition text NOT NULL DEFAULT 'uncertain',
  ADD COLUMN disposition_reason text NOT NULL DEFAULT 'Historical annotation did not retain an independent decision';

ALTER TABLE evaluation_proposal_annotations
  ADD CONSTRAINT evaluation_proposal_annotations_disposition_valid
  CHECK (disposition IN ('accepted', 'rejected', 'uncertain'));
