-- Manual document verification. Store the result and time-limited challenge digest only.
CREATE TABLE identity_checks (
  id TEXT PRIMARY KEY NOT NULL,
  member TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','withdrawn')),
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  updated INTEGER NOT NULL DEFAULT (unixepoch()),
  instructions TEXT NOT NULL DEFAULT '',
  feedback TEXT NOT NULL DEFAULT '',
  reviewer TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  digest TEXT,
  expires INTEGER
);
CREATE UNIQUE INDEX identity_current ON identity_checks(member) WHERE status IN ('pending','approved');
CREATE INDEX identity_history ON identity_checks(member,created DESC);
CREATE INDEX identity_queue ON identity_checks(status,updated DESC);

ALTER TABLE homes ADD COLUMN qualification TEXT CHECK(qualification IS NULL OR json_valid(qualification));
ALTER TABLE homes ADD COLUMN checklist TEXT CHECK(checklist IS NULL OR json_valid(checklist));

CREATE VIEW reviewed_homes AS
SELECT h.* FROM homes h JOIN identity_checks i ON i.member=h.host AND i.status='approved'
WHERE h.status='approved' AND h.checklist IS NOT NULL AND h.qualification IS NOT NULL
  AND json_extract(h.qualification,'$.until')>=date('now','+8 hours');

CREATE TRIGGER stop_unverified_homes AFTER UPDATE OF status ON identity_checks
WHEN OLD.status='approved' AND NEW.status<>'approved'
BEGIN
  UPDATE homes SET status='rejected',feedback='实名核验已失效，请重新核验并提交场地资料。',
    version=version+1,updated=unixepoch() WHERE host=NEW.member AND status IN ('paused','approved');
END;

CREATE TABLE safety_incidents (
  id TEXT PRIMARY KEY NOT NULL,
  booking TEXT NOT NULL REFERENCES home_bookings(id) ON DELETE CASCADE,
  reporter TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','handling','resolved')),
  feedback TEXT NOT NULL DEFAULT '',
  reviewer TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  updated INTEGER NOT NULL DEFAULT (unixepoch()),
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX safety_queue ON safety_incidents(status,updated DESC);
CREATE INDEX safety_mine ON safety_incidents(reporter,updated DESC);
CREATE UNIQUE INDEX open_safety_case ON safety_incidents(booking,reporter,category) WHERE status<>'resolved';
