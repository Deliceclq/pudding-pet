-- 订单纠纷和评价举报。管理员只处理订单参与者提交的举报。
CREATE TABLE care_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  review_id INTEGER REFERENCES care_reviews(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK(category IN ('service','privacy','safety','review','other')),
  body TEXT NOT NULL CHECK(length(body)<=500),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','rejected')),
  admin_note TEXT NOT NULL DEFAULT '' CHECK(length(admin_note)<=500),
  handled_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  handled_at INTEGER,
  UNIQUE(request_id,reporter_id,review_id,category)
);
CREATE INDEX care_reports_queue ON care_reports(status,created_at DESC,id DESC);
CREATE INDEX care_reports_request ON care_reports(request_id,created_at DESC);
CREATE INDEX care_reports_reporter ON care_reports(reporter_id,created_at DESC);

ALTER TABLE care_reviews ADD COLUMN hidden_at INTEGER;
ALTER TABLE care_reviews ADD COLUMN hidden_by TEXT REFERENCES accounts(id) ON DELETE SET NULL;
ALTER TABLE care_reviews ADD COLUMN hide_reason TEXT NOT NULL DEFAULT '';
CREATE INDEX care_reviews_visible ON care_reviews(request_id,hidden_at,created_at);

