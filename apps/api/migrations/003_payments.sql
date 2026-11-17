-- Payments through a pluggable gateway (PayPal first; Alipay can be added later).
--  * Designers: recurring subscription to access the brief board.
--  * Retailers: one-off payment of an accepted proposal's quote, minus platform commission.

ALTER TYPE subscription_status ADD VALUE IF NOT EXISTS 'pending';  -- created, waiting for payer approval

ALTER TABLE designer_subscriptions
  ADD COLUMN provider                  text NOT NULL DEFAULT 'paypal',
  ADD COLUMN provider_subscription_id  text UNIQUE,
  ADD COLUMN updated_at                timestamptz NOT NULL DEFAULT now();

CREATE TABLE payments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind               text NOT NULL DEFAULT 'design_fee',
  payer_id           uuid NOT NULL REFERENCES users(id),
  proposal_id        uuid NOT NULL REFERENCES proposals(id),
  designer_id        uuid NOT NULL REFERENCES users(id),
  provider           text NOT NULL,
  provider_order_id  text UNIQUE,
  capture_id         text,
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  currency           char(3) NOT NULL,
  platform_fee       numeric(12,2) NOT NULL,
  designer_amount    numeric(12,2) NOT NULL,   -- owed to the designer (payout is manual for now)
  status             text NOT NULL DEFAULT 'created',  -- created | captured | failed | refunded
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON payments (payer_id, created_at DESC);
-- A proposal can only be paid once.
CREATE UNIQUE INDEX payments_one_capture_per_proposal ON payments (proposal_id) WHERE status = 'captured';

-- Every webhook received, deduplicated by the gateway's event id.
CREATE TABLE payment_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider      text NOT NULL,
  event_id      text NOT NULL,
  event_type    text NOT NULL,
  payload       jsonb NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);
