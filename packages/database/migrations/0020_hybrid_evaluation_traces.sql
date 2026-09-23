ALTER TABLE evaluation_stage_traces
  DROP CONSTRAINT evaluation_stage_traces_stage_valid;

ALTER TABLE evaluation_stage_traces
  ADD CONSTRAINT evaluation_stage_traces_stage_valid CHECK (
    stage IN (
      'transcription',
      'evidence_preparation',
      'audio_discovery',
      'text_discovery',
      'candidate_merge',
      'linguistic_adjudication',
      'proposal_generation',
      'audio_verification',
      'adjudication',
      'recommendation_selection'
    )
  );
