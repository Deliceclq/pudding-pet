-- Automatic invitations expire. A submitted offer or a direct invitation does not.
ALTER TABLE dispatch_settings ADD COLUMN minimum INTEGER NOT NULL DEFAULT 0 CHECK(minimum BETWEEN 0 AND 9999);
ALTER TABLE dispatch_settings ADD COLUMN service TEXT NOT NULL DEFAULT '' CHECK(service IN ('','cat','dog'));
ALTER TABLE dispatch_settings ADD COLUMN multiday INTEGER NOT NULL DEFAULT 1 CHECK(multiday IN (0,1));
ALTER TABLE care_dispatches ADD COLUMN assisted_by TEXT REFERENCES accounts(id) ON DELETE SET NULL;
CREATE INDEX dispatch_timeouts ON care_dispatches(sent_at) WHERE source='auto' AND state='waiting';

-- Preserve the unique audience even if an invitation is later pruned or skipped.
CREATE TABLE dispatch_receipts (
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  sitter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sent_at INTEGER NOT NULL,
  viewed_at INTEGER,
  PRIMARY KEY(request_id,sitter_id)
);
INSERT INTO dispatch_receipts(request_id,sitter_id,sent_at)
  SELECT request_id,sitter_id,sent_at FROM care_dispatches WHERE state='waiting';
CREATE TRIGGER dispatch_receipt AFTER INSERT ON care_dispatches WHEN NEW.state='waiting'
BEGIN
  INSERT INTO dispatch_receipts(request_id,sitter_id,sent_at) VALUES(NEW.request_id,NEW.sitter_id,NEW.sent_at)
    ON CONFLICT(request_id,sitter_id) DO NOTHING;
END;
CREATE VIEW dispatch_progress AS
SELECT r.id,r.created_at,r.owner_id,
  (SELECT count(*) FROM dispatch_receipts d WHERE d.request_id=r.id) AS invited,
  (SELECT count(*) FROM dispatch_receipts d WHERE d.request_id=r.id AND d.viewed_at IS NOT NULL) AS viewed,
  (SELECT count(*) FROM care_offers o WHERE o.request_id=r.id AND o.status='pending') AS applicants,
  (SELECT count(*) FROM care_dispatches d WHERE d.request_id=r.id AND d.state='waiting') AS waiting,
  unixepoch()-r.created_at AS age,
  json_extract(r.details,'$.date')>=date('now','+8 hours') AS current_day
FROM care_requests r WHERE r.status='open';

DROP VIEW auto_dispatch_pool;
CREATE VIEW auto_dispatch_pool AS
SELECT c.*,coalesce(json_extract(r.details,'$.urgent'),0) AS urgent FROM dispatch_candidates c
JOIN care_requests r ON r.id=c.request_id
WHERE c.local_area AND c.price_ok AND c.usual_hours
  AND NOT EXISTS (SELECT 1 FROM care_offers o WHERE o.request_id=c.request_id AND o.status='pending')
  AND NOT EXISTS(SELECT 1 FROM dispatch_settings p WHERE p.sitter_id=c.sitter_id AND (p.enabled=0
    OR p.minimum>json_extract(r.details,'$.budget')
    OR (p.service<>'' AND p.service<>json_extract(r.details,'$.service'))
    OR (p.multiday=0 AND json_array_length(r.details,'$.visits')>1)))
  AND NOT EXISTS(SELECT 1 FROM care_dispatches d WHERE d.request_id=c.request_id AND d.sitter_id=c.sitter_id)
  AND (SELECT count(*) FROM care_dispatches d WHERE d.sitter_id=c.sitter_id AND d.state='waiting' AND d.source='auto')<3
  AND (SELECT count(*) FROM care_dispatches d WHERE d.request_id=c.request_id AND d.state='waiting' AND d.source='auto')<3;

CREATE TRIGGER dispatch_expiry AFTER UPDATE OF state ON care_dispatches
WHEN OLD.state='waiting' AND NEW.state='expired' AND OLD.source='auto'
  AND EXISTS(SELECT 1 FROM care_requests WHERE id=NEW.request_id AND status='open')
BEGIN
  INSERT INTO care_dispatches(request_id,sitter_id,source)
    SELECT request_id,sitter_id,'auto' FROM auto_dispatch_pool c WHERE c.request_id=NEW.request_id
    ORDER BY (SELECT count(*) FROM care_dispatches d WHERE d.sitter_id=c.sitter_id AND d.state='waiting'),random()
    LIMIT 1;
END;
CREATE TRIGGER dispatch_preferences AFTER UPDATE OF minimum,service,multiday,enabled ON dispatch_settings
BEGIN
  DELETE FROM care_dispatches WHERE sitter_id=NEW.sitter_id AND state='waiting' AND source='auto'
    AND request_id IN (SELECT id FROM care_requests r WHERE NEW.enabled=0 OR NEW.minimum>json_extract(r.details,'$.budget')
      OR (NEW.service<>'' AND NEW.service<>json_extract(r.details,'$.service'))
      OR (NEW.multiday=0 AND json_array_length(r.details,'$.visits')>1));
END;
CREATE TRIGGER dispatch_budget AFTER UPDATE OF details ON care_requests
WHEN NEW.status='open' AND json_extract(NEW.details,'$.budget')>json_extract(OLD.details,'$.budget')
BEGIN
  INSERT INTO care_dispatches(request_id,sitter_id,source)
    SELECT request_id,sitter_id,'auto' FROM auto_dispatch_pool c WHERE c.request_id=NEW.id
    ORDER BY random() LIMIT max(0,3-(SELECT count(*) FROM care_dispatches WHERE request_id=NEW.id AND state='waiting' AND source='auto'));
END;
CREATE UNIQUE INDEX dispatch_nudge_once ON member_inbox(destination) WHERE kind='dispatch_nudge';
CREATE TRIGGER dispatch_nudge_close AFTER UPDATE OF status ON care_requests WHEN OLD.status='open' AND NEW.status<>'open'
BEGIN
  DELETE FROM member_inbox WHERE kind='dispatch_nudge' AND destination='#order/'||NEW.id;
END;
CREATE TRIGGER dispatch_nudge_applied AFTER INSERT ON care_offers
BEGIN
  UPDATE member_inbox SET read_at=unixepoch() WHERE kind='dispatch_nudge' AND destination='#order/'||NEW.request_id AND read_at IS NULL;
END;
