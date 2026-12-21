CREATE TABLE IF NOT EXISTS public.player_friend_gifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'opened')),
  rewards JSONB NOT NULL,
  sent_on DATE NOT NULL
    DEFAULT ((NOW() AT TIME ZONE 'America/Sao_Paulo')::DATE),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  opened_at TIMESTAMPTZ,
  CHECK (sender_id <> recipient_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS player_friend_gifts_pending_pair_idx
  ON public.player_friend_gifts (
    LEAST(sender_id, recipient_id),
    GREATEST(sender_id, recipient_id)
  )
  WHERE status = 'pending';

CREATE UNIQUE INDEX IF NOT EXISTS player_friend_gifts_daily_pair_idx
  ON public.player_friend_gifts (
    LEAST(sender_id, recipient_id),
    GREATEST(sender_id, recipient_id),
    sent_on
  );

CREATE INDEX IF NOT EXISTS player_friend_gifts_recipient_status_idx
  ON public.player_friend_gifts (recipient_id, status, created_at DESC);

ALTER TABLE public.player_friend_gifts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.player_friend_gifts FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.player_friend_gifts
  TO digimongo_access_points;

CREATE POLICY player_friend_gifts_api_access
  ON public.player_friend_gifts
  FOR ALL TO digimongo_access_points
  USING (true) WITH CHECK (true);

CREATE POLICY player_friend_gifts_deny_public_access
  ON public.player_friend_gifts
  FOR ALL TO anon, authenticated
  USING (false) WITH CHECK (false);
