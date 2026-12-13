ALTER TABLE sessions ADD COLUMN conversation_mode text NOT NULL DEFAULT 'speech'
  CHECK (conversation_mode IN ('speech', 'text'));
ALTER TABLE turns ADD COLUMN sequence integer;
CREATE UNIQUE INDEX turns_session_sequence_uq ON turns (session_id, sequence) WHERE sequence IS NOT NULL;
CREATE TABLE text_conversation_requests (
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  message_text text,
  learner_turn_id uuid,
  status text NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
  claim_token uuid NOT NULL,
  lease_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, request_id)
);

ALTER TABLE evaluation_transcript_segments DROP CONSTRAINT evaluation_transcript_source_valid;
ALTER TABLE evaluation_transcript_segments ADD CONSTRAINT evaluation_transcript_source_valid
  CHECK (source IN ('audio_transcription', 'live_fallback', 'golden', 'written_text'));
