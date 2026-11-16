-- Item 10 da fila, repetição em dado novo (pré-registro no diário 2026-11-16 ~12h45 UTC). SOMENTE LEITURA.
-- É o DATASET_SQL de scripts/research/fatigue-market-study.ts sem mudança nenhuma, mais UMA linha no CTE fx:
-- só jogos com início depois de 2026-11-09T09:06:59Z, o último jogo do conjunto de 09/11.
with fx as (
  select m.id, m.team1_id, m.team2_id, m.scheduled_at k, m.format::text f,
         case when m.winner_team_id = m.team1_id then 1 when m.winner_team_id = m.team2_id then 0 end y
  from matches m where m.status = 'finished' and m.winner_team_id is not null and m.format::text in ('BO1','BO3','BO5')
    and m.scheduled_at > timestamptz '2026-11-09 09:06:59+00'),
obs as (
  select t.match_id, t.observed_at, t.scheduled_at rs, 'tick' src, t.tradeable, t.team1_id, t.team2_id, t.team1_ask, t.team1_bid, t.team2_ask, t.team2_bid from polymarket_odds_ticks t
  union all
  select s.match_id, s.observed_at, s.scheduled_at, 'snap', s.tradeable, s.team1_id, s.team2_id, s.team1_ask, s.team1_bid, s.team2_ask, s.team2_bid from market_kickoff_snapshots s),
oriented as (
  select o.match_id, o.observed_at, o.src, fx.k,
    case when o.team1_id = fx.team1_id then o.team1_ask else o.team2_ask end a1,
    case when o.team1_id = fx.team1_id then o.team1_bid else o.team2_bid end b1,
    case when o.team1_id = fx.team1_id then o.team2_ask else o.team1_ask end a2,
    case when o.team1_id = fx.team1_id then o.team2_bid else o.team1_bid end b2
  from obs o join fx on fx.id = o.match_id
  where o.tradeable
    and ((o.team1_id = fx.team1_id and o.team2_id = fx.team2_id) or (o.team1_id = fx.team2_id and o.team2_id = fx.team1_id))
    and o.observed_at < least(fx.k, o.rs) and o.observed_at >= fx.k - interval '6 hours'),
closing as (
  select distinct on (match_id) * from oriented
  where a1 is not null and b1 is not null and a2 is not null and b2 is not null
    and b1 > 0 and a1 < 1 and b1 <= a1 and a1 - b1 <= 0.10
    and b2 > 0 and a2 < 1 and b2 <= a2 and a2 - b2 <= 0.10
  order by match_id, observed_at desc, src),
r as (
  select fx.id, fx.k, fx.f, fx.y, c.src, round(extract(epoch from (fx.k - c.observed_at)) / 60)::int lead, c.a1, c.b1, c.a2, c.b2,
    (select round((extract(epoch from (fx.k - max(m2.scheduled_at))) / 3600)::numeric, 2) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team1_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '336 hours') h1,
    (select round((extract(epoch from (fx.k - max(m2.scheduled_at))) / 3600)::numeric, 2) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team2_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '336 hours') h2,
    (select count(*) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team1_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '48 hours') n1,
    (select count(*) from matches m2 where m2.id <> fx.id and m2.status = 'finished' and fx.team2_id in (m2.team1_id, m2.team2_id) and m2.scheduled_at < fx.k and m2.scheduled_at >= fx.k - interval '48 hours') n2
  from fx join closing c on c.match_id = fx.id),
t as (select count(*) n, string_agg('["' || id || '","' || to_char(k at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '","' || f || '",' || y || ',"' || src || '",' || lead || ',' || a1::float8 || ',' || b1::float8 || ',' || a2::float8 || ',' || b2::float8 || ',' || coalesce(h1::text, 'null') || ',' || coalesce(h2::text, 'null') || ',' || n1 || ',' || n2 || ']', E',\n' order by k, id) txt from r)
select n, md5(txt) h, length(txt) len, txt from t
