-- 服务过程中的照护记录，以及订单完成后的双方评价。
CREATE TABLE care_service_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '' CHECK(length(body)<=500),
  photo TEXT NOT NULL DEFAULT '' CHECK(length(photo)<=54000),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK(length(body)>0 OR length(photo)>0)
);
CREATE INDEX care_records_request ON care_service_records(request_id,id);

CREATE TABLE care_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reviewee_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  tags TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(tags)),
  body TEXT NOT NULL DEFAULT '' CHECK(length(body)<=500),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(request_id,reviewer_id),
  CHECK(reviewer_id<>reviewee_id)
);
CREATE INDEX care_reviews_reviewee ON care_reviews(reviewee_id,created_at DESC);
CREATE INDEX care_reviews_request ON care_reviews(request_id,created_at);

-- 记录和评价都只向订单另一方显示提醒。更新评价时先清理旧提醒，避免重复堆积。
CREATE TRIGGER care_record_alert AFTER INSERT ON care_service_records
BEGIN
  DELETE FROM care_notifications WHERE request_id=NEW.request_id AND kind='record'
    AND account_id<>NEW.author_id;
  INSERT INTO care_notifications(account_id,request_id,kind)
    SELECT CASE WHEN NEW.author_id=r.owner_id THEN o.sitter_id ELSE r.owner_id END,r.id,'record'
    FROM care_requests r JOIN care_offers o ON o.request_id=r.id AND o.status='accepted'
    WHERE r.id=NEW.request_id;
END;

CREATE TRIGGER care_review_alert AFTER INSERT ON care_reviews
BEGIN
  DELETE FROM care_notifications WHERE request_id=NEW.request_id AND kind='review'
    AND account_id=NEW.reviewee_id;
  INSERT INTO care_notifications(account_id,request_id,kind)
    VALUES(NEW.reviewee_id,NEW.request_id,'review');
END;
