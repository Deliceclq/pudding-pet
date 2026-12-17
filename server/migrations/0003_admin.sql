-- 管理员仅由数据库所有者按已有账号 ID 指定。注册和个人资料接口没有授权能力。
CREATE TABLE admin_accounts (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  granted_at INTEGER NOT NULL DEFAULT (unixepoch())
);
-- 已有会话不能随授权自动获得后台访问权。
ALTER TABLE sessions ADD COLUMN started_at INTEGER NOT NULL DEFAULT 0;

ALTER TABLE sitter_applications ADD COLUMN reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL;
CREATE TABLE admin_reviews (
  application_id TEXT PRIMARY KEY NOT NULL,
  applicant_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reviewer_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
  feedback TEXT NOT NULL,
  reviewed_at INTEGER NOT NULL
);
CREATE INDEX reviews_time ON admin_reviews(reviewed_at DESC, application_id);
CREATE INDEX accounts_time ON accounts(created_at DESC, id);

-- 保留现有审核结果，以及后续每次审核的结论。重新申请后仍可追溯上次反馈。
INSERT INTO admin_reviews (application_id, applicant_id, decision, feedback, reviewed_at)
SELECT id, account_id, status, feedback, COALESCE(reviewed_at, submitted_at)
FROM sitter_applications WHERE status IN ('approved','rejected');

CREATE TRIGGER record_review AFTER UPDATE OF status ON sitter_applications
WHEN OLD.status='pending' AND NEW.status IN ('approved','rejected')
BEGIN
  INSERT INTO admin_reviews (application_id, applicant_id, reviewer_id, decision, feedback, reviewed_at)
  VALUES (NEW.id, NEW.account_id, NEW.reviewed_by, NEW.status, NEW.feedback, NEW.reviewed_at);
END;
