import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Admin-only, read-only probe: which map-level fields does the current
 * PandaScore plan return? Stores nothing; 2 requests at most. */
export const probePandascoreMapData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Acesso restrito a administradores.");
    const token = process.env.PANDASCORE_API_KEY;
    if (!token) throw new Error("PANDASCORE_API_KEY ausente.");
    const get = async (path: string) => {
      const r = await fetch("https://api.pandascore.co" + path, { headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        cache: "no-store", signal: AbortSignal.timeout(15000) });
      return { status: r.status, body: r.ok ? await r.json() : null };
    };
    const list = await get("/csgo/matches/past?filter[status]=finished&sort=-begin_at&per_page=3");
    const matches: any[] = Array.isArray(list.body) ? list.body : [];
    const games = matches.flatMap(m => Array.isArray(m.games) ? m.games : []);
    const firstGame = games[0] ?? null;
    const detail = firstGame?.id ? await get("/csgo/games/" + firstGame.id) : { status: 0, body: null };
    const keys = (o: any) => (o && typeof o === "object" ? Object.keys(o).sort() : []);
    return {
      listStatus: list.status, matches: matches.length, gamesInList: games.length,
      gameKeys: keys(firstGame), gameHasMap: Boolean(firstGame?.map),
      gameDetailStatus: detail.status, gameDetailKeys: keys(detail.body),
      gameDetailMap: detail.body?.map ? { name: detail.body.map.name ?? null } : null,
      gameDetailHasRounds: Array.isArray(detail.body?.rounds), gameDetailHasPlayers: Array.isArray(detail.body?.players),
    };
  });

/** Admin-only, read-only: where do Liquipedia team-template short names
 * (e.g. "fnc") resolve? One API request through the shared gate. */
export const probeLiquipediaTeamTemplates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Acesso restrito a administradores.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { LiquipediaProvider } = await import("@/lib/providers/liquipedia.server");
    const lp = new LiquipediaProvider(supabaseAdmin, { deadline: Date.now() + 15_000, maxRequests: 2 });
    const titles = ["ef", "gl", "bbl"].flatMap(n => ["Template:TeamBracket/" + n, "Template:TeamIcon/" + n, "Template:TeamPart/" + n, "Template:Team2/" + n, "Template:TeamShort/" + n]);
    const q = await lp.query({ titles: titles.join("|"), redirects: "1", prop: "revisions", rvprop: "content", rvslots: "main" });
    return { redirects: q.query?.redirects ?? null, pages: (q.query?.pages ?? []).map((p: any) => ({ title: p.title, missing: "missing" in p,
      content: typeof p.revisions?.[0]?.slots?.main?.content === "string" ? p.revisions[0].slots.main.content.slice(0, 400) : null })) };
  });

/** Admin-only, read-only: where does Liquipedia CS keep per-match details
 * (veto)? Lists namespaces, a few "Match:" pages and one page's content (<=3 gated requests). */
export const probeLiquipediaMatchPages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Acesso restrito a administradores.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { LiquipediaProvider } = await import("@/lib/providers/liquipedia.server");
    const lp = new LiquipediaProvider(supabaseAdmin, { deadline: Date.now() + 20_000, maxRequests: 3 });
    const si = await lp.query({ meta: "siteinfo", siprop: "namespaces" });
    const nss = Object.values(si.query?.namespaces ?? {}).map((n: any) => ({ id: n.id, name: n.name ?? n["*"] }));
    const match = nss.find((n: any) => /^match$/i.test(String(n.name)));
    if (!match) return { namespaces: nss, match: null };
    const ap = await lp.query({ list: "allpages", apnamespace: String(match.id), aplimit: "8", apdir: "descending" });
    const titles = (ap.query?.allpages ?? []).map((p: any) => p.title);
    let sample: string | null = null;
    if (titles[0]) {
      const c = await lp.query({ titles: titles[0], prop: "revisions", rvprop: "content", rvslots: "main" });
      sample = c.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content?.slice(0, 2500) ?? null;
    }
    return { match, titles, sample };
  });
