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
Short binding rules. The full text, history and reason of each one is in `docs/regras/regras-detalhadas.md`, section `### Rnn` (same number as below); it applies as if written here. **Before changing an area, read its section** (`grep -n '^### R' docs/regras/regras-detalhadas.md`). A new or changed rule goes there, plus one short line here.

- **R00 REGRA SUPREMA (dona):** zero custo adicional. Never hire, upgrade a plan, use a paid tool, bypass a service limit or add an unnecessary dependency without the owner's authorisation. Mission: beat the closing price (net CLV and ROI, proven out of sample) with free sources before buying CitoAPI Pro; implement only what improves the project in a measured way (tests + benchmarks). Destructive/irreversible removals and critical production changes need the owner's approval; data, history, ledgers and security are preserved. No artificial 10/10: evaluations follow `docs/agents/rubrica-avaliacao.md`.
- **Economia de tokens (dona, 2026-11-10):** the owner's Claude plan is limited. Work inline; no agent fleets or workflows unless the owner asks; at most one subagent at a time and only when the task does not fit the context. Never read `docs/agents/diario-decisoes.md` or `docs/regras/regras-detalhadas.md` whole: grep the section you need. Rubric checks run by script (`scripts/rubrica/`), not by an evaluator agent. Batch changes into few PRs (each CI run spends GitHub Actions minutes). Short answers in pt-BR.
- **Lovable (dona, 2026-11-13):** agents never send messages to the Lovable agent (`send_message`, `create_project`, remix or anything that spends Lovable credits). Lovable is used only to publish (`deploy_project`) and for read-only checks (`list_edits`, `get_project`, `query_database` SELECT, reviewed migrations).
- **GitHub Actions budget:** the repository is private (2 000 free minutes/month, spent on 2026-11-09). Do not add scheduled workflows or push triggers; HTTP-only jobs belong in the managed scheduler (`/api/public/jobs/*`), Actions only for what needs a runner (ML in Python, ledger anchor, CI).
- R01 `src/lib/engine/` and `src/lib/polymarket/` have their own `AGENTS.md`; read it before changing files there.
- R02 UI copy is Brazilian Portuguese; dates stored in UTC, shown in the profile timezone (`src/lib/format.ts`).
- R03 Prediction math = pure tested functions in `src/lib/engine/`; generative AI only explains, never produces probabilities.
- R04 Odds never feed the pick models; `predictions` rows are immutable (DB trigger); odds live only in evaluation tables. Owner decision 2026-11-11: the market price MAY feed the bot through a market-anchored model (`ml/cs2ml/market.py`); it reaches production picks only after its pre-registered out-of-sample test passes, with a new `policyVersion`.
- R05 `matches.winner_team_id` is written only by the `matches_derive_winner` trigger.
- R06 PandaScore per-ID lookups use the list endpoint (`?filter[id]=`).
- R07 `tsconfig.json` keeps `noPropertyAccessFromIndexSignature: false`.
- R08 Providers run server-side only; every stored entity carries `source_id`, `source_url`, `fetched_at` (`provenance-schema.test.ts`, `writeWithNewColumns`).
- R09 Liquipedia: official MediaWiki API only, shared DB request gate (>= 2 s), at most 4 requests per run, never HTML; append-only, CC BY-SA; display only, never a model input; tournament links need the same edition number (`pickTournamentTitle`, `linkStillValid`). One-time map-history backfill to Aug 2024 (`liquipedia-backfill.server.ts`, migration 0174): same gate and 4-request limit, own queue, never overwrites a stored row.
- R10 Never seed or simulate competitive data; missing source = explicit empty state; `src/lib/implementation-status.ts` is the one status list.
- R11 Least privilege: signed-in users read (RLS), only the service role writes; admin-only plumbing is never queried from the browser (`admin-only-tables.test.ts`).
- R12 Dashboard sections come only from `src/lib/schedule-board.ts`.
- R13 `updates-feed.yml` runs on a schedule, never on push.
- R14 Cards and Painel rows take values only from `pickDisplay` / `board-view.ts` / `pickValueView` + `ValueBadge` (<= 3 chips, <= 4 per card at 360 px; pick and % are the heaviest text); never an ad-hoc % x odd.
- R15 Small samples follow the cold-start tiers; below the threshold only a lean, never a %.
- R16 Kickoff drift: +-6 h accepted only for records made before both planned and real start (`kickoffDriftAccepted`); decisions wait while the fixture is not finished (`kickoff_pending`). A forecast whose same two teams swapped slots is still resolved, scored from the snapshot's team 1 (`snapshotTeam1Outcome`); a replaced team never.
- R17 Red flags are display/audit only; never change side, gate or threshold. "Escalação mudou" only when the bench cannot absorb the change (`rosterTransition`); a reserve leaving is not a flag; older frozen reports are re-read for display only (`recheckFrozenRoster`).
- R18 Pick visibility comes only from `pregamePickEligible`; a recorded pick is rendered frozen, never re-derived. Since policy p8 (owner, 2026-11-11) nothing derived on the fly is shown as a pick: only the recorded ledger pick (`botPickVisual`, `ledgerPickDisplay`).
- R19 Settlement goes only through `settlePendingLedgers` / `settleOfficialRecords` (`engine/settlement.ts`).
- R20-R22 Ledger guards are DB triggers that mirror the TS rules (change both together; behaviour tests in `scripts/db-guards/`). Append-only tables (list in R22) have no DELETE/TRUNCATE for any role; writers use INSERT or `ignoreDuplicates`, never DO UPDATE; guard refusals are never silent.
- R23 Each Painel pick is recorded once in `pregame_opinions` by `recordPregameOpinions`; any pick-rule change bumps `inputs.policyVersion` and is pre-registered in the diário.
- R24 ONE bot (7x), one pick per fixture, one combined public WinRate counting every official pregame pick; no ROI on public scoreboards. Since 2026-11-11 (owner) every scoreboard counts only picks recorded with a real Polymarket odd (`reference_odds` > 1); no odd is ever assumed (the old 2,00 fallback in the Arena profit is gone).
- R25 Pick tiers: validated >= 58 %, moderate >= 60 %, consensus (Elo >= 60 % and V6 >= 65 %); otherwise abstain visibly. Odds and popularity never choose a winner. Policy p8: a pick is recorded only with a verified Polymarket price of the chosen side; none until T-1h = recorded abstention (`marketGate`). Policy p9 (owner, 2026-11-13): a fixture is recorded only from T-3h (`OPINION_RECORD_WINDOW_MS`). Policy p10 (audit, 2026-11-13): an abstention with a missing model input (ML, ensemble, Elo) waits until T-1h and records `inputs.unavailable` (`abstentionWaits`).
- R26 FACEIT identities link only by SteamID or strong multi-signal evidence (`autoLinkDecision`).
- R27 ML (`ml/`, `cs2-ml.yml`, `/api/cron/ml`): 24 h embargo; promotion only by family at pre-registered checkpoints (150/300/450, B >= 20 000) for versions of the current `PIPELINE_REV`; champion never swapped automatically; ML pick = first family forecast >= 60 % (policy p7). Research shadows `lgbm-players-v1` and `/base` (runner, `research_forecasts`) are outside all of this: fixed names, never a pick.
- R28 Release notes come only from the curated `src/lib/release-notes.json`.
- R29 Evidence coverage is per fixture (`buildCoverageMatrix`), "não encontrado" when missing.
- R30 FACEIT webhooks enter only via `/api/public/webhooks/faceit`, isolated from fixtures/picks/odds; each new match event also stores lineups and picked maps as a dated observation (`faceit_match_observations`, migration 0160, evaluation only), never writing `external_ids`. Research read for the self-hosted runner: `/api/cron/ml` action `faceit` (three fixed ESEA paths, nothing stored).
- R31 Jobs: feed via `runScheduledSync`, settlement alone via `runScheduledSettlement` (202 + waitUntil, leases), one heavy-job queue (`engine/job-queue.ts`); stale `running` rows are reaped.
- R32 Client speed: route preload, persisted query cache (never `auth`), Realtime only while the tab is visible, polling as backup. Server-rendered first paint of `/painel` and `/partidas/<id>` only through `src/lib/first-paint` (cookie mirrors the access token only, read-only via RLS, `private, no-store`, any failure = client render).
- R33 Caches (`pregame_insight_cache`, `sharedCached`) only for viewer-independent payloads read after auth; never memoise an input that chooses a side, tier or gate; research/evaluation steps run in their own job (`runScheduledResearch`).
- R34, R41, R43, R44 Research models (map-v1, map-v2, glicko, ensemble) are shadow challengers; display "em teste" only behind `research-display-gate`; promotion is the owner's decision. Seal chains (`ledger_digests*`) are append-only and anchored on the `ledger-anchor` branch.
- R35 Team identity resolves through `team_aliases` (`loadLiquipediaKeyOf`, `loadPolymarketAliases`); ambiguity never links; a women's roster name (".fe") never resolves to the main roster (`liquipediaAliasUsable`).
- R36 `polymarket_odds_ticks` is append-only, pre-kickoff, evaluation only (CLV).
- R37-R40 Presence, staff cosmetics (admin role only), Arena picks (`arena_picks` append-only, service-role insert, `arenaCardAction`). Arena ledger v3 (owner, 2026-11-11, migration 0175): a pick needs a real Polymarket odd read by the server (no odd = no pick, the 2,00 rule ended) and the fixture stays open while live (`arenaPickWindow`, `arenaLivePick`, trigger `guard_arena_pick`).
- R42 Shadow `data_cutoff_at`: Elo/V5/ML = recording - 24 h; V6 and series lab = recording - 2 min excluding results until the series could have ended (BO1 2 h, BO3 5 h, BO5 8 h); V7 = recording - 2 min reading only results > 24 h old.
- R45, R48 Agreement gate (ensemble same side >= 55 %) only removes Elo picks; fallback order bot > ML >= 60 % > ensemble >= 65 %, both fallbacks with the sample gate.
- R46 Value betting: paper ledger (`value_bets_paper`) is append-only with trigger-enforced rules. The fictitious banks were retired by the owner on 2026-11-11: no display and no new rows; `bank_bets` stays as a sealed append-only archive (never dropped, it is inside the seal chains); Polymarket is a reference price only (blocked in Brazil); nothing counts before >= 150 prospective bets with positive net CLV.
- R47 One closing price everywhere: `closingFromTicks` (`engine/market-close.ts`); shadow `market-correction-v1/beta0` is a reference, never promoted or a vote; it is the only shadow also recorded on a `postponed` fixture with a known time (`shadowEligible(..., allowPostponed)` + trigger, migration 0173).
- R49 Schedule changes go to `fixture_schedule_changes`; sub-step failures go to the sync log, never silently dropped.
- R50 CitoAPI Pro code runs only with `CITO_PRO_ENABLED`; on the free plan only the daily link job and the veto collector run (`runCitoFreeVeto`: at most 2 requests per fixture, monthly reserve kept); evaluation only until a pre-registered test passes. Every new migration ends with `NOTIFY pgrst, 'reload schema';`.
- R51 OddsPapi free plan: key only in `ODDSPAPI_API_KEY`, never in a stored or logged URL; one fixtures list a day and one history request per finished linked fixture inside the monthly quota (`oddspapiBudgetToday`, every request logged in `oddspapi_requests`); tables of migration 0172 are append-only and evaluation only (closing price, CLV), never a model input.
