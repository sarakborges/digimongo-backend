CREATE TABLE IF NOT EXISTS public.player_gameplay_action_receipts (
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  target_id TEXT NOT NULL,
  result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, action_type, idempotency_key)
);

CREATE INDEX IF NOT EXISTS player_gameplay_action_receipts_created_at_idx
  ON public.player_gameplay_action_receipts (player_id, created_at DESC);

ALTER TABLE public.player_gameplay_action_receipts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.player_gameplay_action_receipts FROM anon, authenticated;

GRANT SELECT, INSERT ON TABLE public.player_gameplay_action_receipts TO digimongo_access_points;

CREATE POLICY player_gameplay_action_receipts_api_access
  ON public.player_gameplay_action_receipts
  FOR ALL TO digimongo_access_points
  USING (true) WITH CHECK (true);
