CREATE TABLE IF NOT EXISTS public.player_world_presence (
  player_id UUID PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS player_world_presence_recorded_at_idx
  ON public.player_world_presence (recorded_at);

CREATE TABLE IF NOT EXISTS public.player_spawn_sightings (
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  spawn_id TEXT NOT NULL REFERENCES public.spawn_instances(id) ON DELETE CASCADE,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, spawn_id)
);

CREATE INDEX IF NOT EXISTS player_spawn_sightings_seen_at_idx
  ON public.player_spawn_sightings (player_id, seen_at DESC);

ALTER TABLE public.player_world_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_spawn_sightings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.player_world_presence FROM anon, authenticated;
REVOKE ALL ON TABLE public.player_spawn_sightings FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.player_world_presence TO digimongo_access_points;
GRANT SELECT, INSERT, UPDATE ON TABLE public.player_spawn_sightings TO digimongo_access_points;

CREATE POLICY player_world_presence_api_access
  ON public.player_world_presence
  FOR ALL TO digimongo_access_points
  USING (true) WITH CHECK (true);

CREATE POLICY player_spawn_sightings_api_access
  ON public.player_spawn_sightings
  FOR ALL TO digimongo_access_points
  USING (true) WITH CHECK (true);
