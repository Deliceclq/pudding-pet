-- Conversation messages for the official support center.
CREATE TABLE support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK(role IN ('user','admin')),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 2 AND 1200),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX support_messages_ticket ON support_messages(ticket_id,id);

-- Preserve existing ticket conversations when upgrading from the one-reply
-- support format.
INSERT INTO support_messages(ticket_id,author_account_id,role,body,created_at)
SELECT id,account_id,'user',body,created_at
FROM support_tickets
WHERE account_id IS NOT NULL;
INSERT INTO support_messages(ticket_id,author_account_id,role,body,created_at)
SELECT id,replied_by,'admin',admin_reply,COALESCE(replied_at,updated_at)
FROM support_tickets
WHERE replied_by IS NOT NULL AND length(admin_reply)>0;
