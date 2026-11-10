-- Liquipedia names of a women's roster ("mibr.fe", "furia.fe") were linked to the club's MAIN
-- roster by the old name rule, which dropped ".fe" like a country suffix (review 2026-11-10:
-- 2 rows in production, both method name_key; 25 map results and the news of the women's
-- roster reached MIBR / FURIA). The code now keys ".fe" as the women's roster and every reader
-- ignores such a row (`liquipediaAliasUsable`), so this migration only repairs the stored data:
-- each wrong row is re-pointed to the ONE team whose name is that women's roster ("MIBR fe").
-- A row without exactly one such team is left as it is (ignored by the readers). Nothing is
-- deleted, a `manual` link is never touched, the previous team id stays in `evidence`.
-- Idempotent: a repaired row no longer matches (its team's name ends in "fe").
UPDATE public.team_aliases ta
SET team_id = w.id,
    method = 'name_key',
    evidence = 'nome normalizado "' || w.k || '" (0171: antes apontava para o time ' || ta.team_id::text || ')'
FROM public.teams m,
  (SELECT lower(regexp_replace(name, '[^A-Za-z0-9]', '', 'g')) AS k, (array_agg(id))[1] AS id
   FROM public.teams WHERE name ~* '[. ]fe$' GROUP BY 1 HAVING count(*) = 1) w
WHERE ta.source = 'liquipedia'
  AND ta.method <> 'manual'
  AND ta.alias ~ '\.fe$'
  AND m.id = ta.team_id
  AND m.name !~* '([. ]fe|[. ]female| women| ladies)$'
  AND w.k = lower(regexp_replace(ta.alias, '[^A-Za-z0-9]', '', 'g'));

NOTIFY pgrst, 'reload schema';
