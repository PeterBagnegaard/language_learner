CREATE TABLE dictionary_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL REFERENCES learners(id) ON DELETE CASCADE,
  language text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  examples jsonb NOT NULL DEFAULT '[]',
  forms jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(forms) = 'array' AND jsonb_array_length(forms) BETWEEN 1 AND 100),
  CHECK (jsonb_typeof(examples) = 'array')
);
CREATE INDEX dictionary_entries_learner_language_idx ON dictionary_entries (learner_id, language);
