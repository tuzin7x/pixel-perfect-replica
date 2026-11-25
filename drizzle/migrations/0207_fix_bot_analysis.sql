-- 0207 (owner, 2026-11-25): bot pick of the fix monitor (`fix-bot-v1`): one US$ 100 unit on the money side the first
-- time a match reaches "Suspeita alta" (pre-match or live), recorded in the same append-only paper ledger
-- (fix_paper_entries, migration 0196) with the reasons it entered (money of the 6 h before, odds before, fix reasons).
-- Paper only, never a real order. Additive and nullable; rows stay immutable (existing triggers).
-- Rollback: ALTER TABLE public.fix_paper_entries DROP COLUMN analysis (only before any row uses it).
ALTER TABLE public.fix_paper_entries ADD COLUMN IF NOT EXISTS analysis jsonb;
NOTIFY pgrst, 'reload schema';
