## Engine rules
- A pick's evidence level (0–3 bars, `EvidenceBars`) comes only from the deterministic rubric in `evidence-level.ts`, whose input excludes odds; it measures evidence, never win probability, and 3 bars require a recorded model that passed a temporal holdout. Why: honest, testable confidence display.
- H2H counts use `headToHeadSeries` (`team-history.ts`, 24h embargo, feed dedup) or the engine's `insight.h2h`; H2H is context, never independent corroboration in the evidence rubric. Why: summary, tab and evidence bars must agree.
- A rating model replaces the Elo baseline only if `compareOnHoldout` (`model-lab.ts`) shows a positive 95% lower bound on an untouched >=200-series holdout. Why: no unvalidated model claims.
