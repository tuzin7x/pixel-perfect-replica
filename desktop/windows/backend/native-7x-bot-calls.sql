-- Palpites do bot 7x em TODOS os jogos (pre_match, live, fix), com ou sem entrada,
-- e revisao pos-jogo do porque acertou/errou. Idempotente.
create table if not exists public.sevenx_bot_calls (
  match_id uuid not null references public.matches(id),
  mode text not null check (mode in ('pre_match','live','fix')),
  team_id uuid not null references public.teams(id),
  probability numeric,
  source text not null,
  called_at timestamptz not null,
  market_price numeric,
  fix_level text,
  entered boolean not null default false,
  outcome text not null default 'pending' check (outcome in ('pending','won','lost','void')),
  winner_team_id uuid references public.teams(id),
  settled_at timestamptz,
  review jsonb,
  updated_at timestamptz not null default now(),
  primary key (match_id, mode)
);
create index if not exists sevenx_bot_calls_pending on public.sevenx_bot_calls (outcome) where outcome = 'pending';
alter table public.sevenx_bot_calls enable row level security;
drop policy if exists sevenx_bot_calls_read on public.sevenx_bot_calls;
create policy sevenx_bot_calls_read on public.sevenx_bot_calls for select to authenticated using (true);

create or replace function native_7x.refresh_bot_calls() returns jsonb
language plpgsql security definer set search_path = public, native_7x as $$
declare n_pre int; n_live int; n_fix int; n_set int;
begin
  -- PRE-MATCH: ultimo palpite antes do inicio (decisao do runner > logreg-v2 > qualquer shadow). Congela no kickoff.
  with base as (
    select m.id, m.scheduled_at, m.team1_id, m.team2_id from matches m
    where m.scheduled_at between now() - interval '7 days' and now() + interval '36 hours'
      and m.team1_id is not null and m.team2_id is not null
  ), cand as (
    select distinct on (b.id) b.id match_id, x.team_id, x.prob, x.src, x.at, x.price
    from base b
    join lateral (
      select (d.details->'prediction'->>'teamId')::uuid team_id, (d.details->'prediction'->>'probability')::numeric prob,
             'runner:' || coalesce(d.details->>'model','?') src, d.observed_at at,
             nullif(d.details->'pricing'->>'ask','')::numeric price, 1 pri
      from sevenx_bot_decisions d
      where d.match_id = b.id and d.mode = 'pre_match' and jsonb_typeof(d.details->'prediction') = 'object'
        and d.observed_at < b.scheduled_at
      union all
      select case when s.team1_prob >= 0.5 then s.team1_id else s.team2_id end,
             greatest(s.team1_prob, 1 - s.team1_prob), 'shadow:' || s.model_version, s.created_at, null,
             case when s.model_version like 'logreg-v2%' then 2 else 3 end
      from shadow_forecasts s where s.match_id = b.id and s.created_at < b.scheduled_at
      union all
      select case when p.team1_win_prob >= p.team2_win_prob then m2.team1_id else m2.team2_id end,
             greatest(p.team1_win_prob, p.team2_win_prob), 'predictions:' || p.model_version_id, p.created_at, null, 4
      from predictions p join matches m2 on m2.id = p.match_id
      where p.match_id = b.id and p.is_pre_match and p.created_at < b.scheduled_at
      union all
      -- fallback para jogos sem modelo: taxa de vitoria 120d (Laplace) de cada time
      select case when h.r1 >= h.r2 then b.team1_id else b.team2_id end,
             round(greatest(h.r1, h.r2) / (h.r1 + h.r2), 4), 'historico-120d', least(now(), b.scheduled_at - interval '1 second'), null, 5
      from (select
        (1 + (select count(*) from matches o where o.winner_team_id = b.team1_id and o.scheduled_at between b.scheduled_at - interval '120 days' and b.scheduled_at - interval '1 hour'))::numeric
        / (2 + (select count(*) from matches o where b.team1_id in (o.team1_id, o.team2_id) and o.winner_team_id is not null and o.scheduled_at between b.scheduled_at - interval '120 days' and b.scheduled_at - interval '1 hour')) r1,
        (1 + (select count(*) from matches o where o.winner_team_id = b.team2_id and o.scheduled_at between b.scheduled_at - interval '120 days' and b.scheduled_at - interval '1 hour'))::numeric
        / (2 + (select count(*) from matches o where b.team2_id in (o.team1_id, o.team2_id) and o.winner_team_id is not null and o.scheduled_at between b.scheduled_at - interval '120 days' and b.scheduled_at - interval '1 hour')) r2) h
    ) x on true
    order by b.id, x.pri, x.at desc
  )
  insert into sevenx_bot_calls as c (match_id, mode, team_id, probability, source, called_at, market_price)
  select match_id, 'pre_match', team_id, prob, src, at, price from cand
  on conflict (match_id, mode) do update set team_id = excluded.team_id, probability = excluded.probability,
    source = excluded.source, called_at = excluded.called_at, market_price = excluded.market_price, updated_at = now()
  where c.outcome = 'pending' and excluded.called_at > c.called_at;
  get diagnostics n_pre = row_count;

  -- LIVE: primeiro palpite valido ao vivo.
  insert into sevenx_bot_calls (match_id, mode, team_id, probability, source, called_at, market_price)
  select distinct on (d.match_id) d.match_id, 'live', (d.details->'prediction'->>'teamId')::uuid,
         (d.details->'prediction'->>'probability')::numeric, 'runner:' || coalesce(d.details->>'model','?'),
         d.observed_at, nullif(d.details->'pricing'->>'ask','')::numeric
  from sevenx_bot_decisions d
  where d.mode = 'live' and jsonb_typeof(d.details->'prediction') = 'object' and d.observed_at > now() - interval '7 days'
  order by d.match_id, d.observed_at
  on conflict (match_id, mode) do nothing;
  get diagnostics n_live = row_count;

  -- FIX: primeiro sinal do indice em nivel suspeita/alta (lado A=team1, B=team2); sobe para alta se aparecer.
  insert into sevenx_bot_calls as c (match_id, mode, team_id, probability, source, called_at, fix_level)
  select distinct on (f.match_id) f.match_id, 'fix', case f.side when 'A' then m.team1_id else m.team2_id end,
         f.score / 100.0, 'fix:' || f.model_version, f.as_of, f.level
  from fix_snapshots f join matches m on m.id = f.match_id
  where f.level in ('suspeita','alta') and f.side is not null and f.as_of > now() - interval '7 days'
    and m.team1_id is not null and m.team2_id is not null
  order by f.match_id, (f.level = 'alta') desc, f.as_of
  on conflict (match_id, mode) do update set team_id = excluded.team_id, probability = excluded.probability,
    source = excluded.source, called_at = excluded.called_at, fix_level = excluded.fix_level, updated_at = now()
  where c.outcome = 'pending' and c.fix_level <> 'alta' and excluded.fix_level = 'alta';
  get diagnostics n_fix = row_count;

  update sevenx_bot_calls c set entered = true
  where not c.entered and exists (select 1 from sevenx_bot_decisions d
    where d.match_id = c.match_id and d.mode = c.mode and d.category = 'entrada_simulada');

  -- LIQUIDACAO + REVISAO
  with s as (
    select c.match_id, c.mode, m.winner_team_id w, m.status::text st,
      case when m.winner_team_id = m.team1_id then m.team1_score else m.team2_score end ws,
      case when m.winner_team_id = m.team1_id then m.team2_score else m.team1_score end ls,
      (c.team_id = m.winner_team_id) ok, c.probability p, c.market_price mp, c.entered,
      (select max(case level when 'alta' then 3 when 'suspeita' then 2 when 'atencao' then 1 else 0 end)
         from fix_snapshots f where f.match_id = c.match_id) fixmax,
      (select count(*) from sevenx_bot_decisions d where d.match_id = c.match_id and d.category like '%indisponivel%') gaps,
      (select count(*) from sevenx_bot_decisions d where d.match_id = c.match_id) rows_
    from sevenx_bot_calls c join matches m on m.id = c.match_id
    where c.outcome = 'pending' and (m.winner_team_id is not null or m.status::text in ('cancelled','canceled'))
  )
  update sevenx_bot_calls c set
    outcome = case when s.w is null then 'void' when s.ok then 'won' else 'lost' end,
    winner_team_id = s.w, settled_at = now(), updated_at = now(),
    review = jsonb_build_object(
      'placar', coalesce(s.ws::text,'?') || '-' || coalesce(s.ls::text,'?'),
      'prob', s.p, 'preco', s.mp, 'entrou', s.entered, 'fix_max', s.fixmax,
      'lacunas_telemetria', s.gaps, 'linhas_decisao', s.rows_,
      'motivos', to_jsonb(array_remove(array[
        case when s.w is null then 'partida cancelada/sem vencedor' end,
        case when s.ok and s.p >= 0.65 then 'favorito confirmado (modelo ' || round(s.p*100) || '%)' end,
        case when s.ok and s.p < 0.55 then 'acerto em jogo equilibrado (' || round(s.p*100) || '%)' end,
        case when not s.ok and s.p >= 0.65 then 'zebra: modelo dava ' || round(s.p*100) || '% e perdeu' end,
        case when not s.ok and s.p < 0.55 then 'erro em jogo equilibrado (moeda)' end,
        case when s.mp is not null and s.p is not null and s.p - s.mp >= 0.10 then 'modelo acima do mercado em ' || round((s.p-s.mp)*100) || ' pts' end,
        case when s.mp is not null and s.p is not null and s.mp - s.p >= 0.10 then 'mercado mais confiante que o modelo' end,
        case when s.ws is not null and s.ls is not null and s.ws - s.ls = 1 and s.ws >= 2 then 'serie apertada (' || s.ws || '-' || s.ls || ')' end,
        case when s.ws is not null and s.ls = 0 and s.ws >= 2 then 'vitoria sem perder mapa' end,
        case when s.fixmax >= 2 then 'indice fix chegou a ' || case s.fixmax when 3 then 'alta' else 'suspeita' end end,
        case when s.gaps > 0 then 'telemetria/modelo indisponivel em ' || s.gaps || ' leituras' end
      ], null)))
  from s where c.match_id = s.match_id and c.mode = s.mode;
  get diagnostics n_set = row_count;

  return jsonb_build_object('pre', n_pre, 'live', n_live, 'fix', n_fix, 'settled', n_set);
end $$;
revoke all on function native_7x.refresh_bot_calls() from public;

create or replace view native_7x.bot_calls_scoreboard as
select mode, count(*) filter (where outcome in ('won','lost')) decididos,
  count(*) filter (where outcome = 'won') acertos,
  round(100.0 * count(*) filter (where outcome = 'won') / nullif(count(*) filter (where outcome in ('won','lost')),0), 1) pct,
  count(*) filter (where outcome = 'pending') pendentes,
  count(*) filter (where entered) com_entrada
from public.sevenx_bot_calls group by mode;
