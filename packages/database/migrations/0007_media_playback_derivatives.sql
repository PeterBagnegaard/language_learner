CREATE TYPE media_playback_status AS ENUM (
  'not_required',
  'pending',
  'available',
  'failed'
);

ALTER TABLE media_references
  ADD COLUMN playback_status media_playback_status NOT NULL DEFAULT 'pending',
  ADD COLUMN playback_object_key text,
  ADD COLUMN playback_media_type text,
  ADD COLUMN playback_byte_length integer,
  ADD COLUMN playback_failure_code text,
  ADD CONSTRAINT media_references_playback_byte_length_valid CHECK (
    playback_byte_length IS NULL OR playback_byte_length >= 0
  ),
  ADD CONSTRAINT media_references_playback_state_consistent CHECK (
    (
      playback_status = 'available'
      AND playback_object_key IS NOT NULL
      AND playback_media_type IS NOT NULL
      AND playback_byte_length IS NOT NULL
      AND playback_failure_code IS NULL
    )
    OR
    (
      playback_status = 'failed'
      AND playback_object_key IS NULL
      AND playback_media_type IS NULL
      AND playback_byte_length IS NULL
      AND playback_failure_code IS NOT NULL
    )
    OR
    (
      playback_status IN ('not_required', 'pending')
      AND playback_object_key IS NULL
      AND playback_media_type IS NULL
      AND playback_byte_length IS NULL
      AND playback_failure_code IS NULL
    )
  );

UPDATE media_references
SET playback_status = 'not_required'
WHERE media_type IN ('audio/mp4', 'audio/m4a', 'audio/wav');

CREATE UNIQUE INDEX media_references_playback_object_uq
  ON media_references (storage_provider, storage_bucket, playback_object_key)
  WHERE playback_object_key IS NOT NULL;
