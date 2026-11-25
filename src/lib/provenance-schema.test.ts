import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { applyMigration, missingProvenance, schemaFromMigrations, sqlStatements } from "./migration-columns";

// Rubrica v1, Engenheiro de Dados, critério 6: every entity table carries
// source_id, source_url and fetched_at (AGENTS.md provenance rule). The schema is
// rebuilt from drizzle/migrations, so a new table must be classified here and an
// entity table without the three columns fails CI.
const DIR = "drizzle/migrations";
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).map((name) => ({ name, sql: readFileSync(`${DIR}/${name}`, "utf8") }));
const schema = schemaFromMigrations(files);

/** Data as received from an external provider (one row per provider object or observation). */
const ENTITY_TABLES = [
  "teams", "players", "rosters", "tournaments", "matches", "match_maps", "team_statistics", "player_statistics", "map_pool_periods", "external_ids",
  "liquipedia_roster_snapshots", "liquipedia_roster_entries", "liquipedia_map_results", "liquipedia_map_vetoes", "liquipedia_media_links",
  "valve_ranking_entries", "polymarket_odds_ticks", "market_kickoff_snapshots", "fixture_schedule_changes", "pandascore_roster_observations",
  "faceit_player_snapshots", "faceit_team_snapshots", "faceit_webhook_events", "faceit_match_observations",
  "cito_webhook_events", "cito_series_vetoes", "cito_map_player_stats", "cito_odds_observations",
  "oddspapi_fixture_links", "oddspapi_price_points", "live_fills", "fix_snapshots", "elite_entries", "fix_paper_entries", "account_approvals", "score_price_snapshots", "server_account_keys",
] as const;

/** Everything else, with why it is not an entity table. */
const NOT_ENTITY: Record<string, string> = {
  profiles: "conta do usuário", user_roles: "papel do usuário", user_presence: "presença do usuário", page_views: "uso do site (páginas abertas)", elite_wallets: "lista escolhida pela dona", telegram_subscribers: "Telegram ligado à conta do usuário", bot_chat: "chat do bot calculado por nós", bot_moves: "ledger simulado calculado por nós", notifications: "aviso do produto",
  community_posts: "texto do usuário", member_titles: "cargo dado pela dona", odds_comparisons: "odd digitada pelo usuário",
  arena_coin_claims: "Arena (usuário)", arena_coin_grants: "Arena (dona)", arena_picks: "Arena (usuário)", arena_profiles: "Arena (usuário)",
  predictions: "ledger calculado por nós", pregame_opinions: "ledger calculado por nós", pregame_analyses: "snapshot calculado por nós",
  shadow_forecasts: "ledger calculado por nós", value_bets_paper: "ledger calculado por nós", bank_bets: "ledger calculado por nós",
  bot_picks: "ledger antigo calculado por nós", bot_pick_reviews: "revisão calculada por nós", bot_catalog_signals: "sinal calculado por nós",
  backtest_results: "métrica calculada por nós", model_versions: "registro de modelo", ml_model_versions: "registro de modelo", ml_runs: "log do ML",
  enriched_model_audits: "auditoria calculada por nós", ledger_digests: "selo calculado por nós", ledger_digests_v2: "selo calculado por nós",
  ledger_outcome_digests: "selo calculado por nós",
  pregame_insight_cache: "cache", shared_cache: "cache", liquipedia_roster_cache: "cache",
  data_sources: "catálogo de fontes", data_sync_logs: "log", oddspapi_requests: "log de pedidos à OddsPapi (contagem da cota mensal)", liquipedia_roster_control: "controle do gate Liquipedia",
  liquipedia_map_pages: "fila de coleta (proveniência por página: page_id, revision_id, last_fetched_at; os dados ficam em liquipedia_map_results)",
  liquipedia_backfill_pages: "fila da coleta histórica de mapas (page_id, revision_id, fetched_at; os dados ficam em liquipedia_map_results)",
  liquipedia_backfill_state: "cursor das categorias da coleta histórica de mapas",
  liquipedia_tournament_links: "decisão de vínculo por busca (searched_at, candidates)", maps: "catálogo fixo de mapas",
  team_aliases: "resolução de identidade (method + evidence)", liquipedia_team_aliases: "resolução de identidade",
  faceit_identity_reviews: "revisão de identidade (evidence)", faceit_player_candidates: "fila de revisão de identidade",
  awpy_demo_reports: "upload local de demo (demo_sha256)", awpy_team_attestations: "atestado do admin sobre upload local",
  ai_verified_identity_links: "migração 0008_ai_temporal_provenance não aplicada (ausente em produção, 2026-11-09)",
  ai_team_feature_observations: "migração 0008_ai_temporal_provenance não aplicada (ausente em produção, 2026-11-09)",
  // Wallet Tracker V2 (migração 0180): trades públicos on-chain da Polymarket e derivados.
  // Proveniência por transaction_hash + block_number + log_index + received_at (não source_id/source_url/fetched_at).
  wallet_trades: "trade on-chain público (transaction_hash, block_number, log_index, received_at); append-only",
  wallet_addresses: "carteira acompanhada (source manual/automatic/discovered)",
  wallet_positions: "posição calculada por nós a partir de wallet_trades",
  wallet_analytics: "métrica calculada por nós a partir de wallet_trades",
  wallet_activity_timeline: "linha do tempo calculada por nós",
  wallet_sync_runs: "log de sincronização",
  wallet_incremental_checkpoints: "estado interno de cursor, concessão e recuperação de páginas",
  match_market_links: "decisão de vínculo partida↔mercado (condition_id)",
  trade_anomalies: "sinal calculado por nós (display/auditoria, nunca entrada de modelo)",
  match_anomaly_scores: "métrica calculada por nós (display/auditoria, nunca entrada de modelo)",
  terminal_initial_signals: "observação prospectiva calculada por nós, com snapshots e proveniência Polymarket; append-only",
  integrity_snapshots: "relatório do monitor de integridade calculado por nós (0185), com proveniência da Data API; append-only",
  integrity_paper_entries: "entrada simulada calculada por nós (0185); append-only com resultado preenchido uma vez",
  copytrade_settings: "preferência do usuário (regras e endereço público), não é dado de fonte externa",
  alert_reads: "estado de leitura de alertas por usuário",
  operations_audit_log: "log de auditoria das ações do dono em Operações (0186); append-only",
  feature_flags: "chaves dos módulos e trava de ordens reais (0187); configuração, não entidade",
  trading_settings: "limites das ordens reais da dona (0188); configuração",
  real_orders: "ordens reais com chave de idempotência e estados (0188); registro operacional",
  real_order_events: "histórico append-only dos estados das ordens reais (0188)",
  alert_deliveries: "alertas já enviados por canal externo (0189); evita repetição",
  user_wallet_vaults: "cofre do usuário: só texto cifrado no navegador (0190)",
  user_copy_settings: "regras de cópia de cada usuário (0190)",
  user_real_orders: "ordens reais enviadas do navegador de cada usuário (0190)",
  suspicious_wallets: "carteiras marcadas como suspeitas por um admin (0191)",
  wallet_match_events: "entradas e saídas de carteiras suspeitas em partidas (0191); append-only",
};

describe("provenance of entity tables (critério 6)", () => {
  it("every table in the migrations is classified once (a new table must be added to one list)", () => {
    const all = [...schema.keys()].sort();
    const classified = [...ENTITY_TABLES, ...Object.keys(NOT_ENTITY)];
    expect(all.filter((t) => !classified.includes(t))).toEqual([]);
    expect(classified.filter((t) => !all.includes(t))).toEqual([]);
    expect(ENTITY_TABLES.filter((t) => t in NOT_ENTITY)).toEqual([]);
  });

  it("every entity table has source_id, source_url and fetched_at", () => {
    expect(missingProvenance(schema, ENTITY_TABLES)).toEqual({});
  });

  it("before 0150 the eight tables of the audit (and four more) were missing columns", () => {
    const old = schemaFromMigrations(files.filter((f) => f.name < "0150"));
    // Tables created after 0150 did not exist then (they are checked by the test above).
    const existedThen = ENTITY_TABLES.filter((t) => t !== "faceit_match_observations" && t !== "liquipedia_media_links" && t !== "live_fills" && t !== "fix_snapshots" && t !== "elite_entries" && t !== "fix_paper_entries" && t !== "account_approvals" && t !== "score_price_snapshots" && t !== "server_account_keys" && !t.startsWith("oddspapi_"));
    expect(missingProvenance(old, existedThen)).toEqual({
      liquipedia_map_results: ["source_id"], liquipedia_map_vetoes: ["source_id", "source_url"], valve_ranking_entries: ["source_id"],
      polymarket_odds_ticks: ["source_id"], market_kickoff_snapshots: ["source_id", "source_url", "fetched_at"],
      fixture_schedule_changes: ["source_id", "source_url", "fetched_at"], pandascore_roster_observations: ["source_id", "fetched_at"],
      match_maps: ["source_url"], map_pool_periods: ["fetched_at"], faceit_player_snapshots: ["source_id", "fetched_at"],
      faceit_team_snapshots: ["source_id", "fetched_at"], faceit_webhook_events: ["source_id"],
    });
  });
});

describe("0150 is metadata only (no rewrite, no UPDATE, no trigger)", () => {
  // Read inside each test, so the other suites still run (and fail) without the file.
  const load = () => {
    const m = readFileSync(`${DIR}/0150_entity_provenance_columns.sql`, "utf8");
    return { m, stmts: sqlStatements(m).map((s) => s.replace(/\s+/g, " ").trim()) };
  };

  it("only nullable ADD COLUMN, constant-default ADD COLUMN, SET DEFAULT now() for fetched_at, comments and lock_timeout", () => {
    const { m, stmts } = load();
    const allowed = [
      /^SET lock_timeout = '\d+s'$/,
      /^RESET lock_timeout$/,
      /^NOTIFY pgrst, 'reload schema'$/,
      /^ALTER TABLE public\.[a-z_]+ ADD COLUMN IF NOT EXISTS (source_url text|fetched_at timestamptz)$/,
      /^ALTER TABLE public\.[a-z_]+ ADD COLUMN IF NOT EXISTS source_id text NOT NULL DEFAULT '[a-z]+'$/,
      /^ALTER TABLE public\.[a-z_]+ ALTER COLUMN fetched_at SET DEFAULT now\(\)$/,
      /^COMMENT ON COLUMN public\.[a-z_]+\.[a-z_]+ IS '[^']*'$/,
    ];
    expect(stmts.filter((s) => !allowed.some((r) => r.test(s)))).toEqual([]);
    expect(stmts.join(";\n")).not.toMatch(/\b(UPDATE\s+public|GENERATED|ALTER\s+TYPE|SET\s+DATA\s+TYPE|USING\s|ADD\s+CONSTRAINT|CREATE\s+INDEX|VALIDATE)\b/i);
    expect(m.trimEnd().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });

  it("fetched_at defaults are set after the column exists, never inside ADD COLUMN (old rows stay NULL)", () => {
    const { stmts } = load();
    for (const [i, s] of stmts.entries()) {
      const t = s.match(/^ALTER TABLE (public\.[a-z_]+) ALTER COLUMN fetched_at SET DEFAULT/)?.[1];
      if (t) expect(stmts.slice(0, i)).toContain(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS fetched_at timestamptz`);
    }
    expect(stmts.filter((s) => /ADD COLUMN/i.test(s) && /DEFAULT now\(\)/i.test(s))).toEqual([]);
  });

  it("each column with values that vary per row documents the old-row equivalent", () => {
    const { stmts } = load();
    for (const s of stmts) {
      const add = s.match(/^ALTER TABLE public\.([a-z_]+) ADD COLUMN IF NOT EXISTS (source_url|fetched_at) /);
      if (!add || ["match_maps", "map_pool_periods"].includes(add[1]!)) continue; // 0 rows, no writer yet
      expect(stmts.some((c) => c.startsWith(`COMMENT ON COLUMN public.${add[1]}.${add[2]} IS`) && /before migration 0150: use /.test(c))).toBe(true);
    }
  });
});

describe("migration schema reader", () => {
  it("keeps ';' inside strings, skips function bodies and applies drop/rename", () => {
    const s = new Map<string, Set<string>>();
    applyMigration(s, `CREATE TABLE public.t (id int PRIMARY KEY, note text DEFAULT 'a; b', CHECK (id > 0), CONSTRAINT u UNIQUE (id));
      CREATE FUNCTION f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN ALTER TABLE public.t ADD COLUMN ghost int; RETURN NEW; END $$;
      -- ALTER TABLE public.t ADD COLUMN commented int;
      ALTER TABLE public.t ADD COLUMN IF NOT EXISTS a text, ADD COLUMN b int, ADD CONSTRAINT c CHECK (b > 0);
      ALTER TABLE ONLY public.t DROP COLUMN IF EXISTS note;
      ALTER TABLE public.t RENAME COLUMN b TO bb;`);
    expect([...s.get("t")!].sort()).toEqual(["a", "bb", "id"]);
  });
});
