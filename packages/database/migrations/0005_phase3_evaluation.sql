CREATE TYPE evaluation_run_status AS ENUM (
  'queued',
  'transcribing',
  'analyzing',
  'verifying',
  'completed',
  'failed'
);

CREATE TYPE evaluation_proposal_disposition AS ENUM (
  'accepted',
  'rejected',
  'uncertain',
  'merged'
);

CREATE TYPE learning_observation_type AS ENUM (
  'grammar',
  'vocabulary_gap',
  'word_choice',
  'syntax',
  'comprehension',
  'fluency',
  'pronunciation',
  'successful_reuse'
);

CREATE TABLE evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  version integer NOT NULL,
  status evaluation_run_status NOT NULL DEFAULT 'queued',
  strategy_key text NOT NULL,
  provider_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_code text,
  failure_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evaluations_version_positive CHECK (version > 0),
  CONSTRAINT evaluations_failure_fields_consistent CHECK (
    (status = 'failed' AND failure_code IS NOT NULL AND failure_message IS NOT NULL)
    OR
    (status <> 'failed' AND failure_code IS NULL AND failure_message IS NULL)
  ),
  UNIQUE (session_id, version)
);

CREATE INDEX evaluations_session_created_idx
  ON evaluations (session_id, version DESC);

CREATE TABLE evaluation_transcript_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id uuid NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  provider_segment_id text NOT NULL,
  turn_id uuid REFERENCES turns(id) ON DELETE SET NULL,
  speaker turn_speaker NOT NULL,
  start_ms integer NOT NULL,
  end_ms integer NOT NULL,
  transcript_text text NOT NULL,
  confidence real,
  source text NOT NULL,
  provider_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evaluation_transcript_timing_valid CHECK (
    start_ms >= 0 AND end_ms >= start_ms
  ),
  CONSTRAINT evaluation_transcript_confidence_valid CHECK (
    confidence IS NULL OR (confidence >= 0 AND confidence <= 1)
  ),
  CONSTRAINT evaluation_transcript_source_valid CHECK (
    source IN ('audio_transcription', 'live_fallback', 'golden')
  ),
  UNIQUE (evaluation_id, provider_segment_id)
);

CREATE INDEX evaluation_transcript_evaluation_time_idx
  ON evaluation_transcript_segments (evaluation_id, start_ms, end_ms);

CREATE TABLE evaluation_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id uuid NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  proposal_key text NOT NULL,
  observation_type learning_observation_type NOT NULL,
  concept_key text,
  observed_form text,
  expected_form text,
  explanation text NOT NULL,
  confidence real NOT NULL,
  importance text NOT NULL,
  recommended_for_review boolean NOT NULL,
  disposition evaluation_proposal_disposition NOT NULL,
  disposition_reason text NOT NULL,
  requires_audio_verification boolean NOT NULL,
  uncertainty_reasons jsonb NOT NULL,
  evidence jsonb NOT NULL,
  audio_verification jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evaluation_proposals_confidence_valid CHECK (
    confidence >= 0 AND confidence <= 1
  ),
  CONSTRAINT evaluation_proposals_importance_valid CHECK (
    importance IN ('low', 'medium', 'high')
  ),
  UNIQUE (evaluation_id, proposal_key)
);

CREATE INDEX evaluation_proposals_evaluation_disposition_idx
  ON evaluation_proposals (evaluation_id, disposition);

CREATE TABLE learning_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id uuid NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
  source_proposal_id uuid NOT NULL REFERENCES evaluation_proposals(id) ON DELETE RESTRICT,
  observation_type learning_observation_type NOT NULL,
  concept_key text,
  observed_form text,
  expected_form text,
  explanation text NOT NULL,
  confidence real NOT NULL,
  importance text NOT NULL,
  evidence jsonb NOT NULL,
  recommended_for_review boolean NOT NULL,
  priority_rank integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learning_observations_confidence_valid CHECK (
    confidence >= 0 AND confidence <= 1
  ),
  CONSTRAINT learning_observations_importance_valid CHECK (
    importance IN ('low', 'medium', 'high')
  ),
  CONSTRAINT learning_observations_priority_valid CHECK (
    priority_rank IS NULL OR (priority_rank >= 1 AND priority_rank <= 4)
  ),
  CONSTRAINT learning_observations_recommendation_consistent CHECK (
    (recommended_for_review AND priority_rank IS NOT NULL)
    OR
    (NOT recommended_for_review AND priority_rank IS NULL)
  ),
  UNIQUE (evaluation_id, source_proposal_id),
  UNIQUE (evaluation_id, priority_rank)
);

CREATE INDEX learning_observations_learner_created_idx
  ON learning_observations (learner_id, created_at DESC);
