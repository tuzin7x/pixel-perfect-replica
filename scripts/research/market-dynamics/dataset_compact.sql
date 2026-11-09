with m as (
  select id, scheduled_at k, winner_team_id w, format from matches where status='finished' and winner_team_id is not null and scheduled_at < '2026-11-09 13:05:00+00'
), t as (
  select t.match_id, t.observed_at o, t.scheduled_at s, t.team1_id t1, t.team1_ask a1, t.team1_bid b1, t.team2_ask a2, t.team2_bid b2, t.tradeable tr,
    (t.team1_bid>0 and t.team1_ask<1 and t.team1_bid<=t.team1_ask and t.team1_ask-t.team1_bid<=0.10 and
     t.team2_bid>0 and t.team2_ask<1 and t.team2_bid<=t.team2_ask and t.team2_ask-t.team2_bid<=0.10) v, m.k, m.w
  from polymarket_odds_ticks t join m on m.id=t.match_id where t.observed_at < m.k
), c60 as (
  select distinct on (match_id) match_id, o, t1, a1,b1,a2,b2 from t where v and o >= k - interval '60 minutes' order by match_id, o desc
), c6 as (
  select distinct on (match_id) match_id, o, t1, a1,b1,a2,b2 from t where v and o >= k - interval '6 hours' order by match_id, o desc
), sn as (
  select distinct on (s.match_id) s.match_id, s.observed_at o, s.team1_id t1, s.team1_ask a1, s.team1_bid b1, s.team2_ask a2, s.team2_bid b2
  from market_kickoff_snapshots s join m on m.id=s.match_id
  where s.observed_at < m.k and s.observed_at >= m.k - interval '6 hours'
    and s.team1_bid>0 and s.team1_ask<1 and s.team1_bid<=s.team1_ask and s.team1_ask-s.team1_bid<=0.10
    and s.team2_bid>0 and s.team2_ask<1 and s.team2_bid<=s.team2_ask and s.team2_ask-s.team2_bid<=0.10
  order by s.match_id, s.observed_at desc
), anc as (
  select distinct on (match_id, h) match_id, h, o, t1, a1,b1,a2,b2 from t cross join (values (24),(12),(6)) hh(h)
  where v and t.s - t.o <= make_interval(hours => h) and t.s - t.o >= make_interval(hours => h-1)
  order by match_id, h, o asc
), mk as (
  select a.match_id, min(t.a1) filter (where t.t1=a.t1) mina1_same, min(t.a2) filter (where t.t1=a.t1) mina2_same,
         min(t.a2) filter (where t.t1<>a.t1) mina1_sw, min(t.a1) filter (where t.t1<>a.t1) mina2_sw
  from anc a join c60 c on c.match_id=a.match_id join t on t.match_id=a.match_id and t.o > a.o and t.o <= c.o
  where a.h=24 group by a.match_id
), liq as (
  select match_id, avg(case when tr then 0 else 1 end) nontr24, count(*) n24 from t where o >= k - interval '24 hours' group by match_id
)
, q as (
select m.id, extract(epoch from m.k)::bigint k, m.format f,
  c60.t1=m.w as c60y, extract(epoch from c60.o)::bigint c60o, c60.a1 c60a1, c60.b1 c60b1, c60.a2 c60a2, c60.b2 c60b2,
  c6.t1=m.w as c6y, extract(epoch from c6.o)::bigint c6o, c6.a1 c6a1, c6.b1 c6b1, c6.a2 c6a2, c6.b2 c6b2,
  sn.t1=m.w as sny, extract(epoch from sn.o)::bigint sno, sn.a1 sna1, sn.b1 snb1, sn.a2 sna2, sn.b2 snb2,
  (c60.t1 = a24.t1) a24same, extract(epoch from a24.o)::bigint a24o, a24.a1 a24a1, a24.b1 a24b1, a24.a2 a24a2, a24.b2 a24b2,
  (c60.t1 = a12.t1) a12same, extract(epoch from a12.o)::bigint a12o, a12.a1 a12a1, a12.b1 a12b1, a12.a2 a12a2, a12.b2 a12b2,
  (c60.t1 = a6.t1) a6same, extract(epoch from a6.o)::bigint a6o, a6.a1 a6a1, a6.b1 a6b1, a6.a2 a6a2, a6.b2 a6b2,
  a24.t1=m.w as a24y,
  case when mk.mina1_same is null and mk.mina1_sw is null then null else least(coalesce(mk.mina1_same,9), coalesce(mk.mina1_sw,9)) end mk1,
  case when mk.mina2_same is null and mk.mina2_sw is null then null else least(coalesce(mk.mina2_same,9), coalesce(mk.mina2_sw,9)) end mk2,
  liq.nontr24, liq.n24
from m left join c60 on c60.match_id=m.id left join c6 on c6.match_id=m.id left join sn on sn.match_id=m.id
left join anc a24 on a24.match_id=m.id and a24.h=24 left join anc a12 on a12.match_id=m.id and a12.h=12 left join anc a6 on a6.match_id=m.id and a6.h=6
left join mk on mk.match_id=m.id left join liq on liq.match_id=m.id
where c6.match_id is not null or sn.match_id is not null
order by m.k
)
select string_agg(q::text, E'\n' order by k) r from q  -- md5 = ea7a75eccdf29c333c31ae7734d2f74d, 105 linhas