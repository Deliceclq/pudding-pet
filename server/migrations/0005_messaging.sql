-- Monotonic IDs also serve as cursors for same-second messages and read receipts.
CREATE UNIQUE INDEX care_one_sitter ON care_offers(request_id) WHERE status='accepted';
CREATE TABLE care_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body)<=500),
  photo TEXT NOT NULL DEFAULT '' CHECK(length(photo)<=54000),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK(length(body)>0 OR length(photo)>0)
);
CREATE INDEX care_messages_request ON care_messages(request_id,id);

CREATE TABLE care_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  due_at INTEGER NOT NULL DEFAULT (unixepoch()),
  read_at INTEGER,
  UNIQUE(account_id,request_id,kind)
);
CREATE INDEX care_notifications_account ON care_notifications(account_id,due_at DESC,id DESC);
CREATE INDEX care_unread ON care_notifications(account_id,due_at) WHERE read_at IS NULL;

-- A new ID prevents a delayed read receipt clearing a newer unread message.
CREATE TRIGGER care_message_alert AFTER INSERT ON care_messages
BEGIN
  DELETE FROM care_notifications WHERE request_id=NEW.request_id AND kind='message' AND account_id<>NEW.sender_id;
  INSERT INTO care_notifications(account_id,request_id,kind)
    SELECT CASE WHEN NEW.sender_id=r.owner_id THEN o.sitter_id ELSE r.owner_id END,r.id,'message'
    FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    WHERE r.id=NEW.request_id;
END;

CREATE TRIGGER care_offer_alert AFTER INSERT ON care_offers
BEGIN
  DELETE FROM care_notifications WHERE request_id=NEW.request_id AND kind='offer';
  INSERT INTO care_notifications(account_id,request_id,kind)
    SELECT owner_id,id,'offer' FROM care_requests WHERE id=NEW.request_id;
END;

CREATE TRIGGER care_withdraw_alert AFTER DELETE ON care_offers
WHEN OLD.status='pending'
BEGIN
  DELETE FROM care_notifications WHERE request_id=OLD.request_id AND kind='offer'
    AND NOT EXISTS(SELECT 1 FROM care_offers WHERE request_id=OLD.request_id AND status='pending');
END;
CREATE INDEX care_notifications_request ON care_notifications(request_id,kind);

-- Both participants see a reminder from midnight in Beijing on the previous day.
CREATE VIEW care_upcoming AS
  SELECT r.id AS request_id, r.owner_id AS account_id,
    max(r.updated_at,unixepoch(json_extract(r.details,'$.date'),'-1 day','-8 hours')) AS due_at
    FROM care_requests r WHERE r.status='matched'
  UNION ALL
  SELECT r.id, o.sitter_id, max(r.updated_at,unixepoch(json_extract(r.details,'$.date'),'-1 day','-8 hours'))
    FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    WHERE r.status='matched';
INSERT INTO care_notifications(account_id,request_id,kind,due_at)
  SELECT account_id,request_id,'upcoming',due_at FROM care_upcoming;

-- The conditional acceptance, selection of a single sitter and notices commit together.
CREATE TRIGGER care_match AFTER UPDATE OF status ON care_offers
WHEN NEW.status='accepted' AND OLD.status='pending'
BEGIN
  UPDATE care_requests SET status='matched',updated_at=NEW.updated_at WHERE id=NEW.request_id;
  UPDATE care_offers SET status='rejected',updated_at=NEW.updated_at
    WHERE request_id=NEW.request_id AND status='pending';
  DELETE FROM care_notifications WHERE request_id=NEW.request_id AND kind='offer';
  INSERT INTO care_notifications(account_id,request_id,kind) VALUES(NEW.sitter_id,NEW.request_id,'matched');
  INSERT INTO care_notifications(account_id,request_id,kind,due_at)
    SELECT account_id,request_id,'upcoming',due_at FROM care_upcoming WHERE request_id=NEW.request_id;
END;

CREATE TRIGGER care_status_alert AFTER UPDATE OF status ON care_requests
WHEN NEW.status IN ('cancelled','in_progress','completed') AND OLD.status<>NEW.status
BEGIN
  DELETE FROM care_notifications WHERE request_id=NEW.id AND kind IN ('upcoming','offer','matched');
  UPDATE care_offers SET status='rejected',updated_at=NEW.updated_at
    WHERE request_id=NEW.id AND status='pending' AND NEW.status='cancelled';
  INSERT INTO care_notifications(account_id,request_id,kind)
    SELECT CASE WHEN NEW.status='in_progress' THEN NEW.owner_id ELSE sitter_id END,NEW.id,NEW.status
    FROM care_offers WHERE request_id=NEW.id AND status='accepted';
END;
