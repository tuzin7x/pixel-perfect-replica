/** Registro dos provedores. FACEIT é pesquisa autenticada sob demanda,
 * não uma importação automática de resultados profissionais. */
import type { CS2DataProvider } from "./types";

export const PROVIDERS: Record<string, CS2DataProvider> = {
  pandascore: {
    id: "pandascore",
    capabilities: ["upcoming_matches", "teams", "tournaments", "live"],
    implemented: true,
  },
  faceit: {
    id:"faceit",
    capabilities:["teams","player_stats","team_stats"],
    implemented:true,
  },
  liquipedia: {
    id: "liquipedia", capabilities: ["rosters"], implemented: true,
  },
  grid: {
    id: "grid",
    capabilities: ["upcoming_matches", "results", "team_stats", "player_stats", "live"],
    implemented: false,
  },
  hltv: {
    id: "hltv",
    capabilities: ["upcoming_matches", "results", "team_stats", "player_stats", "rankings"],
    implemented: false,
  },
  // CitoAPI: live view (manual), match linking (external_ids only) and, behind
  // CITO_PRO_ENABLED, the Pro research collector. No manual import from here.
  cito: {
    id: "cito",
    capabilities: ["upcoming_matches", "results", "player_stats", "live"],
    implemented: false,
  },
  firecrawl: {
    id: "firecrawl",
    capabilities: ["web_pages"],
    implemented: true,
  },
};

/** Variáveis de ambiente (servidor) que cada provedor exige. Só nomes, nunca valores. */
export const PROVIDER_ENV: Record<string, string[]> = {
  pandascore: ["PANDASCORE_API_KEY"],
  grid: ["GRID_API_KEY"],
  faceit: ["FACEIT_API_KEY"],
  hltv: [],
  liquipedia: [], // Public API. Optional LIQUIPEDIA_USER_AGENT overrides the contact-bearing default.
  firecrawl: ["FIRECRAWL_API_KEY"],
  cito: ["CITO_API_KEY", "CITO_WEBHOOK_SECRET", "CITO_PRO_ENABLED"],
};
