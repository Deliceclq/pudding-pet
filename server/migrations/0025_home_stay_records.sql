-- Keep confirmed status during a stay so capacity, messaging and payment checks remain active.
ALTER TABLE home_bookings ADD COLUMN checkin_at INTEGER;
ALTER TABLE home_bookings ADD COLUMN handover_at INTEGER;
ALTER TABLE home_bookings ADD COLUMN checkout_at INTEGER;
ALTER TABLE home_bookings ADD COLUMN confirmed_at INTEGER;
ALTER TABLE home_bookings ADD COLUMN cancelled_by TEXT;
ALTER TABLE home_bookings ADD COLUMN host_rating INTEGER CHECK(host_rating BETWEEN 1 AND 5);
ALTER TABLE home_bookings ADD COLUMN host_comment TEXT;

-- Old bookings only retain the last status change. Never infer a physical handover.
UPDATE home_bookings SET confirmed_at=updated WHERE slot='' AND status='confirmed';

CREATE TABLE home_stay_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL REFERENCES home_bookings(id) ON DELETE CASCADE,
  author TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
  photo TEXT NOT NULL DEFAULT '' CHECK(length(photo)<=120000),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE(booking_id,day)
);

-- 0013 already schedules the arrival reminder. Both reminders use Beijing time.
CREATE VIEW stay_departure_notices AS
SELECT a.id AS recipient,b.id AS booking,json_extract(b.details,'$.title')||' · '||b.departure||
  COALESCE(' '||json_extract(b.details,'$.departureTime'),'') AS summary,
  unixepoch(b.departure,'-8 hours') AS due
FROM home_bookings b JOIN homes h ON h.id=b.home_id JOIN accounts a ON a.id IN (h.host,b.guest)
WHERE h.kind='stay' AND b.status='confirmed';

INSERT INTO member_inbox(account_id,booking,kind,destination,summary,due_at)
  SELECT recipient,booking,'home_departure','homes#mine',summary,due
  FROM stay_departure_notices WHERE due>=unixepoch(date('now','+8 hours'),'-8 hours');

CREATE TRIGGER stay_on_status AFTER UPDATE OF status ON home_bookings
WHEN NEW.slot='' AND OLD.status<>NEW.status
BEGIN
  DELETE FROM member_inbox WHERE booking=NEW.id AND kind IN ('home_departure','home_handover');
  INSERT INTO member_inbox(account_id,booking,kind,destination,summary,due_at)
    SELECT recipient,booking,'home_departure','homes#mine',summary,due FROM stay_departure_notices WHERE booking=NEW.id;
END;

CREATE TRIGGER inbox_home_checkin AFTER UPDATE OF checkin_at ON home_bookings
WHEN NEW.checkin_at IS NOT NULL AND OLD.checkin_at IS NULL
BEGIN
  DELETE FROM member_inbox WHERE booking=NEW.id AND kind='home_upcoming';
  INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
  VALUES(NEW.guest,NEW.id,'home_checkin','homes#mine',json_extract(NEW.details,'$.title')||' · '||NEW.arrival);
END;
CREATE TRIGGER inbox_home_handover AFTER UPDATE OF handover_at ON home_bookings
WHEN NEW.handover_at IS NOT NULL AND OLD.handover_at IS NULL
BEGIN
  INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
  VALUES(NEW.guest,NEW.id,'home_handover','homes#mine',json_extract(NEW.details,'$.title')||' · 请在实际接回后确认');
END;
CREATE TRIGGER inbox_home_host_rating AFTER UPDATE OF host_rating ON home_bookings
WHEN NEW.host_rating IS NOT NULL AND OLD.host_rating IS NULL
BEGIN
  INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
  VALUES(NEW.guest,NEW.id,'home_host_rating','homes#mine',json_extract(NEW.details,'$.title'));
END;

CREATE TRIGGER inbox_home_stay_update AFTER INSERT ON home_stay_updates
BEGIN
  INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
  SELECT guest,NEW.booking_id,'home_stay_update','homes#mine',json_extract(details,'$.title')||' · '||NEW.day
  FROM home_bookings WHERE id=NEW.booking_id;
END;
CREATE TRIGGER inbox_home_stay_edit AFTER UPDATE OF version ON home_stay_updates
BEGIN
  INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
  SELECT guest,NEW.booking_id,'home_stay_update','homes#mine',json_extract(details,'$.title')||' · '||NEW.day||' 已更新'
  FROM home_bookings WHERE id=NEW.booking_id;
END;

-- One internal entry per guest-confirmed stay. Unpaid bookings never fund a withdrawal.
CREATE TABLE stay_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL UNIQUE REFERENCES home_bookings(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','held','cancelled')),
  reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  reviewed_at INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER stay_on_checkout AFTER UPDATE OF status ON home_bookings
WHEN NEW.slot='' AND NEW.status='completed' AND OLD.status='confirmed' AND NEW.checkout_at IS NOT NULL AND NEW.total>0
BEGIN
  INSERT INTO stay_settlements(booking_id) VALUES(NEW.id);
END;

-- The two tables have independent IDs. Only released, non-disputed payments can fund withdrawals.
CREATE VIEW service_ledger AS
WITH services AS (
  SELECT 'care' AS kind,s.id,o.sitter_id AS earner,r.owner_id AS payer,s.request_id,s.gross_cents AS total,
    s.status AS decision,s.created_at,s.paid_at,s.reviewed_at,s.note,json_extract(r.details,'$.petName') AS pet_name,
    CASE json_extract(r.details,'$.service') WHEN 'cat' THEN '上门喂猫' WHEN 'dog' THEN '上门遛狗' ELSE '宠物照护' END AS service_label,
    COALESCE(json_extract(r.details,'$.date'),json_extract(r.details,'$.visits[0].date')) AS service_date
  FROM care_settlements s JOIN care_offers o ON o.request_id=s.request_id AND o.status='accepted'
    JOIN care_requests r ON r.id=s.request_id AND r.status='completed'
  UNION ALL
  SELECT 'home',s.id,h.host,b.guest,b.id,b.total,s.status,s.created_at,NULL,s.reviewed_at,s.note,
    json_extract(b.details,'$.title'),'家庭寄宿',b.arrival
  FROM stay_settlements s JOIN home_bookings b ON b.id=s.booking_id AND b.status='completed'
    JOIN homes h ON h.id=b.home_id AND h.kind='stay'
), amounts AS (
  SELECT t.*,
    CASE WHEN t.decision='paid' THEN 'paid'
      WHEN t.decision='cancelled' OR p.status IN ('refunded','cancelled') THEN 'cancelled'
      WHEN p.status='refund_pending' OR EXISTS(SELECT 1 FROM payment_refunds WHERE payment_id=p.id AND status IN ('pending','approved')) THEN 'refunding'
      WHEN p.id IS NULL OR p.status NOT IN ('released','partially_refunded') THEN 'unpaid'
      ELSE t.decision END AS status,
    max(t.total-COALESCE((SELECT SUM(amount_cents) FROM payment_refunds WHERE payment_id=p.id AND status='processed'),0),0) AS gross_cents
  FROM services t LEFT JOIN payment_orders p ON p.order_type=t.kind AND p.order_id=t.request_id
    AND p.payee_id=t.earner AND p.payer_id=t.payer AND p.amount_cents=t.total
)
SELECT *,cast(gross_cents/10 AS INTEGER) AS platform_fee_cents,
  gross_cents-cast(gross_cents/10 AS INTEGER) AS sitter_cents FROM amounts;

CREATE VIEW service_balances AS
SELECT a.id AS account_id,
  COALESCE((SELECT SUM(sitter_cents) FROM service_ledger s WHERE earner=a.id AND s.status='approved'),0)
  - COALESCE((SELECT SUM(amount_cents) FROM sitter_withdrawals w WHERE w.account_id=a.id AND w.status IN ('pending','approved','paid')),0)
  AS available FROM accounts a;
