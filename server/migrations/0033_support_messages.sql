-- Conversation messages for the official support center.
CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  sender_role TEXT NOT NULL CHECK(sender_role IN ('user','admin')),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 2 AND 1200),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS support_messages_ticket ON support_messages(ticket_id,created_at,id);
CREATE TRIGGER IF NOT EXISTS support_admin_alert AFTER INSERT ON support_messages
WHEN NEW.sender_role='admin'
BEGIN
  INSERT INTO member_inbox(account_id,kind,destination,summary)
    SELECT account_id,'support_reply','#support/'||NEW.ticket_id,
      (SELECT subject FROM support_tickets WHERE id=NEW.ticket_id)
    FROM support_tickets WHERE id=NEW.ticket_id AND account_id IS NOT NULL;
END;

-- Preserve existing ticket conversations when upgrading from the one-reply
-- support format.
INSERT INTO support_messages(ticket_id,sender_id,sender_role,body,created_at)
SELECT id,account_id,'user',body,created_at
FROM support_tickets
WHERE account_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM support_messages m WHERE m.ticket_id=support_tickets.id AND m.sender_role='user'
);
INSERT INTO support_messages(ticket_id,sender_id,sender_role,body,created_at)
SELECT id,replied_by,'admin',admin_reply,COALESCE(replied_at,updated_at)
FROM support_tickets
WHERE replied_by IS NOT NULL AND length(admin_reply)>0 AND NOT EXISTS (
  SELECT 1 FROM support_messages m WHERE m.ticket_id=support_tickets.id AND m.sender_role='admin'
);
