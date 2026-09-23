ALTER TABLE evaluations
  ADD COLUMN measurement_eligible boolean NOT NULL DEFAULT true;

UPDATE evaluations
SET measurement_eligible = false
WHERE purpose = 'diagnostic'
   OR strategy_key = 'hybrid_audio_text_v1';

ALTER TABLE evaluations
  ADD CONSTRAINT evaluations_measurement_eligibility_valid
  CHECK (
    NOT measurement_eligible
    OR (purpose = 'learner' AND publication_eligible)
  );
