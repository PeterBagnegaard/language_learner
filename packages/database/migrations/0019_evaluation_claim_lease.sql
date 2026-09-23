ALTER TABLE evaluations
  ADD COLUMN claim_token uuid,
  ADD COLUMN claim_expires_at timestamptz;

ALTER TABLE evaluations
  ADD CONSTRAINT evaluations_claim_lease_consistent
  CHECK (
    (claim_token IS NULL AND claim_expires_at IS NULL)
    OR (claim_token IS NOT NULL AND claim_expires_at IS NOT NULL)
  );
