-- Designer payouts: the platform collects the design fee, keeps its commission,
-- and pays the designer's share out (manually for now, e.g. a PayPal transfer).

ALTER TABLE designer_profiles ADD COLUMN payout_email text;  -- where the designer wants to be paid (PayPal)

ALTER TABLE payments
  ADD COLUMN payout_status     text NOT NULL DEFAULT 'not_due' CHECK (payout_status IN ('due', 'paid', 'not_due')),
  ADD COLUMN payout_reference  text,
  ADD COLUMN paid_out_at       timestamptz,
  ADD COLUMN paid_out_by       uuid REFERENCES users(id);

-- Only captured payments owe the designer anything.
UPDATE payments SET payout_status = 'due' WHERE status = 'captured';
CREATE INDEX ON payments (designer_id, payout_status);

-- Admins can suspend an account: it is signed out and cannot log in.
ALTER TABLE users
  ADD COLUMN suspended_at      timestamptz,
  ADD COLUMN suspended_reason  text;
