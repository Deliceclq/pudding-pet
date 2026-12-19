-- An invitation is never an offer. Only a sitter can submit an offer.
CREATE TABLE dispatch_settings (
  sitter_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
);
CREATE TABLE care_dispatches (
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  sitter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK(source IN ('auto','owner')),
  message TEXT NOT NULL DEFAULT '' CHECK(length(message)<=240),
  state TEXT NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','skipped','applied','expired')),
  sent_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(request_id,sitter_id)
);
CREATE INDEX dispatch_queue ON care_dispatches(sitter_id,state,source,sent_at);
CREATE INDEX dispatch_region ON sitter_applications(json_extract(details,'$.city'),status);
CREATE INDEX open_region ON care_requests(json_extract(details,'$.city'),status,json_extract(details,'$.date'));

-- Evaluate every visit. Explicit availability overrides the weekly preferences.
CREATE VIEW dispatch_candidates AS
SELECT r.id AS request_id,s.account_id AS sitter_id,r.created_at,
  json_extract(r.details,'$.date') AS first_day,
  rtrim(trim(json_extract(r.details,'$.area')),'区')=rtrim(trim(json_extract(s.details,'$.area')),'区') AS local_area,
  CAST(json_extract(r.details,'$.budget') AS INTEGER)>=
    json_extract(s.details,'$.'||json_extract(r.details,'$.service')||'Price') AS price_ok,
  NOT EXISTS (
    SELECT 1 FROM care_visits v LEFT JOIN sitter_availability a
      ON a.sitter_id=s.account_id AND a.day=v.day
    WHERE v.request_id=r.id AND a.day IS NULL AND (
      v.slot NOT IN (SELECT value FROM json_each(s.details,'$.times'))
      OR CASE WHEN strftime('%w',v.day) IN ('0','6') THEN '周末' ELSE '工作日' END
        NOT IN (SELECT value FROM json_each(s.details,'$.days')))
  ) AS usual_hours
FROM care_requests r JOIN sitter_applications s
  ON json_extract(s.details,'$.city')=json_extract(r.details,'$.city') AND s.status='approved'
WHERE r.status='open' AND r.owner_id<>s.account_id
  AND json_extract(r.details,'$.date')>=date('now','+8 hours')
  AND json_extract(r.details,'$.service') IN (SELECT value FROM json_each(s.details,'$.services'))
  AND NOT EXISTS (SELECT 1 FROM account_restrictions x WHERE x.account_id IN (s.account_id,r.owner_id)
    AND x.status='active' AND (x.expires_at IS NULL OR x.expires_at>unixepoch()))
  AND NOT EXISTS (SELECT 1 FROM care_offers o WHERE o.request_id=r.id AND o.sitter_id=s.account_id)
  AND NOT EXISTS (
    SELECT 1 FROM care_visits v LEFT JOIN sitter_availability a ON a.sitter_id=s.account_id AND a.day=v.day
    WHERE v.request_id=r.id AND (
      (a.day IS NOT NULL AND v.slot NOT IN (SELECT value FROM json_each(a.slots)))
      OR EXISTS (SELECT 1 FROM sitter_visits b WHERE b.sitter_id=s.account_id AND b.day=v.day AND b.slot=v.slot
        AND (b.status<>'completed' OR b.checked_at IS NOT NULL))
      OR (a.day IS NOT NULL AND
          (SELECT count(*) FROM care_visits i WHERE i.request_id=r.id AND i.day=v.day)
          + (SELECT count(*) FROM sitter_visits b WHERE b.sitter_id=s.account_id AND b.day=v.day
            AND (b.status<>'completed' OR b.checked_at IS NOT NULL))>a.capacity)
    )
  );

CREATE VIEW auto_dispatch_pool AS
SELECT c.* FROM dispatch_candidates c
WHERE c.local_area AND c.price_ok AND c.usual_hours
  AND NOT EXISTS (SELECT 1 FROM care_offers o WHERE o.request_id=c.request_id AND o.status='pending')
  AND NOT EXISTS(SELECT 1 FROM dispatch_settings p WHERE p.sitter_id=c.sitter_id AND p.enabled=0)
  AND NOT EXISTS(SELECT 1 FROM care_dispatches d WHERE d.request_id=c.request_id AND d.sitter_id=c.sitter_id)
  AND (SELECT count(*) FROM care_dispatches d WHERE d.sitter_id=c.sitter_id AND d.state='waiting' AND d.source='auto')<3
  AND (SELECT count(*) FROM care_dispatches d WHERE d.request_id=c.request_id AND d.state='waiting' AND d.source='auto')<3;

CREATE TRIGGER dispatch_on_publish AFTER INSERT ON care_requests WHEN NEW.status='open'
BEGIN
  INSERT INTO care_dispatches(request_id,sitter_id,source)
    SELECT request_id,sitter_id,'auto' FROM auto_dispatch_pool c WHERE c.request_id=NEW.id
    ORDER BY (SELECT count(*) FROM care_dispatches d WHERE d.sitter_id=c.sitter_id AND d.state='waiting'),random()
    LIMIT 3;
END;

CREATE TRIGGER dispatch_alert AFTER INSERT ON care_dispatches WHEN NEW.state='waiting'
BEGIN
  INSERT INTO care_notifications(account_id,request_id,kind)
    VALUES(NEW.sitter_id,NEW.request_id,CASE WHEN NEW.source='owner' THEN 'invite' ELSE 'dispatch' END)
    ON CONFLICT(account_id,request_id,kind) DO NOTHING;
END;
CREATE TRIGGER dispatch_retire AFTER UPDATE OF state ON care_dispatches WHEN NEW.state<>'waiting'
BEGIN
  DELETE FROM care_notifications WHERE account_id=NEW.sitter_id AND request_id=NEW.request_id AND kind IN ('dispatch','invite');
END;
CREATE TRIGGER dispatch_end AFTER UPDATE OF status ON care_requests WHEN OLD.status='open' AND NEW.status<>'open'
BEGIN
  UPDATE care_dispatches SET state='expired' WHERE request_id=NEW.id AND state='waiting';
  DELETE FROM care_notifications WHERE request_id=NEW.id AND kind IN ('dispatch','invite');
END;
CREATE TRIGGER dispatch_applied AFTER INSERT ON care_offers
BEGIN
  INSERT INTO care_dispatches(request_id,sitter_id,source,state)
    VALUES(NEW.request_id,NEW.sitter_id,'auto','applied')
    ON CONFLICT(request_id,sitter_id) DO UPDATE SET state='applied';
END;

CREATE TRIGGER dispatch_removed AFTER DELETE ON care_dispatches WHEN OLD.state='waiting'
BEGIN
  DELETE FROM care_notifications WHERE account_id=OLD.sitter_id AND request_id=OLD.request_id AND kind IN ('dispatch','invite');
END;
CREATE TRIGGER dispatch_suspended AFTER UPDATE OF status ON sitter_applications WHEN NEW.status<>'approved'
BEGIN
  DELETE FROM care_dispatches WHERE sitter_id=NEW.account_id AND state='waiting';
END;
CREATE VIEW invalid_dispatches AS
SELECT d.sitter_id,d.request_id FROM care_dispatches d
WHERE d.state='waiting' AND NOT EXISTS(
  SELECT 1 FROM dispatch_candidates c WHERE c.request_id=d.request_id AND c.sitter_id=d.sitter_id
  AND (d.source='owner' OR (c.local_area AND c.price_ok AND c.usual_hours AND NOT EXISTS(
    SELECT 1 FROM dispatch_settings p WHERE p.sitter_id=d.sitter_id AND p.enabled=0)))
);
CREATE TRIGGER dispatch_recheck AFTER UPDATE OF status,details ON care_requests
WHEN NEW.status IN ('matched','in_progress') AND (NEW.status<>OLD.status OR NEW.details<>OLD.details)
BEGIN
  DELETE FROM care_dispatches WHERE sitter_id=(SELECT sitter_id FROM care_offers WHERE request_id=NEW.id AND status='accepted')
    AND state='waiting' AND request_id IN (SELECT request_id FROM invalid_dispatches WHERE sitter_id=care_dispatches.sitter_id);
END;

-- A skip frees one invitation. Move it to another available sitter without touching their calendar.
CREATE TRIGGER dispatch_forward AFTER UPDATE OF state ON care_dispatches
WHEN OLD.state='waiting' AND NEW.state='skipped' AND OLD.source='auto'
BEGIN
  INSERT INTO care_dispatches(request_id,sitter_id,source)
    SELECT request_id,sitter_id,'auto' FROM auto_dispatch_pool c WHERE c.request_id=NEW.request_id
    ORDER BY (SELECT count(*) FROM care_dispatches d WHERE d.sitter_id=c.sitter_id AND d.state='waiting'),random()
    LIMIT 1;
END;

CREATE TRIGGER dispatch_owner_upgrade AFTER UPDATE OF source ON care_dispatches
WHEN OLD.source='auto' AND NEW.source='owner' AND NEW.state='waiting'
BEGIN
  DELETE FROM care_notifications WHERE account_id=NEW.sitter_id AND request_id=NEW.request_id AND kind='dispatch';
  INSERT INTO care_notifications(account_id,request_id,kind) VALUES(NEW.sitter_id,NEW.request_id,'invite')
    ON CONFLICT(account_id,request_id,kind) DO NOTHING;
END;
CREATE TRIGGER dispatch_restricted AFTER INSERT ON account_restrictions
WHEN NEW.status='active' AND (NEW.expires_at IS NULL OR NEW.expires_at>unixepoch())
BEGIN
  DELETE FROM care_dispatches WHERE state='waiting' AND (sitter_id=NEW.account_id OR request_id IN
    (SELECT id FROM care_requests WHERE owner_id=NEW.account_id AND status='open'));
END;
CREATE TRIGGER dispatch_restricted_again AFTER UPDATE ON account_restrictions
WHEN NEW.status='active' AND (NEW.expires_at IS NULL OR NEW.expires_at>unixepoch())
BEGIN
  DELETE FROM care_dispatches WHERE state='waiting' AND (sitter_id=NEW.account_id OR request_id IN
    (SELECT id FROM care_requests WHERE owner_id=NEW.account_id AND status='open'));
END;
