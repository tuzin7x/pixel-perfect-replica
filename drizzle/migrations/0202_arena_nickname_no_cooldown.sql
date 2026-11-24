-- Every account may change its name at any time (owner 2026-11-24): the 7-day wait between nickname changes ends.
-- Same guard as before otherwise (reserved and offensive names, immutable user, created_at and rules_version).
CREATE OR REPLACE FUNCTION public.guard_arena_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  n text := lower(NEW.nickname);
  bare text := regexp_replace(lower(NEW.nickname), '[_.-]', '', 'g');
  reserved text[] := ARRAY['admin','administrador','moderador','moderator','mod','suporte','support','staff',
    'oficial','official','cs2intel','cs2intelligence','lovable','sistema','system','root','bot','puta','fdp'];
  offensive text[] := ARRAY['caralho','porra','merda','buceta','viado','nazi','hitler','nigger','retard'];
  w text;
BEGIN
  IF bare = ANY(reserved) OR bare LIKE 'admin%' OR bare LIKE 'cs2intel%' THEN
    RAISE EXCEPTION 'arena_nickname_blocked' USING ERRCODE = 'check_violation';
  END IF;
  FOREACH w IN ARRAY offensive LOOP
    IF position(w IN bare) > 0 THEN
      RAISE EXCEPTION 'arena_nickname_blocked' USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.updated_at := now();
    NEW.nickname_changed_at := now();
    NEW.rules_version := 'arena-ranks-v1';
  ELSE
    IF NEW.user_id <> OLD.user_id THEN
      RAISE EXCEPTION 'arena_user_immutable' USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.rules_version := OLD.rules_version;
    NEW.updated_at := now();
    IF lower(NEW.nickname) <> lower(OLD.nickname) THEN
      NEW.nickname_changed_at := now();
    ELSE
      NEW.nickname_changed_at := OLD.nickname_changed_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
NOTIFY pgrst, 'reload schema';
