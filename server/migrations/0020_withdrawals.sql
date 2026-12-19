-- Manual withdrawal requests. Amounts are fen and this table records requests only.
CREATE TABLE sitter_withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK(amount_cents>=100),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','paid','rejected','cancelled')),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=300),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  paid_at INTEGER
);
CREATE INDEX sitter_withdrawals_account ON sitter_withdrawals(account_id,created_at DESC);
CREATE INDEX sitter_withdrawals_status ON sitter_withdrawals(status,created_at DESC);
