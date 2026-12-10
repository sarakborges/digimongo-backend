CREATE TABLE IF NOT EXISTS database_metadata (
  key TEXT PRIMARY KEY,
  version BIGINT NOT NULL CHECK (version >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO database_metadata (key, version)
VALUES ('access_points', 1)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS access_points (
  id TEXT PRIMARY KEY,
  osm_id BIGINT,
  osm_type TEXT CHECK (osm_type IS NULL OR osm_type IN ('node', 'way', 'relation')),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  category_value TEXT NOT NULL,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  available BOOLEAN NOT NULL DEFAULT TRUE,
  osm_url TEXT,
  image_url TEXT,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  original_latitude DOUBLE PRECISION NOT NULL CHECK (original_latitude BETWEEN -90 AND 90),
  original_longitude DOUBLE PRECISION NOT NULL CHECK (original_longitude BETWEEN -180 AND 180),
  poi_cell_id TEXT NOT NULL,
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS access_points_cell_id_idx
  ON access_points (poi_cell_id);

CREATE INDEX IF NOT EXISTS access_points_name_idx
  ON access_points (name);

ALTER TABLE database_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_points ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE database_metadata FROM anon, authenticated;
REVOKE ALL ON TABLE access_points FROM anon, authenticated;
