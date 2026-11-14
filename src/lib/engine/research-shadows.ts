/**
 * Research shadows of the owner's runner (R27): recorded through `/api/cron/ml` action
 * `research_forecasts` under fixed names, never registered ML versions. They are never a pick, a gate,
 * a vote or a member display (admin research tables only); promotion is the owner's decision.
 * - `lgbm-players-v1` and its paired `/base` (pre-registered 2026-11-11);
 * - the two Contextual/Critical/Final variants that passed their pre-registered test (re-audit item 20,
 *   2026-11-14; `ml/cs2ml/contextual.py` `LIVE`, docs/research/contextual-critic-preregistro.md).
 * Pure, shared by the writer (allow-list) and the readers that must skip them.
 */
export const RESEARCH_SHADOW_VERSIONS = ["lgbm-players-v1", "lgbm-players-v1/base",
  "contextual-critic-v1/context-l0.3", "contextual-critic-v1/both-l100"] as const;

/** True for any research-shadow name (also a future name of the same two families). */
export const isResearchShadow = (version: string): boolean => /^(lgbm-players-v1|contextual-critic-v1)(\/|$)/.test(version);
