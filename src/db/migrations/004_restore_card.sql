-- Restoring a deleted card, and saying where a moved one went (docs/spec.md
-- §3.4, §3.6). SQLite can't change a CHECK, so `audit` is rebuilt to allow
-- `restore_card`. Nothing refers to it, and every row is copied in its order.
--
-- The two new columns are set together, on a move only: the wallet the card
-- left, and its name and label as they were. People in the old wallet are told
-- from these, never from the card, which may since have been renamed somewhere
-- they can't see. Moves already here stay empty: nobody recorded where from.
CREATE TABLE audit_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user (id),
  action TEXT NOT NULL CHECK (action IN ('reveal_pin', 'reveal_pin_refused', 'delete_card', 'move_card', 'restore_card')),
  card_id TEXT NOT NULL REFERENCES card (id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  from_wallet_id TEXT REFERENCES wallet (id),
  card_name TEXT,
  CHECK ((from_wallet_id IS NULL) = (card_name IS NULL) AND (from_wallet_id IS NULL OR action = 'move_card'))
);
INSERT INTO audit_new (id, user_id, action, card_id, at) SELECT id, user_id, action, card_id, at FROM audit ORDER BY rowid;
DROP TABLE audit;
ALTER TABLE audit_new RENAME TO audit;
CREATE INDEX audit_card_id ON audit (card_id, at);
-- The reveal rate limit counts one user's reveals in a window (§7.3).
CREATE INDEX audit_user_action_at ON audit (user_id, action, at);
