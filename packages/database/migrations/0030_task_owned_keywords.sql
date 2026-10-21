-- Move keywords collected during a session onto its parent task before
-- removing session-level storage. Existing task keywords retain priority;
-- duplicates are collapsed while preserving the first-seen ordering.
UPDATE tasks AS task
SET keywords = COALESCE(
  (
    SELECT jsonb_agg(item ORDER BY first_seen)
    FROM (
      SELECT item, MIN(sort_order) AS first_seen
      FROM (
        SELECT keyword.item, keyword.ordinality::bigint AS sort_order
        FROM jsonb_array_elements(task.keywords) WITH ORDINALITY AS keyword(item, ordinality)
        UNION ALL
        SELECT keyword.item,
          1000000 + ROW_NUMBER() OVER (
            ORDER BY session.created_at, session.id, keyword.ordinality
          ) AS sort_order
        FROM sessions AS session
        CROSS JOIN LATERAL jsonb_array_elements(session.keywords)
          WITH ORDINALITY AS keyword(item, ordinality)
        WHERE session.task_id = task.id
      ) AS all_keywords
      GROUP BY item
    ) AS distinct_keywords
  ),
  '[]'::jsonb
)
WHERE EXISTS (
  SELECT 1
  FROM sessions AS session
  WHERE session.task_id = task.id
    AND session.keywords <> '[]'::jsonb
);

ALTER TABLE sessions DROP COLUMN keywords;
