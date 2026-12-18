-- Single monotonically increasing cursor for all notification sources.
CREATE TABLE member_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  care_id INTEGER UNIQUE REFERENCES care_notifications(id) ON DELETE CASCADE,
  booking TEXT REFERENCES home_bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  destination TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  due_at INTEGER NOT NULL DEFAULT (unixepoch()),
  read_at INTEGER
);
CREATE INDEX member_inbox_page ON member_inbox(account_id,due_at DESC,id DESC);
CREATE INDEX member_inbox_booking ON member_inbox(booking,kind,account_id);
INSERT INTO member_inbox(id,account_id,care_id,kind,due_at,read_at)
 SELECT id,account_id,id,kind,due_at,read_at FROM care_notifications;
CREATE TRIGGER inbox_care AFTER INSERT ON care_notifications BEGIN
 INSERT INTO member_inbox(account_id,care_id,kind,due_at,read_at)
 VALUES(NEW.account_id,NEW.id,NEW.kind,NEW.due_at,NEW.read_at);
END;
CREATE TRIGGER inbox_care_removed AFTER DELETE ON care_notifications BEGIN
 DELETE FROM member_inbox WHERE care_id=OLD.id;
END;
CREATE TRIGGER inbox_care_read AFTER UPDATE OF read_at ON member_inbox WHEN NEW.care_id IS NOT NULL BEGIN
 UPDATE care_notifications SET read_at=NEW.read_at WHERE id=NEW.care_id;
END;

-- Carry forward open requests and reminders for confirmed upcoming visits.
INSERT INTO member_inbox(account_id,booking,kind,destination,summary,due_at)
 SELECT h.host,b.id,'reservation','homes#mine',json_extract(b.details,'$.title')||' · '||b.arrival,b.updated
 FROM home_bookings b JOIN homes h ON b.home_id=h.id
 WHERE b.status='pending' AND b.arrival>=date('now','+8 hours');
INSERT INTO member_inbox(account_id,booking,kind,destination,summary,due_at)
 SELECT a.id,b.id,'home_upcoming','homes#mine',json_extract(b.details,'$.title')||' · '||b.arrival||' '||b.slot,
   max(b.updated,unixepoch(b.arrival,'-1 day','-8 hours'))
 FROM home_bookings b JOIN homes h ON b.home_id=h.id JOIN accounts a ON a.id IN (h.host,b.guest)
 WHERE b.status='confirmed' AND b.arrival>=date('now','+8 hours');

CREATE TRIGGER inbox_new_booking AFTER INSERT ON home_bookings BEGIN
 INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
 SELECT host,NEW.id,'reservation','homes#mine',json_extract(NEW.details,'$.title')||' · '||NEW.arrival FROM homes WHERE id=NEW.home_id;
END;
CREATE TRIGGER inbox_booking_update AFTER UPDATE OF status ON home_bookings WHEN NEW.status<>OLD.status BEGIN
 DELETE FROM member_inbox WHERE booking=NEW.id AND kind IN ('reservation','home_upcoming');
 INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
 SELECT id,NEW.id,'booking_'||NEW.status,'homes#mine',json_extract(NEW.details,'$.title')||' · '||NEW.arrival
 FROM accounts WHERE id IN (NEW.guest,(SELECT host FROM homes WHERE id=NEW.home_id));
 INSERT INTO member_inbox(account_id,booking,kind,destination,summary,due_at)
 SELECT id,NEW.id,'home_upcoming','homes#mine',json_extract(NEW.details,'$.title')||' · '||NEW.arrival||' '||NEW.slot,
   max(unixepoch(),unixepoch(NEW.arrival,'-1 day','-8 hours'))
 FROM accounts WHERE NEW.status='confirmed' AND id IN (NEW.guest,(SELECT host FROM homes WHERE id=NEW.home_id));
END;
CREATE TRIGGER inbox_home_chat AFTER INSERT ON home_messages BEGIN
 DELETE FROM member_inbox WHERE booking=NEW.booking_id AND kind='home_message' AND account_id<>NEW.author;
 INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
 SELECT CASE WHEN NEW.author=b.guest THEN h.host ELSE b.guest END,b.id,'home_message','homes#chat/'||b.id,
   json_extract(b.details,'$.title')||' · '||b.arrival FROM home_bookings b JOIN homes h ON h.id=b.home_id WHERE b.id=NEW.booking_id;
END;
-- Carry existing conversations into the inbox without inventing historical unread counts.
INSERT INTO member_inbox(account_id,booking,kind,destination,summary,due_at,read_at)
 SELECT CASE WHEN m.author=b.guest THEN h.host ELSE b.guest END,b.id,'home_message','homes#chat/'||b.id,
   json_extract(b.details,'$.title')||' · '||b.arrival,max(m.created),unixepoch()
 FROM home_messages m JOIN home_bookings b ON b.id=m.booking_id JOIN homes h ON h.id=b.home_id GROUP BY b.id,m.author;
CREATE TRIGGER inbox_home_rating AFTER UPDATE OF rating ON home_bookings WHEN NEW.rating IS NOT NULL BEGIN
 INSERT INTO member_inbox(account_id,booking,kind,destination,summary)
 SELECT host,NEW.id,'home_rating','homes#mine',json_extract(NEW.details,'$.title') FROM homes WHERE id=NEW.home_id;
END;
CREATE TRIGGER inbox_home_review AFTER UPDATE OF status ON homes
 WHEN NEW.status IN ('approved','rejected') AND OLD.status<>'paused' BEGIN
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 VALUES(NEW.host,'home_review','homes#mine',json_extract(NEW.details,'$.title')||CASE NEW.status WHEN 'approved' THEN ' · 已通过' ELSE ' · 未通过或已下架' END);
END;
CREATE TRIGGER inbox_identity AFTER UPDATE OF status,instructions ON identity_checks WHEN NEW.status<>'withdrawn' BEGIN
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 VALUES(NEW.member,'identity','homes#safety',CASE NEW.status WHEN 'approved' THEN '已通过面核' WHEN 'pending' THEN '请查看面核安排' ELSE '请查看处理结果' END);
END;
CREATE TRIGGER inbox_incident AFTER UPDATE OF status,feedback ON safety_incidents BEGIN
 INSERT INTO member_inbox(account_id,kind,destination,summary) VALUES(NEW.reporter,'incident','homes#safety',NEW.category);
END;
CREATE TRIGGER inbox_sitter AFTER UPDATE OF status ON sitter_applications
 WHEN NEW.status IN ('approved','rejected') AND NEW.reviewed_by IS NOT NULL BEGIN
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 VALUES(NEW.account_id,'sitter_review','#sitter',CASE NEW.status WHEN 'approved' THEN '已通过' ELSE '请查看审核意见' END);
END;
CREATE TRIGGER inbox_reports AFTER UPDATE OF status ON care_reports BEGIN
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 VALUES(NEW.reporter_id,'report','#order/'||NEW.request_id,CASE NEW.status WHEN 'resolved' THEN '已处理' ELSE '未通过' END);
END;
-- The original cancellation trigger assumes a cancellation was initiated by the buyer.
CREATE TRIGGER inbox_sitter_exit AFTER INSERT ON care_order_events
 WHEN NEW.kind='cancelled' AND NEW.actor_id<>(SELECT owner_id FROM care_requests WHERE id=NEW.request_id) BEGIN
 DELETE FROM care_notifications WHERE request_id=NEW.request_id AND kind='cancelled' AND account_id=NEW.actor_id;
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 SELECT owner_id,'sitter_exit','#order/'||id,json_extract(details,'$.petName')||' · '||json_extract(details,'$.date')
 FROM care_requests WHERE id=NEW.request_id;
END;
CREATE TRIGGER inbox_schedule AFTER INSERT ON care_order_events WHEN NEW.kind LIKE 'reschedule_%' OR NEW.kind='no_show' BEGIN
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 SELECT CASE WHEN NEW.actor_id=r.owner_id THEN o.sitter_id ELSE r.owner_id END,NEW.kind,'#order/'||r.id,
   json_extract(r.details,'$.petName')||' · '||json_extract(r.details,'$.date')
 FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted' WHERE r.id=NEW.request_id;
END;
CREATE TRIGGER inbox_share AFTER UPDATE OF status ON review_shares WHEN NEW.status IN ('approved','rejected') BEGIN
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 SELECT reviewer_id,'share_review','#order/'||request_id,CASE NEW.status WHEN 'approved' THEN '已匿名公开' ELSE '已停止公开或未通过审核' END
   FROM care_reviews WHERE id=NEW.care_id;
 INSERT INTO member_inbox(account_id,kind,destination,summary)
 SELECT guest,'share_review','homes#mine',CASE NEW.status WHEN 'approved' THEN '已匿名公开' ELSE '已停止公开或未通过审核' END
   FROM home_bookings WHERE id=NEW.booking_id;
END;
