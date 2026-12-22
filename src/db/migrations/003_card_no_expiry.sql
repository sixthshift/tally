-- "No expiry" as a fact of its own (docs/spec.md §4), so a card with no
-- `expires_on` can say whether it never expires or nobody recorded it.
--
-- Every card already here starts at 0. One without a date reads "Expiry not
-- recorded", because the old form defaulted to "No expiry" and nobody can tell
-- who meant it. No date is touched, and none is guessed.
ALTER TABLE card ADD COLUMN no_expiry INTEGER NOT NULL DEFAULT 0
  CHECK (no_expiry IN (0, 1) AND (no_expiry = 0 OR expires_on IS NULL));
