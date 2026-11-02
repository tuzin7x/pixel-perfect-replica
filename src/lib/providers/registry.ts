/**
 * Registro de provedores. Hoje nenhum provedor tem integração implementada
 * (Etapa 2). Isso é exibido no painel administrativo — nunca simulamos dados.
 */
import type { CS2DataProvider } from "./types";

export const PROVIDERS: Record<string, CS2DataProvider> = {
  pandascore: {
    id: "pandascore",
    capabilities: ["upcoming_matches", "results", "teams", "rosters", "tournaments"],
    implemented: false,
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
  firecrawl: {
    id: "firecrawl",
    capabilities: ["web_pages"],
    implemented: false,
  },
};

/** Variáveis de ambiente (servidor) que cada provedor exige. Só nomes, nunca valores. */
export const PROVIDER_ENV: Record<string, string[]> = {
  pandascore: ["PANDASCORE_API_KEY"],
  grid: ["GRID_API_KEY"],
  hltv: [],
  firecrawl: ["FIRECRAWL_API_KEY"],
};
