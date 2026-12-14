DROP TABLE IF EXISTS public.spawn_modifiers;
DROP TABLE IF EXISTS public.spawn_pools;
DROP TABLE IF EXISTS public.spawn_profiles;

CREATE TABLE IF NOT EXISTS public.player_inventory (
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, item_id)
);

CREATE INDEX IF NOT EXISTS player_inventory_item_idx
  ON public.player_inventory (item_id, player_id);

ALTER TABLE public.player_inventory ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.player_inventory FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.player_inventory
  TO digimongo_access_points;

CREATE POLICY player_inventory_backend_access
  ON public.player_inventory
  FOR ALL TO digimongo_access_points
  USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY player_inventory_deny_public_access
  ON public.player_inventory
  FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);
