-- Sharing is separate from the original feedback. Existing orders remain private.
CREATE TABLE review_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  care_id INTEGER UNIQUE REFERENCES care_reviews(id) ON DELETE CASCADE,
  booking_id TEXT UNIQUE REFERENCES home_bookings(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','withdrawn')),
  submitted INTEGER NOT NULL DEFAULT (unixepoch()),
  reviewed INTEGER,
  reviewer TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '',
  CHECK ((care_id IS NULL) <> (booking_id IS NULL))
);
CREATE INDEX review_shares_queue ON review_shares(status,id DESC);

-- Only service buyers can share. Read public profile details at query time.
CREATE VIEW eligible_reviews AS
SELECT 'care' AS source, v.id AS source_id, r.owner_id AS author, o.sitter_id AS provider,
  s.id AS target, json_extract(s.details,'$.name') AS title, json_extract(r.details,'$.service') AS kind,
  v.rating, v.body, v.tags
FROM care_reviews v
JOIN care_requests r ON r.id=v.request_id AND r.status='completed' AND v.reviewer_id=r.owner_id
JOIN care_offers o ON o.request_id=r.id AND o.sitter_id=v.reviewee_id AND o.status='accepted'
JOIN sitter_applications s ON s.account_id=o.sitter_id AND s.status='approved'
WHERE v.hidden_at IS NULL AND length(trim(v.body))>0
UNION ALL
SELECT 'home', b.id, b.guest, h.host, h.id, json_extract(h.details,'$.title'), h.kind,
  b.rating, b.comment, '[]'
FROM home_bookings b JOIN reviewed_homes h ON h.id=b.home_id
WHERE b.status='completed' AND b.rating IS NOT NULL AND length(trim(b.comment))>0;

CREATE VIEW shared_reviews AS
SELECT x.id,x.status,x.submitted,x.reviewed,x.reviewer,x.reason,e.*
FROM review_shares x JOIN eligible_reviews e ON
  (e.source='care' AND e.source_id=x.care_id) OR (e.source='home' AND e.source_id=x.booking_id);

CREATE TRIGGER cancel_hidden_share AFTER UPDATE OF hidden_at ON care_reviews
WHEN NEW.hidden_at IS NOT NULL
BEGIN
  UPDATE review_shares SET status='withdrawn' WHERE care_id=NEW.id AND status IN ('pending','approved');
END;
