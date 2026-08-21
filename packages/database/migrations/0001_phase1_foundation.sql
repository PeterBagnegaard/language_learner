DO $$ BEGIN
  CREATE TYPE approximate_level AS ENUM ('beginner', 'elementary', 'intermediate', 'upper_intermediate', 'advanced');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE tutor_speech_speed AS ENUM ('slow', 'normal');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE task_type AS ENUM ('roleplay', 'visual_description');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE session_status AS ENUM ('created', 'active', 'ending', 'awaiting_evaluation', 'evaluating', 'review_ready', 'completed', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE task_outcome AS ENUM ('completed', 'partially_completed', 'abandoned', 'timed_out');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE turn_speaker AS ENUM ('learner', 'tutor');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE session_event_type AS ENUM ('hint_used', 'learning_candidate', 'task_criterion_completed', 'user_saved_vocabulary', 'task_completion_requested', 'language_switch');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_subject text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS learners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL UNIQUE REFERENCES app_users(id) ON DELETE CASCADE,
  primary_language text NOT NULL,
  target_language text NOT NULL,
  approximate_level approximate_level NOT NULL,
  tutor_speech_speed tutor_speech_speed NOT NULL,
  correction_preference text NOT NULL CHECK (correction_preference IN ('minimal', 'balanced', 'frequent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learners_languages_differ CHECK (primary_language <> target_language)
);

CREATE TABLE IF NOT EXISTS tasks (
  id uuid PRIMARY KEY,
  stable_key text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  type task_type NOT NULL,
  title text NOT NULL,
  primary_language text NOT NULL,
  target_language text NOT NULL,
  approximate_level approximate_level NOT NULL,
  learner_role text NOT NULL,
  tutor_role text NOT NULL,
  objective text NOT NULL,
  target_concepts jsonb NOT NULL DEFAULT '[]'::jsonb,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stable_key, version)
);

CREATE TABLE IF NOT EXISTS task_criteria (
  id uuid PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  key text NOT NULL,
  description text NOT NULL,
  required boolean NOT NULL DEFAULT true,
  position integer NOT NULL CHECK (position > 0),
  UNIQUE (task_id, key),
  UNIQUE (task_id, position)
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL REFERENCES learners(id) ON DELETE RESTRICT,
  owner_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
  task_snapshot jsonb NOT NULL,
  status session_status NOT NULL DEFAULT 'created',
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  started_at timestamptz,
  ended_at timestamptz,
  task_outcome task_outcome,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS turns (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  speaker turn_speaker NOT NULL,
  started_at_ms integer NOT NULL CHECK (started_at_ms >= 0),
  ended_at_ms integer NOT NULL,
  detected_language text,
  live_transcript text NOT NULL,
  evaluation_transcript text,
  audio_reference_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT turns_timing_valid CHECK (ended_at_ms >= started_at_ms),
  UNIQUE (session_id, id)
);

CREATE TABLE IF NOT EXISTS session_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  client_event_id text NOT NULL,
  turn_id uuid REFERENCES turns(id) ON DELETE RESTRICT,
  event_type session_event_type NOT NULL,
  criterion_id uuid REFERENCES task_criteria(id) ON DELETE RESTRICT,
  confidence real CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  event_payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, client_event_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS session_events_criterion_uq
  ON session_events (session_id, criterion_id)
  WHERE event_type = 'task_criterion_completed';
