-- First contact is independent of orders and cannot reserve a visit.
CREATE TABLE care_inquiries (
  id TEXT PRIMARY KEY NOT NULL,
  customer_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sitter_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  customer_paused INTEGER NOT NULL DEFAULT 0,
  sitter_paused INTEGER NOT NULL DEFAULT 0,
  UNIQUE(customer_id,sitter_id),
  CHECK(customer_id<>sitter_id)
);
CREATE TABLE care_inquiry_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id TEXT NOT NULL REFERENCES care_inquiries(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX inquiry_history ON care_inquiry_messages(thread_id,id);

-- Keep a single entry for each participant. Do not copy private text into notifications.
CREATE TRIGGER inquiry_inbox AFTER INSERT ON care_inquiry_messages BEGIN
  DELETE FROM member_inbox WHERE kind='inquiry' AND destination='#conversation/'||NEW.thread_id;
  INSERT INTO member_inbox(account_id,kind,destination,summary,read_at)
    SELECT a.id,'inquiry','#conversation/'||i.id,
      CASE WHEN a.id=i.customer_id THEN json_extract(s.details,'$.name')
        ELSE '宠物主人 · '||upper(substr(i.id,1,5)) END,
      CASE WHEN a.id=NEW.sender_id THEN unixepoch() END
    FROM care_inquiries i JOIN sitter_applications s ON s.account_id=i.sitter_id
    JOIN accounts a ON a.id IN (i.customer_id,i.sitter_id)
    WHERE i.id=NEW.thread_id;
END;
CREATE TRIGGER inquiry_removed AFTER DELETE ON care_inquiries BEGIN
  DELETE FROM member_inbox WHERE kind='inquiry' AND destination='#conversation/'||OLD.id;
END;
