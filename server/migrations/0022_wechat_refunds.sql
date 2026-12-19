ALTER TABLE payment_refunds ADD COLUMN provider_refund_no TEXT NOT NULL DEFAULT '';
ALTER TABLE payment_refunds ADD COLUMN provider_refund_status TEXT NOT NULL DEFAULT '';
