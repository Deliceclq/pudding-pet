-- Payment orders and escrow ledger. Amounts are fen. This table is not a payment gateway record.
CREATE TABLE payment_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_type TEXT NOT NULL CHECK(order_type IN ('care','home')),
  order_id TEXT NOT NULL,
  payer_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  payee_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
  platform_fee_cents INTEGER NOT NULL CHECK(platform_fee_cents>=0 AND platform_fee_cents<=amount_cents),
  payee_cents INTEGER NOT NULL CHECK(payee_cents=amount_cents-platform_fee_cents),
  provider TEXT NOT NULL DEFAULT 'unconfigured',
  provider_trade_no TEXT NOT NULL DEFAULT '',
  provider_transaction_no TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','held','released','refund_pending','partially_refunded','refunded','failed','cancelled')),
  status_before_refund TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  paid_at INTEGER,
  held_at INTEGER,
  released_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=300),
  UNIQUE(order_type,order_id)
);
CREATE INDEX payment_orders_payer ON payment_orders(payer_id,created_at DESC);
CREATE INDEX payment_orders_status ON payment_orders(status,created_at DESC);

CREATE TABLE payment_refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payment_orders(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 2 AND 300),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','processed','cancelled')),
  reviewer_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  review_note TEXT NOT NULL DEFAULT '' CHECK(length(review_note)<=300),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  reviewed_at INTEGER,
  processed_at INTEGER
);
CREATE INDEX payment_refunds_payment ON payment_refunds(payment_id,created_at DESC);
CREATE INDEX payment_refunds_status ON payment_refunds(status,created_at DESC);

CREATE TABLE payment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payment_orders(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '' CHECK(length(body)<=500),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX payment_events_payment ON payment_events(payment_id,id);

-- Completion releases a paid/held escrow entry in the internal ledger. It does not transfer money.
CREATE TRIGGER payment_release_care AFTER UPDATE OF status ON care_requests
WHEN NEW.status='completed' AND OLD.status<>'completed'
BEGIN
  UPDATE payment_orders SET status='released',released_at=unixepoch(),updated_at=unixepoch()
    WHERE order_type='care' AND order_id=NEW.id AND status IN ('paid','held');
END;
CREATE TRIGGER payment_release_home AFTER UPDATE OF status ON home_bookings
WHEN NEW.status='completed' AND OLD.status<>'completed'
BEGIN
  UPDATE payment_orders SET status='released',released_at=unixepoch(),updated_at=unixepoch()
    WHERE order_type='home' AND order_id=NEW.id AND status IN ('paid','held');
END;
