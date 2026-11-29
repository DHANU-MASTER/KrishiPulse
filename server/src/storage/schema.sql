-- KrishiPulse PostgreSQL Schema (Relational + JSONB)

CREATE TABLE IF NOT EXISTS farmers (
  phone VARCHAR(20) PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  village TEXT NOT NULL DEFAULT '',
  taluk TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  land_size NUMERIC(12, 4),
  land_unit VARCHAR(16),
  acres NUMERIC(12, 4),
  budget NUMERIC(14, 2),
  lat DOUBLE PRECISION,
  lon DOUBLE PRECISION,
  language VARCHAR(16) NOT NULL DEFAULT 'en',
  soil_type TEXT NOT NULL DEFAULT '',
  irrigation_type TEXT NOT NULL DEFAULT '',
  primary_crops JSONB NOT NULL DEFAULT '[]'::jsonb,
  profile_complete BOOLEAN NOT NULL DEFAULT FALSE,
  soil_scans JSONB NOT NULL DEFAULT '[]'::jsonb,
  leaf_scans JSONB NOT NULL DEFAULT '[]'::jsonb,
  multi_crop_plans JSONB NOT NULL DEFAULT '[]'::jsonb,
  selected_crop_plan JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE farmers ADD COLUMN IF NOT EXISTS soil_type TEXT NOT NULL DEFAULT '';
ALTER TABLE farmers ADD COLUMN IF NOT EXISTS irrigation_type TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_farmers_district_lower
  ON farmers (LOWER(district));

CREATE TABLE IF NOT EXISTS farmer_expenses (
  id UUID PRIMARY KEY,
  farmer_phone VARCHAR(20) NOT NULL REFERENCES farmers(phone) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category VARCHAR(32) NOT NULL DEFAULT 'Other',
  amount_inr NUMERIC(14, 2) NOT NULL,
  expense_date VARCHAR(30) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farmer_expenses_phone_created
  ON farmer_expenses (farmer_phone, created_at DESC);

CREATE TABLE IF NOT EXISTS harvest_pools (
  id UUID PRIMARY KEY,
  district TEXT NOT NULL,
  crop_name TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'open',
  last_quote JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_harvest_pools_open_district_crop
  ON harvest_pools (LOWER(district), LOWER(crop_name))
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS idx_harvest_pools_district_lower
  ON harvest_pools (LOWER(district), status);

CREATE TABLE IF NOT EXISTS pool_members (
  pool_id UUID NOT NULL REFERENCES harvest_pools(id) ON DELETE CASCADE,
  phone VARCHAR(20) NOT NULL,
  first_name TEXT NOT NULL,
  village TEXT NOT NULL DEFAULT '',
  quantity_quintals NUMERIC(12, 2) NOT NULL,
  harvest_date VARCHAR(40) NOT NULL,
  photo_url TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (pool_id, phone)
);

CREATE INDEX IF NOT EXISTS idx_pool_members_pool_joined
  ON pool_members (pool_id, joined_at ASC);
