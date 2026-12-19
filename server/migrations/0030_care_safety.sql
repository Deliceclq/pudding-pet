-- Contacts are isolated from the public order snapshot and removed on closure.
CREATE TABLE care_contacts (
  request_id TEXT PRIMARY KEY REFERENCES care_requests(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 16),
  phone TEXT NOT NULL CHECK(length(phone)=11),
  consent_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER forget_contact AFTER UPDATE OF status ON care_requests
WHEN NEW.status IN ('completed','cancelled')
BEGIN
  DELETE FROM care_contacts WHERE request_id=NEW.id;
END;
CREATE TABLE care_handoffs (
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  step INTEGER NOT NULL CHECK(step BETWEEN 1 AND 4),
  actor TEXT NOT NULL REFERENCES accounts(id),
  at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(request_id,step)
);
CREATE TRIGGER handoff_alert AFTER INSERT ON care_handoffs
BEGIN
  INSERT INTO member_inbox(account_id,kind,destination,summary)
    SELECT CASE WHEN NEW.actor=r.owner_id THEN o.sitter_id ELSE r.owner_id END,'handoff','#order/'||r.id,
      json_extract(r.details,'$.petName')||' · '||CASE NEW.step WHEN 1 THEN '主人已交出钥匙，请确认收取'
      WHEN 2 THEN '喂养师已确认收到钥匙' WHEN 3 THEN '喂养师已归还钥匙，请确认收回' ELSE '主人已确认收回钥匙' END
    FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted' WHERE r.id=NEW.request_id;
END;
ALTER TABLE care_reports ADD COLUMN pet_alert TEXT;
CREATE TRIGGER pet_alert_notify AFTER INSERT ON care_reports WHEN NEW.pet_alert IS NOT NULL
BEGIN
  INSERT INTO member_inbox(account_id,kind,destination,summary)
    SELECT CASE WHEN NEW.reporter_id=r.owner_id THEN o.sitter_id ELSE r.owner_id END,'pet_alert','#order/'||r.id,
      json_extract(r.details,'$.petName')||' · '||NEW.pet_alert||'，请尽快查看并联系对方'
    FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted' WHERE r.id=NEW.request_id;
END;
CREATE TABLE sitter_public_identity (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  consent_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Re-verification should never silently restore profile visibility.
CREATE TRIGGER unshare_in_person AFTER UPDATE OF status ON identity_checks
WHEN OLD.status='approved' AND NEW.status<>'approved'
BEGIN
  DELETE FROM sitter_public_identity WHERE account_id=NEW.member;
END;
CREATE TRIGGER unshare_online AFTER UPDATE OF status ON online_identity_flows
WHEN OLD.status='verified' AND NEW.status<>'verified'
BEGIN
  DELETE FROM sitter_public_identity WHERE account_id=NEW.account_id;
END;
