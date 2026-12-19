-- Internal settlement ledger. Amounts are stored in fen and are not a payment record.
CREATE TABLE care_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL UNIQUE REFERENCES care_requests(id) ON DELETE CASCADE,
  gross_cents INTEGER NOT NULL CHECK(gross_cents>=0),
  platform_fee_cents INTEGER NOT NULL CHECK(platform_fee_cents>=0 AND platform_fee_cents<=gross_cents),
  sitter_cents INTEGER NOT NULL CHECK(sitter_cents=gross_cents-platform_fee_cents),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','paid','held','cancelled')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  paid_at INTEGER,
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=300)
);
CREATE INDEX care_settlements_status ON care_settlements(status,created_at DESC);
CREATE INDEX care_settlements_sitter ON care_settlements(request_id,status);

-- A completed order creates one internal settlement entry. The 10% platform fee
-- is a policy value for bookkeeping and must not be presented as a completed payout.
CREATE TRIGGER settlement_on_complete AFTER UPDATE OF status ON care_requests
WHEN NEW.status='completed' AND OLD.status<>'completed'
BEGIN
  INSERT INTO care_settlements(request_id,gross_cents,platform_fee_cents,sitter_cents)
  SELECT NEW.id,
    CAST(json_extract(NEW.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(NEW.details,'$.visits'),1),
    CAST(CAST(json_extract(NEW.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(NEW.details,'$.visits'),1)*10/100 AS INTEGER),
    CAST(json_extract(NEW.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(NEW.details,'$.visits'),1)
      - CAST(CAST(json_extract(NEW.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(NEW.details,'$.visits'),1)*10/100 AS INTEGER)
  WHERE NOT EXISTS(SELECT 1 FROM care_settlements WHERE request_id=NEW.id);
END;

-- Backfill completed orders created before the ledger migration.
INSERT INTO care_settlements(request_id,gross_cents,platform_fee_cents,sitter_cents,created_at)
SELECT r.id,
  CAST(json_extract(r.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(r.details,'$.visits'),1),
  CAST(CAST(json_extract(r.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(r.details,'$.visits'),1)*10/100 AS INTEGER),
  CAST(json_extract(r.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(r.details,'$.visits'),1)
    - CAST(CAST(json_extract(r.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(r.details,'$.visits'),1)*10/100 AS INTEGER),
  r.updated_at
FROM care_requests r
WHERE r.status='completed' AND NOT EXISTS(SELECT 1 FROM care_settlements s WHERE s.request_id=r.id);

-- A restriction is an operational block. It does not delete history or change credit scores.
CREATE TABLE account_restrictions (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 2 AND 300),
  expires_at INTEGER,
  created_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX account_restrictions_active ON account_restrictions(status,expires_at);
