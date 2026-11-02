import { normalizeFirecrawlResults } from "./firecrawl";

/** Pesquisa apenas metadados de páginas autorizadas. Nenhum scraping ou importação de partidas. */
export async function searchFirecrawl(query: string) {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) {
    throw new Error("Firecrawl sem chave. Configure FIRECRAWL_API_KEY em Settings > Secrets do Lovable.");
  }

  let response: Response;
  try {
    response = await fetch("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `Counter-Strike 2 esports ${query}`,
        limit: 5,
        sources: [{ type: "web" }],
        excludeDomains: ["hltv.org"],
        highlights: false,
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    throw new Error("Não foi possível consultar o Firecrawl. Verifique a rede e tente novamente.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error("Firecrawl recusou a autenticação. Verifique a chave configurada no servidor.");
  }
  if (response.status === 402 || response.status === 429) {
    throw new Error("Firecrawl atingiu o limite de créditos ou requisições da sua conta.");
  }
  if (!response.ok) {
    throw new Error(`Falha na consulta ao Firecrawl (HTTP ${response.status}).`);
  }

  const payload = (await response.json()) as { success?: boolean; creditsUsed?: unknown };
  if (payload.success !== true) {
    throw new Error("Firecrawl não retornou uma resposta de busca válida.");
  }
  const fetchedAt = new Date().toISOString();
  return {
    results: normalizeFirecrawlResults(payload, fetchedAt),
    fetchedAt,
    creditsUsed: typeof payload.creditsUsed === "number" ? payload.creditsUsed : null,
  };
}
