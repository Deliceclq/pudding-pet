-- Coupon claims and redemption records. Values are stored in fen, except percent discounts.
CREATE TABLE coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 60),
  kind TEXT NOT NULL CHECK(kind IN ('fixed','percent')),
  value INTEGER NOT NULL CHECK(value>0),
  min_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK(min_amount_cents>=0),
  max_discount_cents INTEGER,
  total_limit INTEGER,
  per_user_limit INTEGER NOT NULL DEFAULT 1 CHECK(per_user_limit>0),
  starts_at INTEGER NOT NULL DEFAULT (unixepoch()),
  ends_at INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','ended')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK((kind='fixed' AND value>0) OR (kind='percent' AND value BETWEEN 1 AND 90)),
  CHECK(max_discount_cents IS NULL OR max_discount_cents>0),
  CHECK(total_limit IS NULL OR total_limit>0),
  CHECK(ends_at IS NULL OR ends_at>starts_at)
);
CREATE INDEX coupons_active ON coupons(status,starts_at,ends_at);

CREATE TABLE coupon_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_id INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  claimed_at INTEGER NOT NULL DEFAULT (unixepoch()),
  redeemed_payment_id INTEGER REFERENCES payment_orders(id) ON DELETE SET NULL,
  UNIQUE(coupon_id,account_id)
);
CREATE INDEX coupon_claims_account ON coupon_claims(account_id,claimed_at DESC);

CREATE TABLE coupon_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_id INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  payment_id INTEGER NOT NULL UNIQUE REFERENCES payment_orders(id) ON DELETE CASCADE,
  discount_cents INTEGER NOT NULL CHECK(discount_cents>0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX coupon_redemptions_coupon ON coupon_redemptions(coupon_id,created_at DESC);

ALTER TABLE payment_orders ADD COLUMN coupon_id INTEGER REFERENCES coupons(id);
ALTER TABLE payment_orders ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0 CHECK(discount_cents>=0 AND discount_cents<=amount_cents);
