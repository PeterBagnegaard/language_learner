CREATE TYPE media_timeline_alignment AS ENUM ('exact', 'estimated', 'unknown');

ALTER TABLE media_references
  ADD COLUMN timeline_start_ms integer,
  ADD COLUMN timeline_alignment media_timeline_alignment NOT NULL DEFAULT 'unknown',
  ADD CONSTRAINT media_references_timeline_start_valid CHECK (
    timeline_start_ms IS NULL
    OR (timeline_start_ms >= -600000 AND timeline_start_ms <= 7200000)
  ),
  ADD CONSTRAINT media_references_timeline_alignment_consistent CHECK (
    (timeline_alignment = 'unknown' AND timeline_start_ms IS NULL)
    OR
    (timeline_alignment <> 'unknown' AND timeline_start_ms IS NOT NULL)
  );
