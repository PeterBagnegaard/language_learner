-- Preserve every existing example, in order, before removing its separate field.
UPDATE dictionary_entries AS entry
SET description = concat_ws(E'\n\n', NULLIF(entry.description, ''),
    (SELECT string_agg('Example: ' || example.value, E'\n\n' ORDER BY example.ordinality)
     FROM jsonb_array_elements_text(entry.examples) WITH ORDINALITY AS example(value, ordinality))),
    revision = revision + 1,
    updated_at = now()
WHERE jsonb_array_length(entry.examples) > 0;
ALTER TABLE dictionary_entries DROP COLUMN examples;
