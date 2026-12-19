-- Separate from the in-person checks required to open a home.
CREATE TABLE online_identity_flows (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('starting','pending','verified','failed','expired')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX online_identity_one_active ON online_identity_flows(account_id)
  WHERE status IN ('starting','pending','verified');
CREATE INDEX online_identity_recent ON online_identity_flows(account_id,created_at DESC);
