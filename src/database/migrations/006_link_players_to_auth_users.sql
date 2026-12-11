ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS players_auth_user_id_idx
  ON public.players (auth_user_id);
