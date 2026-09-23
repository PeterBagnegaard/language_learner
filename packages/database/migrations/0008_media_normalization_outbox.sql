ALTER TABLE job_outbox
  DROP CONSTRAINT job_outbox_type_valid,
  ADD CONSTRAINT job_outbox_type_valid CHECK (
    job_type IN ('evaluate_session', 'normalize_media')
  );
