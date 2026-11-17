-- Phase 4: security.
--
-- Hub credentials rotate (the agent asks every 30 days). The previous
-- credential keeps working until the hub first uses the new one, so a hub
-- that loses the reply mid-rotation isn't locked out.
--
-- config_drift: managed files the hub reports as edited or missing locally
-- (paths only), e.g. after changes in ESPHome Device Builder.

ALTER TABLE edge_hubs
  ADD COLUMN previous_credential_hash  text,
  ADD COLUMN credential_rotated_at     timestamptz,
  ADD COLUMN config_drift              jsonb;

CREATE UNIQUE INDEX edge_hubs_previous_credential_hash_key ON edge_hubs (previous_credential_hash) WHERE previous_credential_hash IS NOT NULL;
