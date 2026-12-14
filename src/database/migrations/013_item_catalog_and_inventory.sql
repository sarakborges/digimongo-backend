CREATE TABLE IF NOT EXISTS public.item_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.items (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES public.item_categories(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  action_key TEXT,
  action_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  max_quantity INTEGER CHECK (max_quantity IS NULL OR max_quantity > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT action_enabled OR action_key IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.player_inventory (
  player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, item_id)
);

CREATE INDEX IF NOT EXISTS items_category_sort_idx
  ON public.items (category_id, sort_order)
  WHERE enabled = TRUE;

CREATE INDEX IF NOT EXISTS player_inventory_item_idx
  ON public.player_inventory (item_id, player_id);

CREATE OR REPLACE FUNCTION public.enforce_player_inventory_item_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  item_limit INTEGER;
BEGIN
  SELECT max_quantity
    INTO item_limit
    FROM public.items
   WHERE id = NEW.item_id
     AND enabled = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Item % is not available in the catalog.', NEW.item_id;
  END IF;

  IF item_limit IS NOT NULL AND NEW.quantity > item_limit THEN
    RAISE EXCEPTION 'Inventory limit exceeded for item % (maximum %).',
      NEW.item_id, item_limit;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS player_inventory_item_limit_trigger
  ON public.player_inventory;

CREATE TRIGGER player_inventory_item_limit_trigger
  BEFORE INSERT OR UPDATE OF item_id, quantity
  ON public.player_inventory
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_player_inventory_item_limit();

INSERT INTO public.item_categories (id, name, sort_order, enabled)
VALUES ('gifts', 'Gifts', 1, TRUE)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    sort_order = EXCLUDED.sort_order,
    enabled = EXCLUDED.enabled;

INSERT INTO public.items (
  id, category_id, name, action_key, action_enabled, max_quantity, sort_order, enabled
)
VALUES (
  'gift', 'gifts', 'Gift', 'send_gift', FALSE, 20, 1, TRUE
)
ON CONFLICT (id) DO UPDATE
SET category_id = EXCLUDED.category_id,
    name = EXCLUDED.name,
    action_key = EXCLUDED.action_key,
    action_enabled = EXCLUDED.action_enabled,
    max_quantity = EXCLUDED.max_quantity,
    sort_order = EXCLUDED.sort_order,
    enabled = EXCLUDED.enabled;

ALTER TABLE public.item_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_inventory ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.item_categories FROM anon, authenticated;
REVOKE ALL ON TABLE public.items FROM anon, authenticated;
REVOKE ALL ON TABLE public.player_inventory FROM anon, authenticated;

GRANT SELECT ON TABLE public.item_categories, public.items
  TO digimongo_access_points;
GRANT SELECT, INSERT, UPDATE ON TABLE public.player_inventory
  TO digimongo_access_points;

CREATE POLICY item_categories_backend_read
  ON public.item_categories
  FOR SELECT TO digimongo_access_points
  USING (TRUE);
CREATE POLICY item_categories_deny_public_access
  ON public.item_categories
  FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

CREATE POLICY items_backend_read
  ON public.items
  FOR SELECT TO digimongo_access_points
  USING (TRUE);
CREATE POLICY items_deny_public_access
  ON public.items
  FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);

CREATE POLICY player_inventory_backend_access
  ON public.player_inventory
  FOR ALL TO digimongo_access_points
  USING (TRUE) WITH CHECK (TRUE);
CREATE POLICY player_inventory_deny_public_access
  ON public.player_inventory
  FOR ALL TO anon, authenticated
  USING (FALSE) WITH CHECK (FALSE);
