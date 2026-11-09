-- Replay: every settled official pick (won/lost) with a tradeable Polymarket book
-- near recording time (entry, |dt|<=30min, before kickoff) and a closing book
-- (last tradeable tick/snapshot before real start, <=30 min before it).
with ops as (
  select o.id, o.match_id, o.basis, o.outcome, o.recorded_at, o.picked_team_id, o.team1_id, o.team2_id,
         case when o.picked_team_id=o.team1_id then (o.inputs->>'probability1')::numeric
              else 1-(o.inputs->>'probability1')::numeric end p,
         (o.picked_team_id=o.team1_id) is1, m.scheduled_at kick, m.format
  from pregame_opinions o join matches m on m.id=o.match_id
  where o.kind='recorded_model' and o.basis in ('model','moderate','consensus','ml','ensemble')
    and o.outcome in ('won','lost') and m.team1_id=o.team1_id and m.team2_id=o.team2_id
), books as (
  select match_id, observed_at, team1_id, team1_ask a1, team1_bid b1, team2_ask a2, team2_bid b2, 'tick' src
  from polymarket_odds_ticks where tradeable
  union all
  select match_id, observed_at, team1_id, team1_ask, team1_bid, team2_ask, team2_bid, 'snap'
  from market_kickoff_snapshots where tradeable
)
select o.id, o.basis, o.format, o.outcome, o.recorded_at, o.kick, round(o.p,4) p,
  e.observed_at e_at, e.src e_src,
  case when o.is1 = (e.team1_id=o.team1_id) then e.a1 else e.a2 end e_ask,
  case when o.is1 = (e.team1_id=o.team1_id) then e.b1 else e.b2 end e_bid,
  case when o.is1 = (e.team1_id=o.team1_id) then e.a2 else e.a1 end e_oask,
  case when o.is1 = (e.team1_id=o.team1_id) then e.b2 else e.b1 end e_obid,
  c.observed_at c_at, c.src c_src,
  case when o.is1 = (c.team1_id=o.team1_id) then c.a1 else c.a2 end c_ask,
  case when o.is1 = (c.team1_id=o.team1_id) then c.b1 else c.b2 end c_bid,
  case when o.is1 = (c.team1_id=o.team1_id) then c.a2 else c.a1 end c_oask,
  case when o.is1 = (c.team1_id=o.team1_id) then c.b2 else c.b1 end c_obid
from ops o
left join lateral (select * from books b where b.match_id=o.match_id and b.observed_at < o.kick
   and abs(extract(epoch from b.observed_at - o.recorded_at)) <= 1800
   order by abs(extract(epoch from b.observed_at - o.recorded_at)) limit 1) e on true
left join lateral (select * from books b where b.match_id=o.match_id and b.observed_at < o.kick
   and o.kick - b.observed_at <= interval '30 minutes'
   order by b.observed_at desc limit 1) c on true
order by o.kick
