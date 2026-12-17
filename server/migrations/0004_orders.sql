CREATE TABLE care_requests (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  pet_id TEXT REFERENCES pets(id) ON DELETE SET NULL,
  details TEXT NOT NULL CHECK(json_valid(details)),
  status TEXT NOT NULL CHECK(status IN ('open','matched','in_progress','completed','cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX care_requests_owner ON care_requests(owner_id, created_at DESC);
CREATE INDEX care_requests_queue ON care_requests(status, created_at DESC);

CREATE TABLE care_offers (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  sitter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','rejected','withdrawn')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(request_id, sitter_id)
);
CREATE INDEX care_offers_request ON care_offers(request_id, status, created_at);
CREATE INDEX care_offers_sitter ON care_offers(sitter_id, status, created_at DESC);
