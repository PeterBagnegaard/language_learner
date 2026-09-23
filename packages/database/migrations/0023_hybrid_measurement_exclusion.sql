ALTER TABLE evaluations
  DROP CONSTRAINT evaluations_measurement_eligibility_valid;

ALTER TABLE evaluations
  ADD CONSTRAINT evaluations_measurement_eligibility_valid
  CHECK (
    NOT measurement_eligible
    OR (
      purpose = 'learner'
      AND publication_eligible
      AND strategy_key <> 'hybrid_audio_text_v1'
    )
  );
