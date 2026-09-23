-- New evaluations treat a proposal row as one utterance-level finding and
-- persist independently reviewable linguistic annotations beneath it.

ALTER TABLE evaluation_proposals
  ADD COLUMN finding_kind text,
  ADD COLUMN assessment text,
  ADD COLUMN utterance text,
  ADD COLUMN intended_meaning text;

ALTER TABLE evaluation_proposals
  ADD CONSTRAINT evaluation_proposals_finding_kind_valid CHECK (
    finding_kind IS NULL OR finding_kind IN ('error', 'gap', 'successful_use')
  ),
  ADD CONSTRAINT evaluation_proposals_assessment_valid CHECK (
    assessment IS NULL OR assessment IN (
      'confirmed_issue',
      'acceptable_variant',
      'uncertain'
    )
  );

CREATE TABLE evaluation_proposal_annotations (
  id uuid PRIMARY KEY,
  proposal_id uuid NOT NULL REFERENCES evaluation_proposals(id) ON DELETE CASCADE,
  position integer NOT NULL,
  observation_type learning_observation_type NOT NULL,
  taxonomy_id text NOT NULL,
  taxonomy_version integer NOT NULL,
  classification jsonb NOT NULL,
  explanation text NOT NULL,
  confidence real NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evaluation_proposal_annotations_position_valid CHECK (position >= 0),
  CONSTRAINT evaluation_proposal_annotations_taxonomy_version_valid CHECK (taxonomy_version > 0),
  CONSTRAINT evaluation_proposal_annotations_classification_valid CHECK (jsonb_typeof(classification) = 'object'),
  CONSTRAINT evaluation_proposal_annotations_confidence_valid CHECK (confidence >= 0 AND confidence <= 1),
  UNIQUE (proposal_id, position),
  UNIQUE (proposal_id, id)
);

CREATE INDEX evaluation_proposal_annotations_proposal_idx
  ON evaluation_proposal_annotations (proposal_id);

ALTER TABLE evaluation_feedback
  DROP CONSTRAINT evaluation_feedback_target_valid;
DROP INDEX evaluation_feedback_proposal_uq;

ALTER TABLE evaluation_feedback
  ADD COLUMN annotation_id uuid REFERENCES evaluation_proposal_annotations(id) ON DELETE CASCADE;

ALTER TABLE evaluation_feedback
  ADD CONSTRAINT evaluation_feedback_target_valid CHECK (
    (
      verdict = 'missed_error'
      AND proposal_id IS NULL
      AND annotation_id IS NULL
      AND legacy_proposal_key IS NULL
    )
    OR (
      verdict <> 'missed_error'
      AND (
        (proposal_id IS NOT NULL AND legacy_proposal_key IS NULL)
        OR (
          proposal_id IS NULL
          AND annotation_id IS NULL
          AND legacy_proposal_key IS NOT NULL
        )
      )
    )
  );

CREATE UNIQUE INDEX evaluation_feedback_finding_uq
  ON evaluation_feedback (evaluation_id, proposal_id)
  WHERE proposal_id IS NOT NULL AND annotation_id IS NULL;

CREATE UNIQUE INDEX evaluation_feedback_annotation_uq
  ON evaluation_feedback (evaluation_id, annotation_id)
  WHERE annotation_id IS NOT NULL;

ALTER TABLE evaluations
  ADD COLUMN human_review_status text NOT NULL DEFAULT 'unreviewed',
  ADD COLUMN representative boolean NOT NULL DEFAULT false,
  ADD COLUMN human_review_note text,
  ADD COLUMN human_reviewed_at timestamptz;

ALTER TABLE evaluations
  ADD CONSTRAINT evaluations_human_review_status_valid CHECK (
    human_review_status IN ('unreviewed', 'in_review', 'reviewed')
  ),
  ADD CONSTRAINT evaluations_human_review_note_length CHECK (
    human_review_note IS NULL OR length(human_review_note) <= 4000
  ),
  ADD CONSTRAINT evaluations_representative_reviewed CHECK (
    NOT representative OR human_review_status = 'reviewed'
  );

CREATE INDEX evaluations_representative_idx
  ON evaluations (representative, completed_at)
  WHERE representative;
