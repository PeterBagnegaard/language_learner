ALTER TABLE tasks
  ADD COLUMN owner_user_id uuid REFERENCES app_users(id) ON DELETE CASCADE,
  ADD COLUMN scenario text;

UPDATE tasks
SET scenario = objective
WHERE scenario IS NULL;

ALTER TABLE tasks
  ALTER COLUMN scenario SET NOT NULL;

CREATE INDEX tasks_owner_user_id_idx ON tasks (owner_user_id);
