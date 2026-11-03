-- Etapa 9A.1: Prediction Arena profiles (nickname + preset avatar only).
-- No XP / rank / wins columns: ranks will be derived from a verified ledger
-- in a later stage; nothing here can be self-awarded.
CREATE TABLE public.arena_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  nickname text NOT NULL,
  avatar_id text NOT NULL DEFAULT 'mira',
  visibility text NOT NULL DEFAULT 'private',
  rules_version text NOT NULL DEFAULT 'arena-ranks-v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  nickname_changed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arena_nickname_format CHECK (nickname ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{2,19}$'),
  CONSTRAINT arena_avatar_known CHECK (avatar_id IN ('mira','alvo','escudo','chama','raio','coroa','caveira','bomba','olho','estrela','gema','foguete')),
  CONSTRAINT arena_visibility_known CHECK (visibility IN ('private','members'))
);
CREATE UNIQUE INDEX arena_profiles_nickname_ci ON public.arena_profiles (lower(nickname));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.arena_profiles TO authenticated;
GRANT ALL ON public.arena_profiles TO service_role;

ALTER TABLE public.arena_profiles ENABLE ROW LEVEL SECURITY;

-- Strict: each user reads and writes only their own row. No cross-user
-- reads yet (leaderboard is a later stage); anon has no grant at all.
CREATE POLICY "Own arena profile select" ON public.arena_profiles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Own arena profile insert" ON public.arena_profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Own arena profile update" ON public.arena_profiles
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Own arena profile delete" ON public.arena_profiles
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Server-controlled fields, reserved/offensive nicknames and a 7-day
-- nickname change cooldown (anti-impersonation / anti-churn).
CREATE OR REPLACE FUNCTION public.guard_arena_profile()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  n text := lower(NEW.nickname);
  blocked text[] := ARRAY['admin','moderador','moderator','suporte','support','staff','oficial','official',
    'cs2intel','cs2intelligence','lovable','sistema','system','root','bot',
    'porra','caralho','puta','merda','fdp','viado','buceta','nazi','hitler','nigger','retard'];
  w text;
BEGIN
  FOREACH w IN ARRAY blocked LOOP
    IF position(w IN n) > 0 THEN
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

CREATE TRIGGER arena_profiles_guard
  BEFORE INSERT OR UPDATE ON public.arena_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_arena_profile();