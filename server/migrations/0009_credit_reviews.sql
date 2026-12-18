-- 信用处理只追加记录，复核有误时可更正，保留之前的结论。
CREATE TABLE care_credit_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES care_order_events(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK(decision IN ('count','exclude')),
  note TEXT NOT NULL CHECK(length(note) BETWEEN 2 AND 300),
  reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  reviewed_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX care_credit_reviews_event ON care_credit_reviews(event_id,id DESC);

-- 同一订单、同一人重复记录时只处理第一条。爽约由主人报告，退出由喂养师本人发起。
CREATE VIEW care_credit_cases AS
SELECT e.id AS event_id,e.request_id,e.kind,r.owner_id,o.sitter_id,
       c.id AS review_id,c.decision,c.note,c.reviewed_by,c.reviewed_at
FROM care_order_events e
JOIN care_requests r ON r.id=e.request_id
JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
LEFT JOIN care_credit_reviews c ON c.id=(
  SELECT MAX(v.id) FROM care_credit_reviews v WHERE v.event_id=e.id
)
WHERE ((e.kind='cancelled' AND r.status='cancelled' AND e.actor_id=o.sitter_id)
    OR (e.kind='no_show' AND e.actor_id=r.owner_id))
  AND NOT EXISTS (
    SELECT 1 FROM care_order_events prev WHERE prev.request_id=e.request_id
      AND prev.kind=e.kind AND prev.actor_id=e.actor_id AND prev.id<e.id
  );
