-- Enforce case-insensitive player-name uniqueness for new names and renames.
-- Existing duplicate names are grandfathered until one of those players renames.

CREATE OR REPLACE FUNCTION public.enforce_unique_player_profile_name()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  new_name text;
  old_name text;
BEGIN
  new_name := NULLIF(LOWER(BTRIM(NEW.state #>> '{profile,name}')), '');

  IF TG_OP = 'UPDATE' THEN
    old_name := NULLIF(LOWER(BTRIM(OLD.state #>> '{profile,name}')), '');

    IF old_name IS NOT DISTINCT FROM new_name THEN
      RETURN NEW;
    END IF;
  END IF;

  IF new_name IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(new_name, 0));

  IF EXISTS (
    SELECT 1
    FROM public.players AS player
    WHERE player.id <> NEW.id
      AND NULLIF(LOWER(BTRIM(player.state #>> '{profile,name}')), '') = new_name
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      CONSTRAINT = 'players_profile_name_unique',
      MESSAGE = 'Esse nome de jogador já está em uso.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS players_profile_name_unique_guard ON public.players;

CREATE TRIGGER players_profile_name_unique_guard
BEFORE INSERT OR UPDATE OF state ON public.players
FOR EACH ROW
EXECUTE FUNCTION public.enforce_unique_player_profile_name();
