CREATE TYPE media_reference_status AS ENUM ('pending', 'available', 'failed', 'deleted');
CREATE TYPE media_track_kind AS ENUM ('learner_audio', 'tutor_audio');

CREATE TABLE media_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  track_kind media_track_kind NOT NULL,
  storage_provider text NOT NULL,
  storage_bucket text NOT NULL,
  object_key text NOT NULL,
  media_type text NOT NULL,
  byte_length integer,
  duration_ms integer,
  checksum_sha256 text,
  status media_reference_status NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT media_references_byte_length_valid CHECK (byte_length IS NULL OR byte_length >= 0),
  CONSTRAINT media_references_duration_valid CHECK (duration_ms IS NULL OR duration_ms >= 0),
  CONSTRAINT media_references_checksum_valid CHECK (checksum_sha256 IS NULL OR checksum_sha256 ~ '^[a-f0-9]{64}$'),
  UNIQUE (storage_provider, storage_bucket, object_key)
);

CREATE INDEX media_references_session_idx ON media_references (session_id, created_at);
CREATE INDEX media_references_expiry_idx ON media_references (expires_at) WHERE status = 'available';

ALTER TABLE turns
  ADD CONSTRAINT turns_audio_reference_fk
  FOREIGN KEY (audio_reference_id) REFERENCES media_references(id) ON DELETE SET NULL;

CREATE TABLE job_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL,
  available_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT job_outbox_type_valid CHECK (job_type IN ('evaluate_session'))
);

CREATE INDEX job_outbox_pending_idx
  ON job_outbox (available_at, created_at)
  WHERE processed_at IS NULL;
