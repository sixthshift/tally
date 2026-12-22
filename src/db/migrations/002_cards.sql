-- Cards, their photos, their entries and their audit trail (docs/spec.md §4).
--
-- Card numbers and PINs are ciphertext (`*_enc`, §7.4); photo bytes are
-- encrypted files at DATA_DIR/photos/<card_photo.id>. Entries are append-only:
-- nothing updates or deletes them. Every card query is scoped by the wallets
-- a user belongs to, so the indexes lead with wallet_id and card_id.

CREATE TABLE card (
  id TEXT PRIMARY KEY,
  wallet_id TEXT NOT NULL REFERENCES wallet (id) ON DELETE CASCADE,
  merchant TEXT NOT NULL,
  label TEXT,
  number_enc TEXT,
  number_last4 TEXT,
  pin_enc TEXT,
  barcode TEXT NOT NULL DEFAULT 'code128' CHECK (barcode IN ('code128', 'qr', 'ean13', 'none')),
  currency TEXT NOT NULL DEFAULT 'AUD',
  expires_on TEXT,
  balance_url TEXT,
  notes TEXT,
  -- Set only by a person archiving the card. Empty and expired cards reach the
  -- archive through their status on the client, never through this column (§3.4).
  archived_at TEXT,
  created_by TEXT NOT NULL REFERENCES user (id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK ((number_enc IS NULL) = (number_last4 IS NULL))
);
CREATE INDEX card_wallet_id ON card (wallet_id);

-- At most one front and one back per card: a new photo of a side replaces the old.
CREATE TABLE card_photo (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES card (id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('front', 'back')),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  created_at TEXT NOT NULL,
  UNIQUE (card_id, side)
);

-- `id` is the client's, so an upload can be retried (§6). `occurred_at` is the
-- client's clock and decides order (§5); `received_at` is only for diagnosing.
CREATE TABLE entry (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES card (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('check', 'spend', 'topup', 'void')),
  amount_cents INTEGER NOT NULL,
  ref_entry_id TEXT REFERENCES entry (id),
  note TEXT,
  occurred_at TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES user (id),
  received_at TEXT NOT NULL,
  CHECK ((kind = 'void') = (ref_entry_id IS NOT NULL))
);
CREATE INDEX entry_card_id ON entry (card_id, occurred_at);

CREATE TABLE audit (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user (id),
  action TEXT NOT NULL CHECK (action IN ('reveal_pin', 'reveal_pin_refused', 'delete_card', 'move_card')),
  card_id TEXT NOT NULL REFERENCES card (id) ON DELETE CASCADE,
  at TEXT NOT NULL
);
CREATE INDEX audit_card_id ON audit (card_id, at);
-- The reveal rate limit counts one user's reveals in a window (§7.3).
CREATE INDEX audit_user_action_at ON audit (user_id, action, at);
