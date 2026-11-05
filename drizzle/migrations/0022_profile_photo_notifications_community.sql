-- Etapa 13: profile photo, in-app notifications and the community feed.
-- Least privilege, as everywhere else: browser code writes only rows it
-- owns, every server-derived field is stamped by a trigger, and nothing here
-- touches matches, picks, odds or the bot ledgers.

------------------------------------------------------------------------------
-- 1. Profile photo (Supabase Storage, public bucket "avatars")
------------------------------------------------------------------------------
ALTER TABLE public.arena_profiles ADD COLUMN IF NOT EXISTS avatar_path text;

-- Only "<own user id>/<random name>.<png|jpg|webp>" or NULL (= preset avatar).
CREATE OR REPLACE FUNCTION public.guard_arena_avatar_path()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.avatar_path IS NOT NULL AND
     NEW.avatar_path !~ ('^' || NEW.user_id::text || '/[a-z0-9-]{8,64}\.(png|jpg|webp)$') THEN
    RAISE EXCEPTION 'arena_avatar_path_invalid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS arena_profiles_avatar_guard ON public.arena_profiles;
CREATE TRIGGER arena_profiles_avatar_guard
  BEFORE INSERT OR UPDATE OF avatar_path ON public.arena_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_arena_avatar_path();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', true, 2097152, ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp'];

-- Public read (it is a profile picture); writes only inside the caller's folder.
DROP POLICY IF EXISTS "Avatar public read" ON storage.objects;
CREATE POLICY "Avatar public read" ON storage.objects
  FOR SELECT USING (bucket_id = 'avatars');
DROP POLICY IF EXISTS "Avatar own insert" ON storage.objects;
CREATE POLICY "Avatar own insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Avatar own update" ON storage.objects;
CREATE POLICY "Avatar own update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Avatar own delete" ON storage.objects;
CREATE POLICY "Avatar own delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

------------------------------------------------------------------------------
-- 2. Notifications (written by server code only; the owner reads / marks read)
------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text,
  dedupe_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CONSTRAINT notifications_kind_known CHECK (kind IN ('arena_won','arena_lost','arena_void','rank_up','community','system')),
  CONSTRAINT notifications_title_len CHECK (char_length(title) BETWEEN 1 AND 120),
  CONSTRAINT notifications_body_len CHECK (char_length(body) <= 400),
  CONSTRAINT notifications_link_internal CHECK (link IS NULL OR link ~ '^/[A-Za-z0-9/_?=&.-]*$'),
  CONSTRAINT notifications_once UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS notifications_user_recent ON public.notifications (user_id, created_at DESC);

REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Own notifications read" ON public.notifications;
CREATE POLICY "Own notifications read" ON public.notifications
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Own notifications mark read" ON public.notifications;
CREATE POLICY "Own notifications mark read" ON public.notifications
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- read_at can only go from NULL to the server clock; nothing else changes.
CREATE OR REPLACE FUNCTION public.guard_notification_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (to_jsonb(NEW) - 'read_at') IS DISTINCT FROM (to_jsonb(OLD) - 'read_at') THEN
    RAISE EXCEPTION 'notification_immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.read_at IS NOT NULL THEN
    NEW.read_at := OLD.read_at;
  ELSIF NEW.read_at IS NOT NULL THEN
    NEW.read_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notifications_guard ON public.notifications;
CREATE TRIGGER notifications_guard
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.guard_notification_update();

------------------------------------------------------------------------------
-- 3. Community feed
------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  hidden_at timestamptz,
  CONSTRAINT community_body_len CHECK (char_length(btrim(body)) BETWEEN 1 AND 500)
);
CREATE INDEX IF NOT EXISTS community_posts_recent ON public.community_posts (created_at DESC);

REVOKE ALL ON public.community_posts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.community_posts TO authenticated;
GRANT ALL ON public.community_posts TO service_role;
ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Community read visible" ON public.community_posts;
CREATE POLICY "Community read visible" ON public.community_posts
  FOR SELECT TO authenticated
  USING (hidden_at IS NULL OR auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
DROP POLICY IF EXISTS "Community own insert" ON public.community_posts;
CREATE POLICY "Community own insert" ON public.community_posts
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Community own delete" ON public.community_posts;
CREATE POLICY "Community own delete" ON public.community_posts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Server clock, no self-hiding tricks, and a simple anti-flood limit:
-- at most 1 post every 20 seconds and 30 per day per user. Only an arena
-- profile (a chosen nickname) may post.
CREATE OR REPLACE FUNCTION public.guard_community_post()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.created_at := now();
  NEW.hidden_at := NULL;
  NEW.body := btrim(NEW.body);
  IF NOT EXISTS (SELECT 1 FROM public.arena_profiles WHERE user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'community_needs_profile' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.community_posts
             WHERE user_id = NEW.user_id AND created_at > now() - interval '20 seconds') THEN
    RAISE EXCEPTION 'community_too_fast' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM public.community_posts
      WHERE user_id = NEW.user_id AND created_at > now() - interval '1 day') >= 30 THEN
    RAISE EXCEPTION 'community_daily_limit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS community_posts_guard ON public.community_posts;
CREATE TRIGGER community_posts_guard
  BEFORE INSERT ON public.community_posts
  FOR EACH ROW EXECUTE FUNCTION public.guard_community_post();
