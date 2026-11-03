-- Reserved names match exactly (ignoring _ . -); offensive terms match as
-- substrings only when they cannot appear inside ordinary words.
CREATE OR REPLACE FUNCTION public.guard_arena_profile()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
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
      IF OLD.nickname_changed_at > now() - interval '7 days' THEN
        RAISE EXCEPTION 'arena_nickname_cooldown' USING ERRCODE = 'check_violation';
      END IF;
      NEW.nickname_changed_at := now();
    ELSE
      NEW.nickname_changed_at := OLD.nickname_changed_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;