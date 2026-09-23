ALTER TABLE evaluations
  DROP CONSTRAINT evaluations_measurement_eligibility_valid;

UPDATE evaluations
SET measurement_eligible = false
WHERE strategy_key <> 'transcript_first_v1';

ALTER TABLE evaluations
  ADD CONSTRAINT evaluations_measurement_eligibility_valid
  CHECK (
    NOT measurement_eligible
    OR (
      purpose = 'learner'
      AND publication_eligible
      AND strategy_key = 'transcript_first_v1'
    )
  );
