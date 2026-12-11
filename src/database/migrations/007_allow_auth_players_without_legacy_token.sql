-- Authenticated players no longer use the legacy player access token.
-- Their identity is linked through auth_user_id instead.
ALTER TABLE public.players
  ALTER COLUMN access_token_hash DROP NOT NULL;
