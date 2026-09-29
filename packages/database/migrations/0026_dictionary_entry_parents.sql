ALTER TABLE dictionary_entries
  ADD COLUMN parent_id uuid REFERENCES dictionary_entries(id),
  ADD CONSTRAINT dictionary_entries_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id);
CREATE INDEX dictionary_entries_parent_idx ON dictionary_entries(parent_id);
