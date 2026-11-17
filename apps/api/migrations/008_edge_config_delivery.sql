-- Phase 4: after a design is accepted, the shop's hub downloads its generated
-- Docker stack and ESPHome node configs.

-- Which accepted design is current for a shop (the most recently accepted).
ALTER TABLE proposals ADD COLUMN accepted_at timestamptz;
UPDATE proposals SET accepted_at = created_at WHERE status = 'accepted';

-- What the hub last downloaded (a content hash of the bundle).
ALTER TABLE edge_hubs
  ADD COLUMN config_version        text,
  ADD COLUMN config_downloaded_at  timestamptz;
