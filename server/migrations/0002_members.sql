CREATE TABLE member_profiles (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL,
  city TEXT NOT NULL,
  avatar TEXT NOT NULL,
  bio TEXT NOT NULL
);

CREATE TABLE pets (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  details TEXT NOT NULL CHECK(json_valid(details)),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX pets_owner ON pets(account_id, created_at);

CREATE TABLE sitter_applications (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE,
  details TEXT NOT NULL CHECK(json_valid(details)),
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','withdrawn')),
  submitted_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  feedback TEXT NOT NULL DEFAULT ''
);
CREATE INDEX application_queue ON sitter_applications(status, submitted_at);
