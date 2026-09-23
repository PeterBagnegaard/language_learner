CREATE TYPE media_timeline_alignment_method AS ENUM (
  'legacy_client_clock',
  'recorder_request',
  'recorder_start_bounds',
  'recorder_stop_duration_bounds',
  'native_sample_clock'
);

ALTER TABLE media_references
  ADD COLUMN timeline_alignment_method media_timeline_alignment_method,
  ADD COLUMN timeline_uncertainty_ms integer,
  ADD CONSTRAINT media_references_timeline_uncertainty_valid CHECK (
    timeline_uncertainty_ms IS NULL
    OR (timeline_uncertainty_ms >= 0 AND timeline_uncertainty_ms <= 60000)
  );

UPDATE media_references
SET timeline_alignment_method = 'legacy_client_clock'
WHERE timeline_alignment = 'estimated';

ALTER TABLE media_references
  ADD CONSTRAINT media_references_timeline_evidence_consistent CHECK (
    (
      timeline_alignment = 'unknown'
      AND timeline_alignment_method IS NULL
      AND timeline_uncertainty_ms IS NULL
    )
    OR
    (
      timeline_alignment <> 'unknown'
      AND timeline_alignment_method IS NOT NULL
    )
  );
