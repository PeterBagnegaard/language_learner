DO $$
DECLARE
  existing_check text;
BEGIN
  SELECT conname INTO existing_check
  FROM pg_constraint
  WHERE conrelid = 'dictionary_entries'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%jsonb_array_length(forms)%'
  LIMIT 1;

  IF existing_check IS NOT NULL THEN
    EXECUTE format(
      'ALTER TABLE dictionary_entries DROP CONSTRAINT %I',
      existing_check
    );
  END IF;
END $$;

ALTER TABLE dictionary_entries
  ADD CONSTRAINT dictionary_entries_forms_array_check
  CHECK (
    jsonb_typeof(forms) = 'array'
    AND jsonb_array_length(forms) BETWEEN 0 AND 100
  );
