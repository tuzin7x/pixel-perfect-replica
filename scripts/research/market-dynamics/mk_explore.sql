-- Exploratorio (pos-hoc): menor ask futuro por lado apos a ancora T-12h/T-6h ate o fechamento60, orientado ao tick da ancora. Saida = mk_explore.txt
with m as (select id, scheduled_at k, winner_team_id w from matches where status='finished' and winner_team_id is not null and scheduled_at < '2026-11-09 13:05:00+00'),
t as (select t.match_id, t.observed_at o, t.scheduled_at s, t.team1_id t1, t.team1_ask a1, t.team1_bid b1, t.team2_ask a2, t.team2_bid b2,
 (t.team1_bid>0 and t.team1_ask<1 and t.team1_bid<=t.team1_ask and t.team1_ask-t.team1_bid<=0.10 and t.team2_bid>0 and t.team2_ask<1 and t.team2_bid<=t.team2_ask and t.team2_ask-t.team2_bid<=0.10) v, m.k from polymarket_odds_ticks t join m on m.id=t.match_id where t.observed_at<m.k),
c60 as (select distinct on (match_id) match_id, o from t where v and o >= k - interval '60 minutes' order by match_id, o desc),
anc as (select distinct on (match_id, h) match_id, h, o, t1 from t cross join (values (12),(6)) hh(h) where v and t.s - t.o <= make_interval(hours => h) and t.s - t.o >= make_interval(hours => h-1) order by match_id, h, o asc)
select string_agg(concat_ws(',', a.match_id, a.h, min1, min2), ';' order by a.match_id, a.h) r from (
select a.match_id, a.h, min(case when t.t1=a.t1 then t.a1 else t.a2 end) min1, min(case when t.t1=a.t1 then t.a2 else t.a1 end) min2
from anc a join c60 c on c.match_id=a.match_id join t on t.match_id=a.match_id and t.o > a.o and t.o <= c.o group by a.match_id, a.h) a;
