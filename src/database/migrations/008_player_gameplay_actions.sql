CREATE TABLE IF NOT EXISTS public.player_captures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  spawn_id TEXT NOT NULL,
  result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (player_id, spawn_id)
);

CREATE INDEX IF NOT EXISTS player_captures_player_captured_at_idx
  ON public.player_captures (player_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS public.player_access_point_interactions (
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  access_point_id TEXT NOT NULL REFERENCES public.access_points(id) ON DELETE CASCADE,
  collected_at TIMESTAMPTZ NOT NULL,
  result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  PRIMARY KEY (player_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS player_access_point_interactions_latest_idx
  ON public.player_access_point_interactions (player_id, access_point_id, collected_at DESC);

ALTER TABLE public.player_captures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_access_point_interactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.player_captures FROM anon, authenticated;
REVOKE ALL ON TABLE public.player_access_point_interactions FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE public.player_captures TO digimongo_access_points;
GRANT SELECT, INSERT, UPDATE ON TABLE public.player_access_point_interactions TO digimongo_access_points;

CREATE POLICY player_captures_api_access
  ON public.player_captures
  FOR ALL TO digimongo_access_points
  USING (true) WITH CHECK (true);

CREATE POLICY player_access_point_interactions_api_access
  ON public.player_access_point_interactions
  FOR ALL TO digimongo_access_points
  USING (true) WITH CHECK (true);
