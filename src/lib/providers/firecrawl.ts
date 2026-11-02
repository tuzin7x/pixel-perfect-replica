/** Normaliza resultados da busca web sem confiar em campos vindos da API. */
export interface FirecrawlResult {
  title: string;
  description: string;
  url: string;
  fetchedAt: string;
}

export function normalizeFirecrawlResults(payload: unknown, fetchedAt: string): FirecrawlResult[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as { data?: { web?: unknown } };
  const rows = root.data?.web;
  if (!Array.isArray(rows)) return [];

  return rows.flatMap((row): FirecrawlResult[] => {
    if (!row || typeof row !== "object") return [];
    const item = row as Record<string, unknown>;
    if (typeof item.url !== "string") return [];
    try {
      const url = new URL(item.url);
      const host = url.hostname.toLowerCase();
      if (url.protocol !== "https:" || host === "hltv.org" || host.endsWith(".hltv.org")) return [];
      return [{
        url: url.toString(),
        title: typeof item.title === "string" ? item.title.slice(0, 200) : host,
        description: typeof item.description === "string" ? item.description.slice(0, 500) : "",
        fetchedAt,
      }];
    } catch {
      return [];
    }
  });
}
