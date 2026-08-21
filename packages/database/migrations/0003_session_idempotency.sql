ALTER TABLE sessions
  ADD COLUMN idempotency_key text;

CREATE UNIQUE INDEX sessions_owner_idempotency_uq
  ON sessions (owner_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
