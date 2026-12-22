-- Login, wallets and membership (docs/spec.md §4, §7.1).
--
-- The first six tables are Better Auth's (core, the passkey plugin, and the
-- rate limiter's database storage), written by hand from its 1.7.7 schema with
-- snake_case columns; src/db/models/auth/schema.ts maps them back to the field
-- names Better Auth expects. Better Auth never migrates: this file is what
-- builds them. Timestamps are ISO-8601 UTC text, as everywhere else in Tally.

CREATE TABLE user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  -- Required and unique by Better Auth. Passkey-only accounts have no address,
  -- so Tally stores a placeholder under the reserved .invalid domain.
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE session (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX session_user_id ON session (user_id);

CREATE TABLE account (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at TEXT,
  refresh_token_expires_at TEXT,
  scope TEXT,
  password TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX account_user_id ON account (user_id);

-- WebAuthn challenges in flight, keyed by a random id the browser holds in a signed cookie.
CREATE TABLE verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX verification_identifier ON verification (identifier);

CREATE TABLE passkey (
  id TEXT PRIMARY KEY,
  name TEXT,
  public_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  counter INTEGER NOT NULL,
  device_type TEXT NOT NULL,
  backed_up INTEGER NOT NULL,
  transports TEXT,
  created_at TEXT,
  aaguid TEXT
);
CREATE INDEX passkey_user_id ON passkey (user_id);

-- Better Auth's limiter (every /api/auth/* route) and Tally's own (invite
-- redemption, PIN reveal) share this table; Tally's keys start with "tally:".
CREATE TABLE rate_limit (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  last_request INTEGER NOT NULL
);

CREATE TABLE wallet (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE wallet_member (
  wallet_id TEXT NOT NULL REFERENCES wallet (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (wallet_id, user_id)
);
CREATE INDEX wallet_member_user_id ON wallet_member (user_id);

-- Setup links, wallet invites and device links. Only the SHA-256 of a token is
-- stored; the token itself exists once, in the URL handed to a person.
CREATE TABLE invite (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('wallet', 'device', 'setup')),
  token_hash TEXT NOT NULL UNIQUE,
  wallet_id TEXT REFERENCES wallet (id) ON DELETE CASCADE,
  user_id TEXT REFERENCES user (id) ON DELETE CASCADE,
  created_by TEXT REFERENCES user (id) ON DELETE SET NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by TEXT REFERENCES user (id) ON DELETE SET NULL,
  CHECK ((kind = 'wallet') = (wallet_id IS NOT NULL)),
  CHECK ((kind = 'device') = (user_id IS NOT NULL))
);
CREATE INDEX invite_wallet_id ON invite (wallet_id);
