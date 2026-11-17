-- Phase 4: installation checklist and health reporting.
--
-- Each XIAO node moves planned -> provisioned (flashed: ticked by the
-- installer, or first heard from by the hub) -> online / offline (reported by
-- the hub). The hub also sends a few counts about itself; never sensor data.

ALTER TABLE devices
  ADD COLUMN provisioned_at     timestamptz,
  ADD COLUMN provisioned_by     uuid REFERENCES users(id) ON DELETE SET NULL,  -- null: detected by the hub
  ADD COLUMN status_changed_at  timestamptz;

ALTER TABLE edge_hubs
  ADD COLUMN health              jsonb,        -- counts only: nodes expected/seen/online, uptime, broker
  ADD COLUMN health_reported_at  timestamptz;
