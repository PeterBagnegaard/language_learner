UPDATE sessions
SET task_snapshot = jsonb_set(
  task_snapshot,
  '{scenario}',
  to_jsonb(COALESCE(task_snapshot ->> 'objective', 'Roleplay conversation')),
  true
)
WHERE NOT (task_snapshot ? 'scenario');
