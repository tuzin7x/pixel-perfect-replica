<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Project rules
- UI copy is Brazilian Portuguese; dates are stored in UTC and shown in the user's profile timezone (`src/lib/format.ts`). Why: product requirement.
- Prediction math lives in `src/lib/engine/` as pure, tested functions, separate from UI; generative AI may only explain results, never produce probabilities. Why: probabilities must be verifiable.
- Odds never feed the model; manual odds live only in `odds_comparisons` and `predictions` rows are immutable and undeletable (DB trigger); outcome columns may be filled once. Why: odds independence and no retroactive edits.
- `matches.winner_team_id` is derived only by the `matches_derive_winner` DB trigger from a finished, format-consistent official score; app code never writes it. Why: one source of truth for results.
- PandaScore per-ID lookups use the list endpoint `/csgo/matches?filter[id]=...`; `/csgo/matches/{id}` is 403 on the current plan. Why: stale AO VIVO games otherwise never resolve.
- `tsconfig.json` keeps `noPropertyAccessFromIndexSignature: false`, matching CI. Why: identical type-check results in Lovable and GitHub.
- Data providers implement `CS2DataProvider` (`src/lib/providers/`) and run server-side only; every stored entity carries `source_id`, `source_url`, `fetched_at`, and cross-provider IDs go in `external_ids`. Why: provenance and no duplicates.
- Never seed or simulate competitive data; when a source is missing, show an explicit empty/pending state. `src/lib/implementation-status.ts` is the single list of done / pending / not-built features. Why: honesty requirement.
- Competitive tables: signed-in users read, admins (`has_role`) and service role write. The first account created becomes admin via the signup trigger. Why: sync jobs and admin panel own writes.
- Dashboard sections (soon / awaiting / live / verifying / upcoming) come only from `src/lib/schedule-board.ts`; a `postponed` row with a non-null `scheduled_at` and a fresh `fetched_at` is a PandaScore-confirmed reschedule (the normalizer nulls unannounced delays), anything else is "em verificação". Why: kickoff and live state are never inferred from the clock or from an open market.
- `.github/workflows/updates-feed.yml` runs on a schedule and skips when main changed in the last 30 minutes, never on push. Why: its auto-commits raced Lovable sync and caused conflicts.
- Every closed match card (fixture or Polymarket-only) renders through `PickCardBody` (`src/components/pick-card.tsx`) with the marker from `pickDisplay` (`src/lib/pick-display.ts`); odds, evidence and history live only in the detail view. Why: one consistent card where the pick dominates.
- Small-sample picks follow explicit cold-start tiers (`transparent-assessment.ts` for form, `engine/cold-start.ts` for Elo): below the full threshold only a directional lean is shown, never a percentage. Why: no arbitrary probabilities from thin data.
- A pick's evidence level (0–3 bars, `EvidenceBars`) comes only from the deterministic rubric in `src/lib/engine/evidence-level.ts`, whose input excludes odds; it measures evidence, never win probability, and 3 bars require a recorded model that passed a temporal holdout. Why: honest, testable confidence display.
- Forecast/pick integrity tolerates only a short forward kickoff drift for records made before the planned start (`kickoffDriftAccepted`); bigger or earlier moves stay unscored/void. Why: providers overwrite kickoff with the real start time.
- Whether a fixture shows its pre-game pick comes only from `pregamePickEligible` (`src/lib/schedule-board.ts`); the pick is computed with evidence frozen at kickoff, so status changes (rescheduled, awaiting start, verifying, live) label the card but never erase it, and the Painel keeps already-received picks across refetches (`src/lib/pick-memory.ts`). Why: valid picks must not vanish on status transitions.
- Official-result settlement (forecast resolution, bot_picks, catalog signals, pregame_opinions, stale "running" job timeout) goes only through `settleOfficialRecords` (`src/lib/settlement.server.ts`) using the pure rules in `src/lib/engine/settlement.ts`, called on every sync path (scheduled full/live and browser_live). Why: one idempotent reconciler; a postponement alone never voids or loses a pick.
- H2H counts use `headToHeadSeries` (`src/lib/engine/team-history.ts`, 24h embargo, feed dedup) or the engine's `insight.h2h`; H2H is context, never independent corroboration in the evidence rubric. Why: summary, tab and evidence bars must agree.
- Every Painel pre-game pick is recorded once per fixture in `pregame_opinions` by `recordPregameOpinions` (`src/lib/pregame-opinions.server.ts`, inside `settleOfficialRecords`) from T-24h until kickoff, using the same `computePregameInsights` as the Painel; a DB trigger stamps the server clock, rejects post-kickoff inserts and freezes everything but the fill-once outcome. Why: the Bot WinRate shows every pick ever shown, never retroactively.
- `assessPregame` picks a side whenever any real differentiating signal exists (model direction, results gap, H2H, dated ranking) as a 1-bar "leitura mínima" without percentage; it abstains only when both sides have no differentiating data. Why: user requires a pick for every game, without inventing data.
- User-facing release notes come only from the curated `src/lib/release-notes.json` (plus PRs with an explicit "## Notas de versão" section via `scripts/generate-updates.mjs`); never from commit messages, and "Publicado" only up to `publishedProof.publishedUntil`, verified against the live site. Why: Updates must show real, published changes in pt-BR.
- Per-fixture evidence coverage comes from `buildCoverageMatrix` (`src/lib/engine/evidence-coverage.ts`) on the as-of history; unconnected sources are reported missing, and versioned snapshots go to `pregame_analyses` (separate from the registered pick in `pregame_opinions`). Why: honest coverage and auditable re-analysis.
- A rating model replaces the Elo baseline only if `compareOnHoldout` (`src/lib/engine/model-lab.ts`) shows a positive 95% lower bound on an untouched >=200-series holdout. Why: no unvalidated model claims.
- FACEIT webhooks enter only via `src/routes/api/public/webhooks/faceit.ts` (custom-header token `FACEIT_WEBHOOK_TOKEN`, rules in `src/lib/faceit-webhook.ts`) and are stored in `faceit_webhook_events`, isolated from fixtures/picks/odds; links to matches only through `external_ids` (source faceit), finished results re-checked via the FACEIT API. Why: FACEIT does not sign deliveries and organizer events are not professional fixtures.
