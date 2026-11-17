-- Phase 4: the shop's AI hub signs up to the platform with a one-time token.
--
-- The retailer adds a hub on their shop page and gets an enrollment token
-- (shown once, expires after 24 hours). The edge-agent container trades it for
-- a long-lived hub credential. Only SHA-256 hashes of either secret are stored.

ALTER TABLE edge_hubs
  ADD COLUMN enrollment_expires_at  timestamptz,
  ADD COLUMN credential_hash        text,
  ADD COLUMN enrolled_at            timestamptz,
  ADD COLUMN agent_version          text,
  ADD COLUMN hostname               text,
  ADD COLUMN revoked_at             timestamptz,
  ADD COLUMN created_by             uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX edge_hubs_enrollment_token_hash_key ON edge_hubs (enrollment_token_hash) WHERE enrollment_token_hash IS NOT NULL;
CREATE UNIQUE INDEX edge_hubs_credential_hash_key ON edge_hubs (credential_hash) WHERE credential_hash IS NOT NULL;
CREATE INDEX edge_hubs_shop_id_idx ON edge_hubs (shop_id);
