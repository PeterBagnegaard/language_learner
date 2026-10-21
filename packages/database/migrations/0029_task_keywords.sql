ALTER TABLE tasks ADD COLUMN keywords jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE sessions ADD COLUMN keywords jsonb NOT NULL DEFAULT '[]'::jsonb;
