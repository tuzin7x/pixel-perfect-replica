-- Polymarket outcome labels that differ from our team names (e.g. "RoundsGG" for
-- "ROUNDS") resolve through team_aliases with source 'polymarket', filled only by
-- resolvePolymarketAliases with the co_match rule of engine/team-identity.ts
-- (>= 2 agreeing series within 36h of our fixtures; ambiguity never links).
ALTER TABLE public.team_aliases DROP CONSTRAINT IF EXISTS team_aliases_source;
ALTER TABLE public.team_aliases ADD CONSTRAINT team_aliases_source
  CHECK (source IN ('liquipedia','vrs','faceit','pandascore','polymarket'));
