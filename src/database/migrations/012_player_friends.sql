ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS friend_code VARCHAR(12);

CREATE OR REPLACE FUNCTION public.generate_player_friend_code()
RETURNS VARCHAR(12)
LANGUAGE plpgsql
AS $$
DECLARE
  candidate VARCHAR(12);
BEGIN
  LOOP
    candidate := LPAD(FLOOR(RANDOM() * 1000000000000)::BIGINT::TEXT, 12, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.players WHERE friend_code = candidate
    );
  END LOOP;

  RETURN candidate;
END;
$$;

UPDATE public.players
SET friend_code = public.generate_player_friend_code()
WHERE friend_code IS NULL;

ALTER TABLE public.players
  ALTER COLUMN friend_code SET DEFAULT public.generate_player_friend_code(),
  ALTER COLUMN friend_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS players_friend_code_unique_idx
  ON public.players (friend_code);

CREATE TABLE IF NOT EXISTS public.player_friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  CHECK (requester_id <> recipient_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS player_friend_requests_active_pair_idx
  ON public.player_friend_requests (
    LEAST(requester_id, recipient_id),
    GREATEST(requester_id, recipient_id)
  )
  WHERE status IN ('pending', 'accepted');

CREATE INDEX IF NOT EXISTS player_friend_requests_recipient_status_idx
  ON public.player_friend_requests (recipient_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS player_friend_requests_requester_status_idx
  ON public.player_friend_requests (requester_id, status, created_at DESC);

ALTER TABLE public.player_friend_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.player_friend_requests FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.player_friend_requests
  TO digimongo_access_points;

CREATE POLICY player_friend_requests_api_access
  ON public.player_friend_requests
  FOR ALL TO digimongo_access_points
  USING (true) WITH CHECK (true);

CREATE POLICY player_friend_requests_deny_public_access
  ON public.player_friend_requests
  FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);

GRANT SELECT, INSERT, UPDATE ON TABLE public.players TO digimongo_access_points;
