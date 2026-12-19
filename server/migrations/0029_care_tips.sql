-- An optional whole-order tip is commission-free. Partial refunds reduce the tip first.
DROP TRIGGER settlement_on_complete;
CREATE TRIGGER settlement_on_complete AFTER UPDATE OF status ON care_requests
WHEN NEW.status='completed' AND OLD.status<>'completed'
BEGIN
  INSERT INTO care_settlements(request_id,gross_cents,platform_fee_cents,sitter_cents)
  SELECT NEW.id,base+tip,base/10,base+tip-base/10 FROM (
    SELECT CAST(json_extract(NEW.details,'$.budget') AS INTEGER)*100*COALESCE(json_array_length(NEW.details,'$.visits'),1) AS base,
      COALESCE(json_extract(NEW.details,'$.tip'),0)*100 AS tip
  ) WHERE NOT EXISTS(SELECT 1 FROM care_settlements WHERE request_id=NEW.id);
END;

DROP VIEW service_ledger;
CREATE VIEW service_ledger AS
WITH services AS (
  SELECT 'care' AS kind,s.id,o.sitter_id AS earner,r.owner_id AS payer,s.request_id,s.gross_cents AS total,COALESCE(json_extract(r.details,'$.tip'),0)*100 AS tip_cents,
    s.status AS decision,s.created_at,s.paid_at,s.reviewed_at,s.note,json_extract(r.details,'$.petName') AS pet_name,
    CASE json_extract(r.details,'$.service') WHEN 'cat' THEN '上门喂猫' WHEN 'dog' THEN '上门遛狗' ELSE '宠物照护' END AS service_label,
    COALESCE(json_extract(r.details,'$.date'),json_extract(r.details,'$.visits[0].date')) AS service_date
  FROM care_settlements s JOIN care_offers o ON o.request_id=s.request_id AND o.status='accepted'
    JOIN care_requests r ON r.id=s.request_id AND r.status='completed'
  UNION ALL
  SELECT 'home',s.id,h.host,b.guest,b.id,b.total,0,s.status,s.created_at,NULL,s.reviewed_at,s.note,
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
SELECT *,cast(min(gross_cents,total-tip_cents)/10 AS INTEGER) AS platform_fee_cents,
  gross_cents-cast(min(gross_cents,total-tip_cents)/10 AS INTEGER) AS sitter_cents FROM amounts;
