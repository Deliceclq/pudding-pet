-- Public listing, private address and reviewed cover are stored separately.
CREATE TABLE homes (
  id TEXT PRIMARY KEY NOT NULL,
  host TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('stay','cafe')),
  details TEXT NOT NULL CHECK(json_valid(details)),
  address TEXT NOT NULL,
  cover TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','paused')),
  version INTEGER NOT NULL DEFAULT 1,
  updated INTEGER NOT NULL DEFAULT (unixepoch()),
  feedback TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  reviewed_at INTEGER
);
CREATE INDEX home_public ON homes(status,kind,updated DESC);
CREATE INDEX home_owner ON homes(host,updated DESC);
CREATE TABLE home_bookings (
  id TEXT PRIMARY KEY NOT NULL,
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  guest TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  arrival TEXT NOT NULL, departure TEXT NOT NULL,
  slot TEXT NOT NULL, units INTEGER NOT NULL CHECK(units>0),
  total INTEGER NOT NULL CHECK(total>=0),
  details TEXT NOT NULL CHECK(json_valid(details)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','cancelled','declined','completed')),
  updated INTEGER NOT NULL DEFAULT (unixepoch()),
  rating INTEGER CHECK(rating BETWEEN 1 AND 5),
  comment TEXT
);
CREATE INDEX home_capacity ON home_bookings(home_id,status,arrival,departure,slot);
CREATE INDEX home_guest ON home_bookings(guest,updated DESC);
CREATE TRIGGER home_reject_pending AFTER UPDATE OF status ON homes WHEN NEW.status IN ('paused','rejected')
BEGIN
  UPDATE home_bookings SET status='declined',updated=unixepoch() WHERE home_id=NEW.id AND status='pending';
END;
CREATE TABLE home_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL REFERENCES home_bookings(id) ON DELETE CASCADE,
  author TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX home_chat ON home_messages(booking_id,id);
