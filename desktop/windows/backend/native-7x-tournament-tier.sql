-- Tier automatico de campeonatos sem tier (ex.: os criados pela sincronizacao Cito).
-- 1) herda o tier de um campeonato ja cadastrado com o mesmo nome (palavras em qualquer ordem, sem pontuacao);
-- 2) senao, regra por nome de circuitos conhecidos; 3) senao fica NULL (desconhecido).
CREATE OR REPLACE FUNCTION native_7x.tier_key(n text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT string_agg(w, ' ' ORDER BY w)
  FROM regexp_split_to_table(regexp_replace(lower(coalesce(n, '')), '[^a-z0-9]+', ' ', 'g'), ' ') w
  WHERE w <> '' AND w NOT IN ('season', 'cs2', 'csgo', 'cs', 'go')
$$;

CREATE OR REPLACE FUNCTION native_7x.guess_tier(n text) RETURNS text LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT coalesce(
    (SELECT t.tier FROM public.tournaments t
      WHERE t.tier IS NOT NULL AND native_7x.tier_key(t.name) = native_7x.tier_key(n)
      ORDER BY t.updated_at DESC NULLS LAST LIMIT 1),
    CASE
      WHEN n ~* 'qualifier' THEN NULL
      WHEN n ~* '\mmajor\M' AND n ~* '^(pgl|blast|iem|esl|perfect world|starladder)' THEN 's'
      WHEN n ~* '^(iem |blast premier|blast open|blast bounty|esl pro league|pgl )' THEN 'a'
      WHEN n ~* '^(esl challenger league|cct .*series|rog journey)' THEN 'c'
      ELSE NULL
    END)
$$;

CREATE OR REPLACE FUNCTION native_7x.tournament_fill_tier() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.tier IS NULL THEN NEW.tier := native_7x.guess_tier(NEW.name); END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tournament_fill_tier ON public.tournaments;
CREATE TRIGGER tournament_fill_tier BEFORE INSERT OR UPDATE OF name, tier ON public.tournaments
  FOR EACH ROW EXECUTE FUNCTION native_7x.tournament_fill_tier();

-- Preenche os que ja estao sem tier.
UPDATE public.tournaments SET tier = native_7x.guess_tier(name) WHERE tier IS NULL AND native_7x.guess_tier(name) IS NOT NULL;

-- Índice para a busca por nome normalizado (sem ele, cada upsert sem tier
-- varria a tabela inteira, ~0,9 s por linha, e o sync da Cito estourava o timeout).
create index if not exists tournaments_tier_key_idx
  on public.tournaments (native_7x.tier_key(name), updated_at desc) where tier is not null;
