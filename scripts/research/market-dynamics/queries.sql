-- Q1 bancas hoje
select bank, count(*) n, count(*) filter (where outcome is null) open, sum(stake) filter (where outcome is null) open_stake, sum(pnl) pnl from bank_bets group by bank;
-- Q2 replay entrada no 1o livro executável (spread<=0,10) após o registro do palpite, fechamento = último tick <=30 min antes do início
with ops as (
  select o.id, o.match_id, o.outcome, o.recorded_at, o.team1_id,
         case when o.picked_team_id=o.team1_id then (o.inputs->>'probability1')::numeric else 1-(o.inputs->>'probability1')::numeric end p,
         (o.picked_team_id=o.team1_id) is1, m.scheduled_at kick
  from pregame_opinions o join matches m on m.id=o.match_id
  where o.kind='recorded_model' and o.basis in ('model','moderate','consensus','ml','ensemble')
    and o.outcome in ('won','lost') and m.team1_id=o.team1_id and m.team2_id=o.team2_id
), books as (select match_id, observed_at, team1_id, team1_ask a1, team1_bid b1, team2_ask a2, team2_bid b2 from polymarket_odds_ticks where tradeable and team1_ask-team1_bid<=0.10
), j as (
 select o.*, (o.outcome='won')::int y, e.observed_at e_at, c.observed_at c_at,
  case when o.is1=(e.team1_id=o.team1_id) then e.a1 else e.a2 end ea, case when o.is1=(e.team1_id=o.team1_id) then e.b1 else e.b2 end eb,
  case when o.is1=(c.team1_id=o.team1_id) then c.a1 else c.a2 end ca, case when o.is1=(c.team1_id=o.team1_id) then c.b1 else c.b2 end cb
 from ops o
 join lateral (select * from books b where b.match_id=o.match_id and b.observed_at>=o.recorded_at and b.observed_at<o.kick order by b.observed_at limit 1) e on true
 join lateral (select * from books b where b.match_id=o.match_id and b.observed_at<o.kick and o.kick-b.observed_at<=interval '30 minutes' order by b.observed_at desc limit 1) c on true
), k as (select *, (ea+eb)/2 em, (ca+cb)/2 cm from j where c_at>e_at)
select count(*) n, sum(y) hits, sum(cm) exp_hits_close, avg(cm/em-1) clv_mid, avg(cm/ea-1) clv_ask,
 avg(case when y=1 then 1/ea-1 else -1 end) roi_ask, avg(case when y=1 then 1/em-1 else -1 end) roi_mid, avg((ea-em)/ea) halfspread_cost from k;
-- Q3 spread e movimento por horizonte; Q4 calibração do fechamento; Q5 proxy maker (ver relatório)
-- Q3 spread e movimento até o fechamento por horizonte (jogos encerrados/ao vivo)
with t as (select t.match_id, t.observed_at, extract(epoch from m.scheduled_at - t.observed_at)/3600 h, t.team1_ask a1, t.team1_bid b1, t.tradeable
 from polymarket_odds_ticks t join matches m on m.id=t.match_id where m.status in ('finished','live') and t.observed_at < m.scheduled_at and t.team1_id=m.team1_id),
c as (select distinct on (match_id) match_id, (a1+b1)/2 cm from t where tradeable and a1-b1<=0.10 and h<=0.5 order by match_id, observed_at desc)
select case when h<0.5 then 'a <0.5h' when h<2 then 'b 0.5-2h' when h<6 then 'c 2-6h' when h<12 then 'd 6-12h' when h<24 then 'e 12-24h' else 'f 24-48h' end bucket,
 count(*), avg(t.tradeable::int), avg(a1-b1) filter (where tradeable), sqrt(avg(power((a1+b1)/2 - c.cm,2)) filter (where tradeable and a1-b1<=0.10))
from t left join c using (match_id) group by 1 order by 1;
-- Q5 proxy maker: 1o livro com 0,02<=spread<=0,10 a >=2h do início, ordem limite em bid+0,01, "preenchida" se algum tick posterior tem ask<=limite
with m as (select id, scheduled_at kick, team1_id, team2_id, winner_team_id from matches where status='finished' and winner_team_id is not null),
t as (select t.match_id, t.observed_at, m.kick, s.side, case when s.side=1 then t.team1_ask else t.team2_ask end a, case when s.side=1 then t.team1_bid else t.team2_bid end b,
        t.tradeable, (case when s.side=1 then m.team1_id else m.team2_id end = m.winner_team_id)::int y
      from polymarket_odds_ticks t join m on m.id=t.match_id cross join (values (1),(2)) s(side) where t.observed_at<m.kick and t.team1_id=m.team1_id),
e as (select distinct on (match_id, side) * from t where tradeable and a-b<=0.10 and a-b>=0.02 and kick-observed_at>=interval '2 hours' order by match_id, side, observed_at),
c as (select distinct on (match_id, side) match_id, side, (a+b)/2 cm from t where tradeable and a-b<=0.10 and kick-observed_at<=interval '30 minutes' order by match_id, side, observed_at desc),
x as (select e.*, c.cm, e.b+0.01 lim, exists(select 1 from t t2 where t2.match_id=e.match_id and t2.side=e.side and t2.observed_at>e.observed_at and t2.a<=e.b+0.01) filled from e join c using (match_id, side))
select count(*), avg(cm/a-1) taker_clv, avg(filled::int) fill_rate, avg(cm/lim-1) filter (where filled) maker_clv_filled, avg(cm/lim-1) filter (where not filled) clv_unfilled from x;
