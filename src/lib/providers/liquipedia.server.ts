/** Official MediaWiki API only. Import exclusively from server code.
 * A DB-backed gate is mandatory: per-process sleeps cannot rate-limit workers. */
import type { CS2DataProvider, NormalizedRosterHistory, ProviderCapability } from "./types";
import { parseLiquipediaRoster, liquipediaPlayerIds, validLiquipediaId, LIQUIPEDIA_PARSER_VERSION } from "./liquipedia";

const API = "https://liquipedia.net/counterstrike/api.php";
/** Contact supplied by the project owner for this public API header. */
export const LIQUIPEDIA_USER_AGENT = "CS2Intelligence/1.0 (https://github.com/tuzin7x/pixel-perfect-replica; hattylokon@gmail.com)";
type Db = any;
type Dict = Record<string, any>;

async function boundedJson(response: Response): Promise<Dict> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Liquipedia retornou corpo vazio.");
  const decoder = new TextDecoder(); let size = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2_000_000) throw new Error("Resposta Liquipedia excede o limite de pesquisa.");
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid");
    return data as Dict;
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error("Resposta Liquipedia inválida ou acima do limite; coleta interrompida.");
  } finally { reader.releaseLock(); }
}

export function liquipediaRetryAfter(value: string | null, now: number): number {
  const numeric = value !== null && /^\d+$/.test(value);
  const seconds = numeric ? Number(value) : value ? (Date.parse(value) - now) / 1000 : NaN;
  if (numeric && !Number.isFinite(seconds)) return 2147483647;
  // The sentinel means indefinite suspension in SQL; never shorten a server wait.
  return Number.isFinite(seconds) ? Math.min(2147483647, Math.max(2, Math.ceil(seconds))) : 300;
}

export class LiquipediaProvider implements CS2DataProvider {
  readonly id = "liquipedia";
  readonly capabilities: ProviderCapability[] = ["rosters"];
  readonly implemented = true;
  requests = 0;
  constructor(private db: Db, private opts: { deadline: number; maxRequests?: number; userAgent?: string }) {
    const ua = opts.userAgent ?? LIQUIPEDIA_USER_AGENT;
    if (ua.length > 300 || /[\r\n]/.test(ua) || !/^[-A-Za-z0-9]+\/[\w.-]+\s+\(/.test(ua) ||
      !/https:\/\/[^\s)]+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(ua))
      throw new Error("User-Agent Liquipedia precisa identificar o projeto e um contato.");
    if (!Number.isFinite(opts.deadline) || !Number.isInteger(opts.maxRequests ?? 4) ||
      (opts.maxRequests ?? 4) < 1 || (opts.maxRequests ?? 4) > 8) throw new Error("Limites Liquipedia inválidos.");
  }
  private check() {
    if (Date.now() >= this.opts.deadline) throw new Error("Pesquisa Liquipedia adiada por limite de tempo.");
    if (this.requests >= (this.opts.maxRequests ?? 4)) throw new Error("Limite de requisições Liquipedia atingido nesta execução.");
  }
  private async request(params: Record<string, string>): Promise<Dict> {
    this.check();
    const token = crypto.randomUUID();
    let acquired = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      this.check();
      const { data, error } = await this.db.rpc("acquire_liquipedia_request", { p_token: token });
      if (error || !data || typeof data.allowed !== "boolean") throw new Error("Coordenador Liquipedia indisponível; nenhuma requisição enviada.");
      if (data.allowed) { acquired = true; break; }
      const wait = Number(data.wait_ms);
      if (!Number.isFinite(wait) || wait < 0 || wait > 2500 || Date.now() + wait >= this.opts.deadline)
        throw new Error("Liquipedia em espera global; tente uma execução posterior.");
      await new Promise(resolve => setTimeout(resolve, Math.max(1, wait)));
    }
    if (!acquired) throw new Error("Liquipedia ocupada; coleta adiada.");
    let backoff = 0;
    try {
      this.check();
      this.requests++;
      const query = new URLSearchParams({ action: "query", format: "json", formatversion: "2", maxlag: "5", ...params });
      const response = await fetch(`${API}?${query}`, {
        headers: { "User-Agent": this.opts.userAgent ?? LIQUIPEDIA_USER_AGENT, "Accept-Encoding": "gzip", Accept: "application/json" },
        cache: "no-store", redirect: "manual",
        signal: AbortSignal.timeout(Math.max(1, Math.min(10_000, this.opts.deadline - Date.now()))),
      });
      // Edge runtimes reject redirect:"error"; a manual redirect is refused here instead.
      if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
        await response.body?.cancel();
        throw new Error("API Liquipedia respondeu com redirecionamento; nenhum dado importado.");
      }
      const retryAfter = response.headers.get("Retry-After");
      if (retryAfter !== null) backoff = liquipediaRetryAfter(retryAfter, Date.now());
      if (response.status === 429 || response.status === 503)
        backoff = Math.max(backoff, retryAfter === null ? 300 : 2);
      else if (response.status === 401 || response.status === 403) backoff = Math.max(backoff, 86400);
      // Preserve the server's wait even if cancelling the response itself fails.
      if (!response.ok) await response.body?.cancel();
      if (response.status === 429 || response.status === 503) {
        throw new Error("Liquipedia solicitou espera; execução interrompida sem novas tentativas.");
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error("Liquipedia recusou o acesso; nenhum bloqueio será contornado.");
      }
      if (!response.ok) throw new Error(`API Liquipedia indisponível (HTTP ${response.status}).`);
      const data = await boundedJson(response);
      if (data.error) {
        backoff = Math.max(backoff, data.error.code === "maxlag" ? 60 : 300);
        throw new Error("API Liquipedia retornou erro; nenhum dado importado desta resposta.");
      }
      return data;
    } catch (error) {
      backoff = Math.max(backoff, 30);
      throw error instanceof Error ? error : new Error("Falha na API Liquipedia.");
    } finally {
      const { data, error } = await this.db.rpc("release_liquipedia_request", { p_token: token, p_backoff_seconds: backoff });
      if (error || data?.released !== true) throw new Error("Falha ao liberar coordenador Liquipedia; coleta interrompida.");
    }
  }
  /** Read-only MediaWiki `action=query` through the same shared gate (map collection). */
  async query(params: Record<string, string>): Promise<Dict> { return this.request(params); }
  async fetchRosterHistory({ teamExternalId }: { teamExternalId: string }): Promise<NormalizedRosterHistory> {
    if (!validLiquipediaId(teamExternalId)) throw new Error("ID de página Liquipedia inválido.");
    const payload = await this.request({ pageids: teamExternalId, prop: "revisions", rvprop: "ids|timestamp|content", rvslots: "main" });
    const pages = payload.query?.pages;
    const page = Array.isArray(pages) && pages.length === 1 ? pages[0] : null;
    const revision = page?.revisions?.length === 1 ? page.revisions[0] : null;
    const slot = revision?.slots?.main;
    const fetchedAt = new Date().toISOString();
    if (!page || page.ns !== 0 || "missing" in page || String(page.pageid) !== teamExternalId ||
      typeof page.title !== "string" || !revision || !validLiquipediaId(String(revision.revid)) ||
      !Number.isFinite(Date.parse(revision.timestamp)) || Date.parse(revision.timestamp) > Date.parse(fetchedAt) ||
      slot?.contentmodel !== "wikitext" || typeof slot.content !== "string")
      throw new Error("Liquipedia não retornou uma revisão de equipe utilizável.");
    const parsed = parseLiquipediaRoster(slot.content);
    const titles = [...new Set(parsed.entries.map(e => e.playerTitle))];
    for (let i = 0; i < titles.length; i += 50) {
      const batch = titles.slice(i, i + 50);
      const identities = liquipediaPlayerIds(await this.request({ titles: batch.join("|"), redirects: "1", prop: "info|pageprops", ppprop: "disambiguation" }), batch);
      for (const entry of parsed.entries) {
        const identity = identities.get(entry.playerTitle);
        if (identity) { entry.playerExternalId = identity.id; entry.playerTitle = identity.title; }
      }
    }
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(slot.content));
    return { sourceId: this.id, sourceUrl: `https://liquipedia.net/counterstrike/index.php?curid=${teamExternalId}&oldid=${revision.revid}`,
      fetchedAt: new Date().toISOString(), teamExternalId, pageTitle: page.title, revisionId: String(revision.revid), revisionAt: revision.timestamp,
      contentHash: [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join(""),
      parserVersion: LIQUIPEDIA_PARSER_VERSION, parseStatus: parsed.status, entries: parsed.entries };
  }
}
