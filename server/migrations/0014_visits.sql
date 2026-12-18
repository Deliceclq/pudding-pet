-- Plans are snapshots on the order. Old single visits need no data rewrite.
CREATE VIEW care_visits AS
SELECT r.id AS request_id, json_extract(v.value,'$.date') AS day,
  json_extract(v.value,'$.slot') AS slot
FROM care_requests r, json_each(COALESCE(json_extract(r.details,'$.visits'),
  json_array(json_object('date',json_extract(r.details,'$.date'),'slot',json_extract(r.details,'$.slot'))))) v;

CREATE TABLE sitter_availability (
  sitter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  slots TEXT NOT NULL CHECK(json_valid(slots)),
  capacity INTEGER NOT NULL CHECK(capacity BETWEEN 0 AND 3),
  PRIMARY KEY(sitter_id,day)
);

CREATE TABLE care_checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  slot TEXT NOT NULL CHECK(slot IN ('上午','下午','晚上')),
  author_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  report TEXT NOT NULL CHECK(length(report) BETWEEN 1 AND 500),
  photo TEXT NOT NULL DEFAULT '' CHECK(length(photo)<=54000),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(request_id,day,slot)
);

CREATE VIEW sitter_visits AS
SELECT o.sitter_id, v.request_id, v.day, v.slot, r.status,
  json_extract(r.details,'$.budget') AS budget, json_extract(r.details,'$.petName') AS pets,
  json_extract(r.details,'$.service') AS service, json_extract(r.details,'$.area') AS area,
  c.created_at AS checked_at
FROM care_offers o JOIN care_requests r ON r.id=o.request_id
JOIN care_visits v ON v.request_id=r.id
LEFT JOIN care_checkins c ON c.request_id=v.request_id AND c.day=v.day AND c.slot=v.slot
WHERE o.status='accepted' AND r.status IN ('matched','in_progress','completed');

-- Keep the original first-day reminder. Add one per subsequent day in the shared inbox.
CREATE TRIGGER care_plan_reminders AFTER UPDATE OF details,status ON care_requests
WHEN json_type(NEW.details,'$.visits')='array' AND
  (NEW.details<>OLD.details OR (OLD.status='open' AND NEW.status='matched'))
BEGIN
  DELETE FROM member_inbox WHERE destination='#order/'||NEW.id AND kind='visit_due';
  INSERT INTO member_inbox(account_id,kind,destination,summary,due_at)
    SELECT a.id,'visit_due','#order/'||NEW.id,
      json_extract(NEW.details,'$.petName')||' · '||v.day||' · '||group_concat(v.slot,'、'),
      max(unixepoch(),unixepoch(v.day,'-1 day','-8 hours'))
    FROM care_visits v JOIN accounts a ON a.id IN (NEW.owner_id,
      (SELECT sitter_id FROM care_offers WHERE request_id=NEW.id AND status='accepted'))
    WHERE v.request_id=NEW.id AND NEW.status IN ('matched','in_progress')
      AND (v.day>json_extract(NEW.details,'$.date') OR
        (NEW.status='in_progress' AND v.day>date('now','+8 hours')) )
      AND v.day>=date('now','+8 hours')
      AND NOT EXISTS(SELECT 1 FROM care_checkins c WHERE c.request_id=NEW.id AND c.day=v.day AND c.slot=v.slot)
    GROUP BY a.id,v.day;
END;

CREATE TRIGGER care_end_reminders AFTER UPDATE OF status ON care_requests
WHEN NEW.status IN ('completed','cancelled') AND OLD.status<>NEW.status
BEGIN
  DELETE FROM member_inbox WHERE kind='visit_due' AND destination='#order/'||NEW.id;
END;

CREATE TRIGGER care_visit_done AFTER INSERT ON care_checkins
BEGIN
  UPDATE care_requests SET status='in_progress',updated_at=NEW.created_at
    WHERE id=NEW.request_id AND status IN ('matched','in_progress');
  INSERT INTO member_inbox(account_id,kind,destination,summary)
    SELECT owner_id,'visit_done','#order/'||id,
      json_extract(details,'$.petName')||' · '||NEW.day||' · '||NEW.slot
    FROM care_requests WHERE id=NEW.request_id;
END;

-- Commit the replacement plan and its reminders with the other party's approval.
ALTER TABLE care_reschedules ADD COLUMN replacement TEXT;
CREATE TRIGGER care_move_visit AFTER UPDATE OF status ON care_reschedules
WHEN NEW.status='accepted' AND OLD.status='pending' AND NEW.replacement IS NOT NULL
BEGIN
  UPDATE care_requests SET details=NEW.replacement,updated_at=unixepoch() WHERE id=NEW.request_id;
  DELETE FROM care_notifications WHERE request_id=NEW.request_id AND kind='upcoming';
  INSERT INTO care_notifications(account_id,request_id,kind,due_at)
    SELECT account_id,request_id,'upcoming',due_at FROM care_upcoming WHERE request_id=NEW.request_id;
END;
CREATE INDEX care_inbox_destination ON member_inbox(destination,kind);
