-- Fictitious bankrolls: audit queries (bank manager review 2026-11-09).
-- Read-only. Every query must return 0 rows / 0 difference; anything else is a bug.
-- Run with any SQL client on the project DB (e.g. Lovable query_database).

-- 1. Derived balance: trigger formula vs the rows (start 50 + settled P&L - open stakes).
SELECT bank,
       50 + COALESCE(SUM(pnl) FILTER (WHERE outcome IS NOT NULL), 0) AS balance,
       COALESCE(SUM(stake) FILTER (WHERE outcome IS NULL), 0) AS in_play,
       50 + COALESCE(SUM(pnl) FILTER (WHERE outcome IS NOT NULL), 0)
          - COALESCE(SUM(stake) FILTER (WHERE outcome IS NULL), 0) AS available,
       COUNT(*) AS bets, COUNT(*) FILTER (WHERE outcome IS NULL) AS open_bets
FROM bank_bets GROUP BY bank ORDER BY bank;

-- 2. v2 rule violations (expected: 0 rows).
SELECT b.bank, b.id, b.recorded_at, p.entry_source, p.entry_ask_size, p.would_bet,
       b.stake, ROUND(p.entry_ask_size * p.entry_ask, 2) AS depth_usd,
       EXTRACT(EPOCH FROM b.recorded_at - p.entry_observed_at) / 60 AS entry_age_min
FROM bank_bets b JOIN value_bets_paper p ON p.id = b.paper_bet_id
WHERE b.bank LIKE '%-v2' AND (
      p.entry_source <> 'live_book' OR p.entry_ask_size IS NULL
   OR b.recorded_at - p.entry_observed_at > interval '30 minutes'
   OR b.stake > p.entry_ask_size * p.entry_ask + 0.005
   OR 1 / b.entry_ask < 1.5 - 1e-9
   OR (b.bank = 'agressiva-v2' AND b.stake < 10)
   OR (b.bank = 'controlada-v2' AND p.would_bet IS NOT TRUE));

-- 3. v1 banks are archived: no bet recorded after the archive (expected: 0 rows).
SELECT bank, id, recorded_at FROM bank_bets
WHERE bank LIKE '%-v1' AND recorded_at > '2026-11-09T10:05:00Z';

-- 4. Aggressive v2 exposure at each bet <= 50% of the balance (expected: 0 rows).
WITH ordered AS (
  SELECT b.*, (SELECT 50 + COALESCE(SUM(x.pnl) FILTER (WHERE x.outcome IS NOT NULL AND x.settled_at < b.recorded_at), 0)
                 FROM bank_bets x WHERE x.bank = b.bank) AS bal_at,
              (SELECT COALESCE(SUM(x.stake), 0) FROM bank_bets x WHERE x.bank = b.bank AND x.recorded_at < b.recorded_at
                 AND (x.settled_at IS NULL OR x.settled_at >= b.recorded_at)) AS open_at
  FROM bank_bets b WHERE b.bank = 'agressiva-v2')
SELECT id, recorded_at, stake, open_at, bal_at FROM ordered WHERE open_at + stake > 0.5 * bal_at + 0.005;

-- 5. Controlled v2 daily cap: stake per UTC kickoff day <= 6% of the balance (expected: 0 rows).
SELECT (m.scheduled_at AT TIME ZONE 'UTC')::date AS day, SUM(b.stake) AS staked
FROM bank_bets b JOIN matches m ON m.id = b.match_id
WHERE b.bank = 'controlada-v2'
GROUP BY 1 HAVING SUM(b.stake) > 0.06 * (50 + (SELECT COALESCE(SUM(pnl), 0) FROM bank_bets WHERE bank = 'controlada-v2' AND outcome IS NOT NULL)) + 0.005;

-- 6. Settled P&L = stake x (1/ask - 1) when won, -stake when lost, 0 when void (expected: 0 rows).
SELECT id, outcome, stake, entry_ask, pnl FROM bank_bets
WHERE outcome IS NOT NULL AND ABS(pnl - CASE outcome WHEN 'won' THEN FLOOR(stake * (1 / entry_ask - 1) * 100) / 100
                                               WHEN 'lost' THEN -stake ELSE 0 END) > 0.011;
