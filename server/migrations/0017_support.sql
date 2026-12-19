CREATE TABLE support_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  guest_name TEXT NOT NULL DEFAULT '' CHECK(length(guest_name)<=40),
  contact TEXT NOT NULL DEFAULT '' CHECK(length(contact)<=100),
  category TEXT NOT NULL CHECK(category IN ('使用问题','订单帮助','账号登录','安全反馈','合作建议','其他')),
  subject TEXT NOT NULL CHECK(length(subject) BETWEEN 2 AND 80),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 5 AND 1200),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','handling','resolved')),
  admin_reply TEXT NOT NULL DEFAULT '' CHECK(length(admin_reply)<=1200),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  replied_at INTEGER,
  replied_by TEXT REFERENCES accounts(id) ON DELETE SET NULL
);
CREATE INDEX support_ticket_queue ON support_tickets(status,updated_at DESC,id DESC);
CREATE INDEX support_ticket_account ON support_tickets(account_id,created_at DESC,id DESC);
