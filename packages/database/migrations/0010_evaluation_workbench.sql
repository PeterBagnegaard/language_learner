ALTER TABLE evaluations
  ADD COLUMN policy_key text NOT NULL DEFAULT 'balanced_v1',
  ADD COLUMN policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN prompt_overlay text;

ALTER TABLE evaluations
  ADD CONSTRAINT evaluations_policy_key_valid CHECK (
    policy_key IN ('balanced_v1', 'communication_first_v1')
  ),
  ADD CONSTRAINT evaluations_prompt_overlay_length CHECK (
    prompt_overlay IS NULL OR length(prompt_overlay) <= 8000
  );

CREATE TABLE evaluation_stage_traces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id uuid NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  stage text NOT NULL,
  status text NOT NULL,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  output jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evaluation_stage_traces_stage_valid CHECK (
    stage IN (
      'transcription',
      'proposal_generation',
      'audio_verification',
      'adjudication',
      'recommendation_selection'
    )
  ),
  CONSTRAINT evaluation_stage_traces_status_valid CHECK (
    status IN ('completed', 'failed', 'skipped')
  ),
  UNIQUE (evaluation_id, stage)
);

CREATE INDEX evaluation_stage_traces_evaluation_idx
  ON evaluation_stage_traces (evaluation_id, created_at);

CREATE TABLE evaluation_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id uuid NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  proposal_key text,
  verdict text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evaluation_feedback_verdict_valid CHECK (
    verdict IN ('useful', 'correct_but_unimportant', 'incorrect', 'missed_error')
  ),
  CONSTRAINT evaluation_feedback_note_length CHECK (
    note IS NULL OR length(note) <= 4000
  ),
  CONSTRAINT evaluation_feedback_target_valid CHECK (
    (verdict = 'missed_error' AND proposal_key IS NULL)
    OR
    (verdict <> 'missed_error' AND proposal_key IS NOT NULL)
  )
);

CREATE INDEX evaluation_feedback_evaluation_idx
  ON evaluation_feedback (evaluation_id, created_at);

CREATE UNIQUE INDEX evaluation_feedback_proposal_uq
  ON evaluation_feedback (evaluation_id, proposal_key)
  WHERE proposal_key IS NOT NULL;

CREATE UNIQUE INDEX evaluation_feedback_missed_error_uq
  ON evaluation_feedback (evaluation_id)
  WHERE proposal_key IS NULL;
