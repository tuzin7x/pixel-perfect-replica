-- Book depth in the Polymarket odds series (bettor review 2026-11-09): shares at the best ask
-- and accumulated up to ask + 1 c and ask + 2 c (all ask levels, best one included), so the
-- liquidity a stake would really take can be measured. Evaluation only, never a model input.
-- Nullable: older ticks have no depth. The 0034 guard (insert-only, pre-kickoff) accepts the
-- new columns unchanged: it checks only observed_at and blocks every UPDATE/DELETE.
ALTER TABLE public.polymarket_odds_ticks
  ADD COLUMN IF NOT EXISTS team1_ask_size numeric CHECK (team1_ask_size IS NULL OR team1_ask_size >= 0),
  ADD COLUMN IF NOT EXISTS team2_ask_size numeric CHECK (team2_ask_size IS NULL OR team2_ask_size >= 0),
  ADD COLUMN IF NOT EXISTS team1_depth_1c numeric CHECK (team1_depth_1c IS NULL OR team1_depth_1c >= 0),
  ADD COLUMN IF NOT EXISTS team2_depth_1c numeric CHECK (team2_depth_1c IS NULL OR team2_depth_1c >= 0),
  ADD COLUMN IF NOT EXISTS team1_depth_2c numeric CHECK (team1_depth_2c IS NULL OR team1_depth_2c >= 0),
  ADD COLUMN IF NOT EXISTS team2_depth_2c numeric CHECK (team2_depth_2c IS NULL OR team2_depth_2c >= 0);
