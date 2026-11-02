import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listMatches from "./tools/list-matches";
import getMatch from "./tools/get-match";
import listTeams from "./tools/list-teams";
import getPlatformStatus from "./tools/get-platform-status";

// Vite inlines the stable ref; the published SUPABASE_URL may be a proxy.
const projectRef = import.meta.env["VITE_SUPABASE_PROJECT_ID"] ?? "project-ref-unset";

export default defineMcp({
  name: "pixel-perfect-replica",
  title: "Pixel Perfect Replica",
  version: "0.1.0",
  instructions:
    "Ferramentas somente leitura da plataforma CS2 Intelligence: partidas, equipes, previsões registradas e estado das fontes de dados. Os dados vêm apenas de fontes conectadas; quando não houver dados, informe isso ao usuário em vez de estimar. Nunca crie probabilidades próprias.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [getPlatformStatus, listMatches, getMatch, listTeams],
});
