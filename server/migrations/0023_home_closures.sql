-- Host-controlled temporary closures inside an approved home's published range.
-- A closure blocks new bookings for that date while existing confirmed bookings
-- must be handled before the host can close the date.
CREATE TABLE home_closures (
  home_id TEXT NOT NULL REFERENCES homes(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '' CHECK(length(reason)<=120),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(home_id,day),
  CHECK(day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
CREATE INDEX home_closures_day ON home_closures(day,home_id);
