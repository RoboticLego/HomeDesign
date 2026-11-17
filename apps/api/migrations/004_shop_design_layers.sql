-- Phase 2: product temperature drives cold-chain fixtures and devices, and
-- proposals carry the full three-layer design with its costs.

ALTER TABLE products
  ADD COLUMN temperature text NOT NULL DEFAULT 'ambient'
    CHECK (temperature IN ('ambient', 'chilled', 'frozen'));

ALTER TABLE proposals
  ADD COLUMN retail_options  jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN costs           jsonb NOT NULL DEFAULT '{}',   -- fixtures / devices / install / total
  ADD COLUMN fixture_bom     jsonb NOT NULL DEFAULT '[]';
