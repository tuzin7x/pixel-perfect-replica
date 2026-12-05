create or replace function public.sevenx_team_odd_profiles()
returns jsonb
language sql
stable
security definer
set search_path = public, native_7x
as $$
with base as (
  select distinct on (b.match_id)
    b.match_id, m.scheduled_at, coalesce(t_tour.name, b.event_title, '') as tour,
    m.team1_id, t1.name as team1_name, m.team2_id, t2.name as team2_name,
    coalesce(m.team1_score, 0) as s1, coalesce(m.team2_score, 0) as s2,
    m.winner_team_id, b.side_team_id, coalesce(b.closing_ask, b.odd_ask) as eval_ask
  from native_7x.bot_memory b
  join public.matches m on m.id = b.match_id
  join public.teams t1 on t1.id = m.team1_id
  join public.teams t2 on t2.id = m.team2_id
  left join public.tournaments t_tour on t_tour.id = m.tournament_id
  where b.phase = 'pre_match' and b.market_type = 'moneyline'
    and m.status = 'finished' and m.winner_team_id is not null
    and coalesce(m.scheduled_at, b.observed_at) >= '2026-12-04T00:00:00Z'::timestamptz
    and coalesce(b.closing_ask, b.odd_ask) > 0.01 and coalesce(b.closing_ask, b.odd_ask) < 0.99
  order by b.match_id, b.observed_at desc
),
sides as (
  select match_id, scheduled_at, tour, team1_id as team_id, team1_name as team_name, team2_name as opp,
    case when side_team_id = team1_id then eval_ask else (1.0 - eval_ask) end as prob,
    (winner_team_id = team1_id) as won, (s1::text || '–' || s2::text) as score,
    (s2 > 0) as dropped_map, ((s1 + s2) >= 2 and greatest(s1, s2) = 2) as is_bo3
  from base
  union all
  select match_id, scheduled_at, tour, team2_id as team_id, team2_name as team_name, team1_name as opp,
    case when side_team_id = team2_id then eval_ask else (1.0 - eval_ask) end as prob,
    (winner_team_id = team2_id) as won, (s2::text || '–' || s1::text) as score,
    (s1 > 0) as dropped_map, ((s1 + s2) >= 2 and greatest(s1, s2) = 2) as is_bo3
  from base
),
bucketed as (
  select *, round((1.0 / greatest(0.02, least(0.98, prob)))::numeric, 2) as dec_odd,
    case
      when (1.0 / greatest(0.02, least(0.98, prob))) <= 1.20 then 'sf'
      when (1.0 / greatest(0.02, least(0.98, prob))) < 1.70 then 'fav'
      when (1.0 / greatest(0.02, least(0.98, prob))) < 2.00 then 'cf'
      when (1.0 / greatest(0.02, least(0.98, prob))) < 3.00 then 'ud'
      else 'sud'
    end as bucket
  from sides
),
agg as (
  select lower(b.team_name) as key_low, max(b.team_name) as team_name,
    count(*)::int as total_games,
    count(*) filter (where bucket = 'sf' and won)::int as sf_w, count(*) filter (where bucket = 'sf' and not won)::int as sf_l,
    count(*) filter (where bucket = 'fav' and won)::int as fav_w, count(*) filter (where bucket = 'fav' and not won)::int as fav_l,
    count(*) filter (where bucket = 'cf' and won)::int as cf_w, count(*) filter (where bucket = 'cf' and not won)::int as cf_l,
    count(*) filter (where bucket = 'ud' and won)::int as ud_w, count(*) filter (where bucket = 'ud' and not won)::int as ud_l,
    count(*) filter (where bucket = 'sud' and won)::int as sud_w, count(*) filter (where bucket = 'sud' and not won)::int as sud_l,
    round(sum((case when won then 1.0 else 0.0 end) - prob)::numeric, 2) as perf_vs_odd,
    count(*) filter (where bucket in ('sf','fav') and is_bo3)::int as fav_bo3_n,
    case when count(*) filter (where bucket in ('sf','fav') and is_bo3) > 0
      then round((count(*) filter (where bucket in ('sf','fav') and is_bo3 and dropped_map)::numeric
        / count(*) filter (where bucket in ('sf','fav') and is_bo3)), 3) else null end as fav_drop_pct,
    coalesce(jsonb_agg(jsonb_build_object('at', b.scheduled_at, 'opp', b.opp, 'tour', b.tour,
      'odd', b.dec_odd, 'bucket', b.bucket, 'score', b.score, 'won', b.won) order by b.scheduled_at desc), '[]'::jsonb) as matches
  from bucketed b group by lower(b.team_name)
),
vrs as (
  select distinct on (lower(coalesce(t.name, r.name))) lower(coalesce(t.name, r.name)) as key_low, coalesce(t.name, r.name) as vrs_name, r."position" as vrs_rank
  from native_7x.cito_team_rank c cross join lateral jsonb_to_recordset(c.roster) r(name text,"position" integer,cito_id text) left join public.external_ids e on e.source_id='cito' and e.entity_type='team' and e.external_id=r.cito_id left join public.teams t on t.id=e.entity_id order by lower(coalesce(t.name, r.name)), r."position" asc
),
logos as (
  select distinct on (lower(t.name)) lower(t.name) as key_low, t.name as pretty_name, a.file_name as logo_file
  from public.teams t join native_7x.cito_team_art a on a.team_id = t.id
  where a.file_name is not null order by lower(t.name)
),
merged as (
  select
    coalesce(l.pretty_name, a.team_name, v.vrs_name) as team_name,
    v.vrs_rank,
    l.logo_file,
    coalesce(a.total_games, 0) as total_games,
    coalesce(a.sf_w, 0) as sf_w, coalesce(a.sf_l, 0) as sf_l,
    coalesce(a.fav_w, 0) as fav_w, coalesce(a.fav_l, 0) as fav_l,
    coalesce(a.cf_w, 0) as cf_w, coalesce(a.cf_l, 0) as cf_l,
    coalesce(a.ud_w, 0) as ud_w, coalesce(a.ud_l, 0) as ud_l,
    coalesce(a.sud_w, 0) as sud_w, coalesce(a.sud_l, 0) as sud_l,
    coalesce(a.perf_vs_odd, 0) as perf_vs_odd,
    coalesce(a.fav_bo3_n, 0) as fav_bo3_n,
    a.fav_drop_pct,
    coalesce(a.matches, '[]'::jsonb) as matches
  from vrs v
  full outer join agg a on a.key_low = v.key_low
  left join logos l on l.key_low = coalesce(v.key_low, a.key_low)
)
select coalesce(jsonb_agg(to_jsonb(m) order by coalesce(m.vrs_rank, 9999), m.total_games desc, m.team_name), '[]'::jsonb)
from merged m;
$$;
grant execute on function public.sevenx_team_odd_profiles() to authenticated;
notify pgrst, 'reload schema';
