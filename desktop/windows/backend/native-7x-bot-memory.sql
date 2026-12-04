-- Memoria PRIVADA do bot 7x: toda analise de todo mercado CS2 da Polymarket (ML, mapa, handicap, O/U, par/impar),
-- inclusive quando decide passar. Odd observada e so referencia. Resultado vinculado depois.
-- Nunca exposta ao app (sem grants para anon/authenticated) nem ao Telegram. Idempotente.
create table if not exists native_7x.bot_memory (
  id bigserial primary key,
  observed_at timestamptz not null default now(),
  bucket timestamptz not null,
  phase text not null check (phase in ('pre_match','live')),
  event_slug text not null,
  event_title text,
  condition_id text not null,
  market_type text not null,
  market_label text,
  line numeric,
  game_start timestamptz,
  match_id uuid references public.matches(id),
  team1_id uuid, team2_id uuid,
  side_evaluated text not null,
  side_team_id uuid,
  model_prob numeric,
  odd_ask numeric,
  odd_decimal numeric,
  edge numeric,
  decision text not null check (decision in ('palpite_real','palpite_interno','passar')),
  reason text not null,
  model_source text,
  result text check (result in ('won','lost','void')),
  settled_at timestamptz,
  review jsonb,
  unique (condition_id, phase, bucket)
);
alter table native_7x.bot_memory add column if not exists scores text[];
alter table native_7x.bot_memory add column if not exists closing_ask numeric;
alter table native_7x.bot_memory add column if not exists clv numeric;

create table if not exists native_7x.team_map_history (
  match_id uuid not null references public.matches(id),
  team_id uuid not null references public.teams(id),
  opponent_id uuid not null references public.teams(id),
  map_name text not null,
  played_at timestamptz not null,
  won_map boolean not null,
  rounds_for int not null default 0,
  rounds_against int not null default 0,
  ct_rounds_won int not null default 0,
  t_rounds_won int not null default 0,
  pistol_won int not null default 0,
  primary key (match_id, team_id, map_name)
);
alter table native_7x.team_map_history add column if not exists ct_rounds_won int not null default 0;
alter table native_7x.team_map_history add column if not exists t_rounds_won int not null default 0;
create index if not exists team_map_history_team_time on native_7x.team_map_history (team_id, map_name, played_at desc);
revoke all on native_7x.team_map_history from public, anon, authenticated;

create or replace function native_7x.is_minus_handicap(label text, side_text text) returns boolean language sql immutable as $$
  select coalesce(side_text, '') ~ '-\s*[0-9]'
      or (coalesce(label, '') ~ '-\s*[0-9]' and lower(coalesce(label, '')) like '%' || lower(coalesce(side_text, '')) || '%');
$$;
create index if not exists bot_memory_match on native_7x.bot_memory (match_id, observed_at);
create index if not exists bot_memory_open on native_7x.bot_memory (condition_id) where result is null;
revoke all on native_7x.bot_memory from public, anon, authenticated;
revoke all on sequence native_7x.bot_memory_id_seq from public, anon, authenticated;

-- palpites por jogo tambem sao internos: sem leitura pelo app
drop policy if exists sevenx_bot_calls_read on public.sevenx_bot_calls;
revoke all on public.sevenx_bot_calls from anon, authenticated;
revoke all on native_7x.bot_calls_scoreboard from public, anon, authenticated;

-- prob. de mapa q a partir da prob. da serie p (BO3: p = q^2(3-2q); BO5: p = q^3(10-15q+6q^2))
create or replace function native_7x.map_prob(p numeric, fmt int) returns numeric language plpgsql immutable as $$
declare lo numeric := 0; hi numeric := 1; q numeric; v numeric; i int;
begin
  if p is null then return null; end if;
  if fmt <= 1 then return p; end if;
  for i in 1..40 loop
    q := (lo + hi) / 2;
    v := case when fmt = 3 then q*q*(3 - 2*q) else q*q*q*(10 - 15*q + 6*q*q) end;
    if v < p then lo := q; else hi := q; end if;
  end loop;
  return round(q, 6);
end $$;


-- caminhos mapa a mapa da serie (a = team1, b = team2) ate alguem fechar: BO1 2, BO3 6, BO5 20.
drop function if exists native_7x.pick_scores(text,text,int,uuid,uuid,uuid,text);
create or replace function native_7x.series_paths(fmt int) returns text[] language sql immutable as $$
  with recursive w as (select (greatest(coalesce(fmt,3),1) + 1) / 2 as need),
  t(p) as (select ''::text union all
    select t.p || c from t, w, (values ('a'),('b')) v(c)
     where length(t.p) - length(replace(t.p,'a','')) < w.need and length(t.p) - length(replace(t.p,'b','')) < w.need)
  select array_agg(p order by length(p), p) from t, w
   where greatest(length(p) - length(replace(p,'a','')), length(p) - length(replace(p,'b',''))) = w.need
$$;

-- caminhos compativeis com um palpite. Dois palpites sao coerentes se sobrar algum caminho em comum.
-- minus = o lado escolhido do handicap e o time com linha negativa (-line).
create or replace function native_7x.pick_scores(mtype text, label text, minus boolean, team uuid, t1 uuid, t2 uuid, side_text text, fmt int, line numeric)
returns text[] language plpgsql immutable as $$
declare me text; n int; l numeric := abs(coalesce(line, 1.5)); u text[] := native_7x.series_paths(fmt);
begin
  if mtype like 'cs2_odd_even%' or mtype like 'round_%' then return u; end if;
  if mtype = 'totals' then
    return array(select x from unnest(u) x where case when lower(side_text) = 'over' then length(x) > coalesce(line, 2.5) else length(x) < coalesce(line, 2.5) end);
  end if;
  if team is null then return null; end if;
  me := case when team = t1 then 'a' else 'b' end;
  if mtype = 'moneyline' then return array(select x from unnest(u) x where right(x,1) = me); end if;
  if mtype = 'map_handicap' then
    -- margem de mapas do time escolhido: -l precisa margem > l; +l precisa margem > -l
    return array(select x from unnest(u) x
      where (2 * (length(x) - length(replace(x, me, ''))) - length(x)) > case when minus then l else -l end);
  end if;
  if mtype = 'child_moneyline' then
    n := coalesce(substring(label from '(\d)')::int, 1);
    return array(select x from unnest(u) x where length(x) >= n and substr(x, n, 1) = me);
  end if;
  return null;
end $$;

-- prob. de um conjunto de caminhos, com q = prob. de team1 vencer um mapa
create or replace function native_7x.paths_prob(paths text[], q numeric) returns numeric language sql immutable as $$
  select sum(power(q, length(x) - length(replace(x,'a',''))) * power(1 - q, length(x) - length(replace(x,'b','')))) from unnest(paths) x
$$;

-- recebe os mercados do gamma (array json) e grava a analise de cada lado
create or replace function native_7x.bot_memory_ingest(markets jsonb) returns jsonb
language plpgsql security definer set search_path = public, native_7x as $$
declare r record; n_ins int := 0; n_set int := 0; v_match uuid; v_t1 uuid; v_t2 uuid; v_fmt int;
  p1 numeric; src text; q1 numeric; o0 text; o1 text; a0 numeric; a1 numeric; pr0 numeric; pr1 numeric;
  side int; edge0 numeric; edge1 numeric; dec text; why text; v_phase text; v_team uuid; real_side uuid; real_pick text; c int; v_set text[]; v_prev text[]; v_conf text;
begin
  for r in select * from jsonb_to_recordset(markets) as x(
      slug text, title text, cond text, mtype text, label text, line numeric, start timestamptz,
      outcomes jsonb, asks jsonb, prices jsonb, closed boolean, fmt int, moneyline_cond text)
  loop
    o0 := r.outcomes->>0; o1 := r.outcomes->>1;
    -- LIQUIDACAO: mercado fechado com preco 1/0
    if r.closed then
      pr0 := nullif(r.prices->>0,'')::numeric; pr1 := nullif(r.prices->>1,'')::numeric;
      if pr0 is not null and (pr0 >= 0.99 or pr1 >= 0.99 or (pr0 between 0.49 and 0.51 and pr1 between 0.49 and 0.51)) then
        update native_7x.bot_memory b set settled_at = now(),
          result = case when pr0 between 0.49 and 0.51 then 'void'
                        when (b.side_evaluated = o0) = (pr0 >= 0.99) then 'won' else 'lost' end
        where b.condition_id = r.cond and b.result is null;
        get diagnostics c = row_count; n_set := n_set + c;
      end if;
      continue;
    end if;
    if r.start is null or r.start < now() - interval '8 hours' or r.start > now() + interval '36 hours' then continue; end if;
    v_phase := case when r.start <= now() then 'live' else 'pre_match' end;

    -- vincula a partida do 7x
    select l.match_id into v_match from match_market_links l
      where lower(l.condition_id) in (lower(r.cond), lower(coalesce(r.moneyline_cond,''))) limit 1;
    if v_match is null then
      select m.id into v_match from matches m join teams a on a.id = m.team1_id join teams b on b.id = m.team2_id
       where m.scheduled_at between r.start - interval '12 hours' and r.start + interval '12 hours'
         and ((lower(r.title) like '%' || lower(a.name) || '%' and lower(r.title) like '%' || lower(b.name) || '%'))
       order by abs(extract(epoch from m.scheduled_at - r.start)) limit 1;
    end if;
    v_t1 := null; v_t2 := null; p1 := null; src := null;
    if v_match is not null then
      select m.team1_id, m.team2_id into v_t1, v_t2 from matches m where m.id = v_match;
      -- prob. da serie para team1: ao vivo usa ultima leitura live do runner, senao o palpite pre-jogo
      select case when (d.details->'prediction'->>'teamId')::uuid = v_t1 then (d.details->'prediction'->>'probability')::numeric
                  else 1 - (d.details->'prediction'->>'probability')::numeric end, 'runner-live:' || coalesce(d.details->>'model','?')
        into p1, src from sevenx_bot_decisions d
       where v_phase = 'live' and d.match_id = v_match and d.mode = 'live' and jsonb_typeof(d.details->'prediction') = 'object'
       order by d.observed_at desc limit 1;
      if p1 is null then
        select case when c2.team_id = v_t1 then c2.probability else 1 - c2.probability end, c2.source into p1, src
          from sevenx_bot_calls c2 where c2.match_id = v_match and c2.mode = 'pre_match';
      end if;
    end if;
    q1 := native_7x.map_prob(p1, coalesce(r.fmt, 3));

    -- prob. do outcome 0 segundo o modelo
    pr0 := null;
    if r.mtype like 'cs2_odd_even%' then pr0 := null;
    elsif p1 is not null then
      -- qual time e o outcome 0?
      v_team := (select t.id from teams t where t.id in (v_t1, v_t2) and (lower(o0) = lower(t.name) or lower(o0) = lower(coalesce(t.short_name,'')) ) limit 1);
      if r.mtype = 'moneyline' then
        pr0 := case when v_team = v_t2 then 1 - p1 else p1 end;
      elsif r.mtype = 'child_moneyline' then
        pr0 := case when v_team = v_t2 then 1 - q1 else q1 end;
      elsif r.mtype = 'map_handicap' and q1 is not null then
        -- outcome 0 e o time com linha negativa
        if v_team is null then v_team := (select t.id from teams t where t.id in (v_t1, v_t2) and lower(r.label) like '%' || lower(coalesce(t.short_name,t.name)) || ' (-%' limit 1); end if;
        if v_team is not null then pr0 := native_7x.paths_prob(native_7x.pick_scores(r.mtype, r.label, true, v_team, v_t1, v_t2, o0, r.fmt, r.line), q1); end if;
      elsif r.mtype = 'totals' and q1 is not null then
        pr0 := native_7x.paths_prob(native_7x.pick_scores(r.mtype, r.label, null, null, v_t1, v_t2, o0, r.fmt, r.line), q1);
      end if;
    end if;

    a0 := nullif(r.asks->>0,'')::numeric; a1 := nullif(r.asks->>1,'')::numeric;
    if pr0 is null then
      side := case when coalesce(a0,1) <= coalesce(a1,1) then 0 else 1 end; edge0 := null; edge1 := null;
      dec := 'passar';
      why := case when r.mtype like 'cs2_odd_even%' then 'par/impar e aleatorio: sem sinal'
                  when v_match is null then 'partida nao vinculada ao 7x'
                  when p1 is null then 'modelo indisponivel para a partida'
                  else 'mercado sem formula para o formato da serie' end;
    else
      pr1 := 1 - pr0;
      edge0 := case when a0 between 0.01 and 0.99 then pr0 - a0 end;
      edge1 := case when a1 between 0.01 and 0.99 then pr1 - a1 end;
      side := case when coalesce(edge0,-1) >= coalesce(edge1,-1) then 0 else 1 end;
      if (case side when 0 then edge0 else edge1 end) is null then dec := 'passar'; why := 'sem preco de compra (livro vazio)';
      elsif (case side when 0 then a0 else a1 end) > 0.85 then dec := 'passar'; why := 'odd baixa demais (preco > 85c)';
      elsif (case side when 0 then a0 else a1 end) < 0.15 then dec := 'passar'; why := 'azarao extremo (preco < 15c)';
      elsif (case side when 0 then edge0 else edge1 end) >= 0.05 then dec := 'palpite_interno';
        why := 'modelo ' || round(100*(case side when 0 then pr0 else pr1 end)) || '% vs mercado ' || round(100*(case side when 0 then a0 else a1 end)) || 'c';
      else dec := 'passar'; why := 'sem valor: edge ' || round(100*(case side when 0 then edge0 else edge1 end),1) || ' pts < 5';
      end if;
    end if;

    v_team := case when v_match is null then null else (select t.id from teams t where t.id in (v_t1, v_t2)
      and lower(case side when 0 then o0 else o1 end) in (lower(t.name), lower(coalesce(t.short_name,''))) limit 1) end;

    -- entrada real do runner (qualquer mercado) vira palpite_real com o lado escolhido
    if v_match is not null then
      select substring(d.details->'evidence'->0->>'description' from '→ (.*)\.$') into real_pick from sevenx_bot_decisions d
       where d.match_id = v_match and d.category = 'entrada_simulada'
         and (lower(d.details->>'market') = lower(coalesce(r.label,'')) or (r.mtype = 'moneyline' and lower(d.details->>'market') in ('match winner','moneyline')))
       order by d.observed_at desc limit 1;
      if real_pick is not null then
        side := case when lower(real_pick) = lower(o1) then 1 else 0 end;
        dec := 'palpite_real'; why := 'entrada real do bot 7x: ' || real_pick;
        v_team := (select t.id from teams t where t.id in (v_t1, v_t2) and lower(case side when 0 then o0 else o1 end) in (lower(t.name), lower(coalesce(t.short_name,''))) limit 1);
      end if;
    end if;

    -- TRAVA DE COERENCIA: palpite interno nao pode contradizer palpites anteriores da mesma partida
    v_set := case when v_match is null then null
                  else native_7x.pick_scores(r.mtype, r.label, case when r.mtype = 'map_handicap' then native_7x.is_minus_handicap(r.label, case side when 0 then o0 else o1 end) else side = 0 end, v_team, v_t1, v_t2, case side when 0 then o0 else o1 end, r.fmt, r.line) end;
    if dec = 'palpite_interno' and v_set is not null then
      v_conf := null;
      select string_agg(b.market_label || ' ' || b.side_evaluated, ' + ') into v_conf
        from native_7x.bot_memory b
       where b.match_id = v_match and b.decision <> 'passar' and b.scores is not null and b.condition_id <> r.cond;
      select array_agg(x) into v_prev from unnest(native_7x.series_paths(r.fmt)) x
       where not exists (select 1 from native_7x.bot_memory b where b.match_id = v_match and b.decision <> 'passar'
                           and b.scores is not null and b.condition_id <> r.cond and not (x = any(b.scores)));
      if v_conf is not null and not (v_set && coalesce(v_prev, '{}'::text[])) then
        dec := 'passar'; why := 'contradiz palpite anterior na partida: ' || v_conf;
      end if;
    end if;

    insert into native_7x.bot_memory (bucket, phase, event_slug, event_title, condition_id, market_type, market_label, line,
      game_start, match_id, team1_id, team2_id, side_evaluated, side_team_id, model_prob, odd_ask, odd_decimal, edge,
      decision, reason, model_source, scores)
    values (date_bin('30 minutes', now(), timestamptz '2026-01-01'), v_phase, r.slug, r.title, r.cond, r.mtype, r.label, r.line,
      r.start, v_match, v_t1, v_t2, case side when 0 then o0 else o1 end, v_team,
      case when pr0 is null then null when side = 0 then pr0 else 1 - pr0 end,
      case side when 0 then a0 else a1 end,
      case when (case side when 0 then a0 else a1 end) > 0 then round(1 / (case side when 0 then a0 else a1 end), 3) end,
      case side when 0 then edge0 else edge1 end, dec, why, src, v_set)
    on conflict (condition_id, phase, bucket) do nothing;
    get diagnostics c = row_count; n_ins := n_ins + c;

    if v_phase = 'pre_match' and r.start <= now() + interval '15 minutes' then
      update native_7x.bot_memory b
         set closing_ask = case when b.side_evaluated = o0 then a0 else a1 end,
             clv = case when b.odd_ask is not null and (case when b.side_evaluated = o0 then a0 else a1 end) is not null
                        then round((case when b.side_evaluated = o0 then a0 else a1 end) - b.odd_ask, 5) end
       where b.condition_id = r.cond and b.phase = 'pre_match' and b.result is null
         and (case when b.side_evaluated = o0 then a0 else a1 end) between 0.01 and 0.99;
    end if;
  end loop;

  -- REVISAO pos-jogo (por que ganhou/perdeu), com carteiras que entraram
  update native_7x.bot_memory b set review = jsonb_build_object(
      'placar', m.team1_score || '-' || m.team2_score,
      'vencedor_serie', m.winner_team_id,
      'carteiras', (select coalesce(jsonb_agg(jsonb_build_object('wallet', w.wallet, 'kind', w.kind, 'side', w.side, 'usd', w.usd, 'motivos', w.reasons) order by w.usd desc), '[]')
                    from (select * from wallet_match_events w where w.match_id = b.match_id order by usd desc limit 15) w),
      'fix_max', (select max(level) from fix_snapshots f where f.match_id = b.match_id),
      'leituras_sem_telemetria', (select count(*) from sevenx_bot_decisions d where d.match_id = b.match_id and d.category like '%indisponivel%'),
      'porque', case
        when b.result = 'void' then 'mercado anulado'
        when b.decision = 'passar' and b.result = 'won' then 'passou e o lado avaliado ganhou (oportunidade perdida?)'
        when b.decision = 'passar' then 'passou e o lado avaliado perdeu (passe correto)'
        when b.result = 'won' and b.model_prob >= 0.6 then 'acertou: modelo confiante e confirmado'
        when b.result = 'won' then 'acertou em mercado equilibrado'
        when b.model_prob >= 0.6 then 'errou: zebra contra modelo confiante'
        else 'errou em mercado equilibrado' end)
  from matches m where m.id = b.match_id and b.result is not null and b.review is null;

  insert into native_7x.team_map_history (match_id, team_id, opponent_id, map_name, played_at, won_map, rounds_for, rounds_against, ct_rounds_won, t_rounds_won, pistol_won)
  select m.id, side_row.team_id, side_row.opp_id, mr.map_name, coalesce(m.scheduled_at, now()),
         side_row.rf > side_row.ra, side_row.rf, side_row.ra, side_row.ct_w, side_row.t_w, side_row.pistols
  from (
    select e.match_id, replace(lower(e.map_name), 'de_', '') as map_name,
           max(case when e.extra ~ '^[0-9]+[^0-9]+[0-9]+$' then substring(e.extra from '^([0-9]+)')::int else 0 end) as r1,
           max(case when e.extra ~ '^[0-9]+[^0-9]+[0-9]+$' then substring(e.extra from '([0-9]+)$')::int else 0 end) as r2,
           count(*) filter (where lower(e.actor) = lower(t1.name) and upper(coalesce(e.extra,'')) like '%CT%') as ct1,
           count(*) filter (where lower(e.actor) = lower(t1.name) and upper(coalesce(e.extra,'')) like '%TR%') as t1_r,
           count(*) filter (where lower(e.actor) = lower(t2.name) and upper(coalesce(e.extra,'')) like '%CT%') as ct2,
           count(*) filter (where lower(e.actor) = lower(t2.name) and upper(coalesce(e.extra,'')) like '%TR%') as t2_r,
           count(*) filter (where e.round_number in (1, 13) and lower(e.actor) = lower(t1.name)) as p1,
           count(*) filter (where e.round_number in (1, 13) and lower(e.actor) = lower(t2.name)) as p2
    from native_7x.cito_game_events e
    join public.matches mm on mm.id = e.match_id and mm.status = 'finished'
    join public.teams t1 on t1.id = mm.team1_id
    join public.teams t2 on t2.id = mm.team2_id
    where e.kind = 'round' and e.map_name is not null and mm.scheduled_at >= now() - interval '7 days'
    group by e.match_id, replace(lower(e.map_name), 'de_', '')
    having greatest(
      max(case when e.extra ~ '^[0-9]+[^0-9]+[0-9]+$' then substring(e.extra from '^([0-9]+)')::int else 0 end),
      max(case when e.extra ~ '^[0-9]+[^0-9]+[0-9]+$' then substring(e.extra from '([0-9]+)$')::int else 0 end)
    ) >= 13
  ) mr
  join public.matches m on m.id = mr.match_id
  cross join lateral (values
    (m.team1_id, m.team2_id, mr.r1, mr.r2, mr.ct1::int, mr.t1_r::int, mr.p1::int),
    (m.team2_id, m.team1_id, mr.r2, mr.r1, mr.ct2::int, mr.t2_r::int, mr.p2::int)
  ) as side_row(team_id, opp_id, rf, ra, ct_w, t_w, pistols)
  on conflict (match_id, team_id, map_name) do nothing;

  return jsonb_build_object(
    'gravados', n_ins,
    'liquidados', n_set,
    'sem_vinculo_24h', (select count(*) from native_7x.bot_memory where match_id is null and observed_at >= now() - interval '24 hours')
  );
end $$;
revoke all on function native_7x.bot_memory_ingest(jsonb) from public, anon, authenticated;

-- mapa de times (para o ML): historico de analises/acertos por time
create or replace view native_7x.bot_memory_teams as
select t.name, count(*) analises, count(*) filter (where b.decision <> 'passar') palpites,
  count(*) filter (where b.result = 'won') ganhos, count(*) filter (where b.result = 'lost') perdas
from native_7x.bot_memory b join public.teams t on t.id = b.side_team_id group by t.name;
revoke all on native_7x.bot_memory_teams from public, anon, authenticated;
