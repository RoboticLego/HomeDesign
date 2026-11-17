-- ShopDesign platform — initial schema
-- A shop design = physical layout + product/merchandising plan + device/AI plan.

CREATE TYPE user_role AS ENUM ('retailer', 'designer', 'admin');
CREATE TYPE brief_status AS ENUM ('draft', 'open', 'in_progress', 'closed');
CREATE TYPE proposal_status AS ENUM ('submitted', 'accepted', 'rejected', 'withdrawn');
CREATE TYPE subscription_status AS ENUM ('trialing', 'active', 'past_due', 'canceled');
CREATE TYPE device_status AS ENUM ('planned', 'provisioned', 'online', 'offline', 'retired');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  display_name  text NOT NULL,
  role          user_role NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Designers pay to access the brief board and submit proposals.
CREATE TABLE designer_subscriptions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  designer_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan                    text NOT NULL,
  status                  subscription_status NOT NULL DEFAULT 'trialing',
  current_period_end      timestamptz,
  stripe_customer_id      text,
  stripe_subscription_id  text UNIQUE,
  created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON designer_subscriptions (designer_id);

CREATE TABLE shops (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              text NOT NULL,
  shop_type         text NOT NULL,
  address           text,
  area_sqm          numeric(8,2),
  ceiling_height_m  numeric(4,2),
  layout_type       text,
  floorplan_key     text,            -- object key in MinIO/S3
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON shops (owner_id);

-- What the retailer sells drives merchandising and device choices
-- (e.g. chilled goods -> fridge telemetry, high-value items -> shelf sensors).
CREATE TABLE products (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id         uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  sku             text,
  name            text NOT NULL,
  category        text NOT NULL,
  unit_price_usd  numeric(10,2),
  monthly_units   integer,
  fixture_need    text,              -- shelf, chiller, display table, hanging rail...
  is_best_seller  boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON products (shop_id);

CREATE TABLE briefs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id       uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  title         text NOT NULL,
  goals         text,                -- free-text demand & intent
  budget_usd    numeric(12,2),
  status        brief_status NOT NULL DEFAULT 'draft',
  space_config  jsonb NOT NULL,      -- @shopdesign/engine SpaceConfigInput
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON briefs (status, created_at DESC);

CREATE TABLE proposals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_id       uuid NOT NULL REFERENCES briefs(id) ON DELETE CASCADE,
  designer_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status         proposal_status NOT NULL DEFAULT 'submitted',
  summary        text NOT NULL,
  layout         jsonb NOT NULL DEFAULT '{}',   -- zones, fixtures, circulation
  merchandising  jsonb NOT NULL DEFAULT '{}',   -- product category -> zone/fixture
  device_plan    jsonb NOT NULL DEFAULT '{}',   -- engine nodes/BOM/hub spec
  quote_usd      numeric(12,2),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brief_id, designer_id)
);

-- On-site AI computer (e.g. Mac mini) running the edge stack.
CREATE TABLE edge_hubs (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name                   text NOT NULL,
  hardware_model         text,
  enrollment_token_hash  text,
  last_seen_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now()
);

-- Individual XIAO ESP32C6 nodes and other smart devices.
CREATE TABLE devices (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id           uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  hub_id            uuid REFERENCES edge_hubs(id) ON DELETE SET NULL,
  proposal_id       uuid REFERENCES proposals(id) ON DELETE SET NULL,
  node_id           text NOT NULL,     -- engine SensorNode.id, e.g. xiao-zone-1
  role              text NOT NULL,
  label             text NOT NULL,
  hardware_stack    text NOT NULL,
  protocol          text NOT NULL,
  x_percent         numeric(5,2),
  y_percent         numeric(5,2),
  status            device_status NOT NULL DEFAULT 'planned',
  firmware_version  text,
  last_seen_at      timestamptz,
  UNIQUE (shop_id, node_id)
);
