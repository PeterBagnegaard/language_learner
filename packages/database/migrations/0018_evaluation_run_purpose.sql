ALTER TABLE evaluations
  ADD COLUMN purpose text NOT NULL DEFAULT 'learner',
  ADD COLUMN publication_eligible boolean NOT NULL DEFAULT true;

ALTER TABLE evaluations
  ADD CONSTRAINT evaluations_purpose_valid
  CHECK (purpose IN ('learner', 'diagnostic'));

UPDATE evaluations
SET purpose = 'diagnostic', publication_eligible = false
WHERE strategy_key = 'realtime_audio_v1'
   OR COALESCE((provider_metadata->>'experimental')::boolean, false);

CREATE INDEX evaluations_learner_publication_idx
  ON evaluations (session_id, version DESC)
  WHERE purpose = 'learner' AND publication_eligible = true;
