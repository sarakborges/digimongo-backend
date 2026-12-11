CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  access_token_hash CHAR(64) NOT NULL UNIQUE,
  state JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(state) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spawn_dataset_metadata (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
  dataset_version INTEGER NOT NULL CHECK (dataset_version >= 1),
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spawn_points (
  id TEXT PRIMARY KEY,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  habitat_id TEXT,
  profile_id TEXT NOT NULL,
  schedule_offset_seconds INTEGER NOT NULL CHECK (schedule_offset_seconds >= 0),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  source_properties JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS spawn_points_coordinates_idx
  ON spawn_points (latitude, longitude)
  WHERE enabled = TRUE;

CREATE TABLE IF NOT EXISTS spawn_areas (
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('habitat', 'nest')),
  geometry JSONB NOT NULL,
  properties JSONB NOT NULL DEFAULT '{}'::jsonb,
  min_latitude DOUBLE PRECISION NOT NULL,
  max_latitude DOUBLE PRECISION NOT NULL,
  min_longitude DOUBLE PRECISION NOT NULL,
  max_longitude DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (kind, id),
  CHECK (min_latitude <= max_latitude),
  CHECK (min_longitude <= max_longitude)
);

CREATE INDEX IF NOT EXISTS spawn_areas_bounds_idx
  ON spawn_areas (kind, min_latitude, max_latitude, min_longitude, max_longitude);

CREATE TABLE IF NOT EXISTS spawn_profiles (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL CHECK (version >= 1),
  pool_id TEXT NOT NULL,
  spawn_interval_seconds INTEGER NOT NULL CHECK (spawn_interval_seconds > 0),
  encounter_duration_seconds INTEGER NOT NULL CHECK (
    encounter_duration_seconds > 0
    AND encounter_duration_seconds <= spawn_interval_seconds
  )
);

CREATE TABLE IF NOT EXISTS spawn_pools (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('wild', 'nest')),
  version INTEGER NOT NULL CHECK (version >= 1),
  entries JSONB NOT NULL CHECK (jsonb_typeof(entries) = 'array')
);

CREATE TABLE IF NOT EXISTS spawn_modifiers (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL CHECK (version >= 1),
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  species_weight_multipliers JSONB NOT NULL DEFAULT '{}'::jsonb,
  excluded_species_ids JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS spawn_instances (
  id TEXT PRIMARY KEY,
  spawn_point_id TEXT NOT NULL REFERENCES spawn_points(id) ON DELETE CASCADE,
  species_id TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  spawned_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL DEFAULT 'natural' CHECK (source = 'natural'),
  profile_version INTEGER NOT NULL CHECK (profile_version >= 1),
  pool_version INTEGER NOT NULL CHECK (pool_version >= 1),
  modifier_versions JSONB NOT NULL DEFAULT '{}'::jsonb,
  context JSONB NOT NULL DEFAULT '{}'::jsonb,
  CHECK (expires_at > spawned_at)
);

CREATE INDEX IF NOT EXISTS spawn_instances_expiration_idx
  ON spawn_instances (expires_at);

CREATE INDEX IF NOT EXISTS spawn_instances_point_idx
  ON spawn_instances (spawn_point_id, spawned_at);

ALTER TABLE players ENABLE ROW LEVEL SECURITY;
ALTER TABLE spawn_dataset_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE spawn_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE spawn_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE spawn_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE spawn_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE spawn_modifiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE spawn_instances ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE players FROM anon, authenticated;
REVOKE ALL ON TABLE spawn_dataset_metadata FROM anon, authenticated;
REVOKE ALL ON TABLE spawn_points FROM anon, authenticated;
REVOKE ALL ON TABLE spawn_areas FROM anon, authenticated;
REVOKE ALL ON TABLE spawn_profiles FROM anon, authenticated;
REVOKE ALL ON TABLE spawn_pools FROM anon, authenticated;
REVOKE ALL ON TABLE spawn_modifiers FROM anon, authenticated;
REVOKE ALL ON TABLE spawn_instances FROM anon, authenticated;
