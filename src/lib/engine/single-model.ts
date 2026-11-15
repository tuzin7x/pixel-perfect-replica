/**
 * Policy p12 (owner decision 2026-11-15, pre-registered in docs/agents/diario-decisoes.md): ONE bot, ONE model.
 * Every pick (validated >= 58 %, moderate >= 60 %, the p11 lean of tiers S/1/2/3 with a price) comes only from
 * the champion Elo `elo-series-v1/k24`. No other model chooses, gates or replaces a pick: the ML (>= 60 %),
 * ensemble (>= 65 %) and consensus (Elo + V6) tiers, the agreement gate (ensemble) and the lean fallbacks
 * (ensemble, ML, recent form) are off. The other models are switched off too (owner: "desligar todos"): no new
 * research-shadow forecasts, no V5 challenger, no ML schedule or backup dispatch. Their code and every recorded
 * row stay, so turning one back on is a new pre-registered policy with a new version (R23), never a silent flip.
 * Measured before the decision (shadow_forecasts, settled since 2026-11-06, ~270 fixtures): no model beat the
 * Elo with significance (V6 Brier -0.009, se 0.0075; ensemble -0.007, se 0.005), and the champion is the one that
 * passed the replacement rule; the Elo-validated picks had the best record (19 of 26).
 */
export const SINGLE_MODEL = true;
/** The one model behind every pick (the champion of `shadow_forecasts`). */
export const PICK_MODEL = "elo-series-v1/k24";
