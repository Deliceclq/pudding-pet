-- 单层推荐关系。邀请码只在推荐官审核通过后对外展示。
CREATE TABLE referral_promoters (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','withdrawn')),
  submitted_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  feedback TEXT NOT NULL DEFAULT '' CHECK(length(feedback)<=300)
);
CREATE INDEX referral_promoter_queue ON referral_promoters(status,submitted_at);

CREATE TABLE referral_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promoter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  invitee_id TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX referral_invites_promoter ON referral_invites(promoter_id,created_at DESC);

CREATE TABLE referral_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promoter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  invitee_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL UNIQUE REFERENCES care_requests(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL DEFAULT 1000 CHECK(amount_cents BETWEEN 1 AND 999900),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','paid')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  reviewed_at INTEGER,
  reviewed_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=300),
  UNIQUE(promoter_id,invitee_id)
);
CREATE INDEX referral_rewards_queue ON referral_rewards(status,created_at DESC);
CREATE INDEX referral_rewards_promoter ON referral_rewards(promoter_id,created_at DESC);

-- 首次完成的照护订单才形成奖励，避免注册刷量。金额需经管理员审核后人工发放。
CREATE TRIGGER referral_first_completed AFTER UPDATE OF status ON care_requests
WHEN NEW.status='completed' AND OLD.status<>'completed'
BEGIN
  INSERT INTO referral_rewards(promoter_id,invitee_id,request_id)
    SELECT i.promoter_id,i.invitee_id,NEW.id
    FROM referral_invites i
    JOIN referral_promoters p ON p.account_id=i.promoter_id AND p.status='approved'
    WHERE i.invitee_id=NEW.owner_id
      AND NOT EXISTS(SELECT 1 FROM referral_rewards r WHERE r.invitee_id=i.invitee_id);
END;
