-- 记录取消、改期和爽约，保留订单状态变化的审计轨迹。
CREATE TABLE care_order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('cancelled','reschedule_requested','reschedule_accepted','reschedule_rejected','no_show')),
  body TEXT NOT NULL DEFAULT '' CHECK(length(body)<=500),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX care_order_events_request ON care_order_events(request_id,id);
CREATE INDEX care_order_events_kind ON care_order_events(kind,created_at DESC);

CREATE TABLE care_reschedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  proposer_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  old_date TEXT NOT NULL,
  old_slot TEXT NOT NULL,
  new_date TEXT NOT NULL,
  new_slot TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=300),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','cancelled')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  responded_at INTEGER,
  responder_id TEXT REFERENCES accounts(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX care_one_pending_reschedule ON care_reschedules(request_id) WHERE status='pending';
CREATE INDEX care_reschedules_request ON care_reschedules(request_id,created_at DESC);
