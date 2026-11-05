import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { validLiquipediaId } from "./providers/liquipedia";

/** Read-only setup list: no provider requests, research jobs or model writes. */
export const getLiquipediaTeamCandidates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (roleError || !isAdmin) throw new Error("Acesso restrito a administradores.");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { data: source, error } = await db.from("data_sources").select("id").eq("id", "liquipedia").maybeSingle();
    if (error) throw new Error("Estado da Liquipedia indisponível.");
    if (!source) return { available: false, teams: [] as { id: string; name: string }[] };
    const { liquipediaUpcomingTeams } = await import("./liquipedia-rosters.server");
    const ids = await liquipediaUpcomingTeams(db, Date.now(), Date.now() + 10_000);
    const teams: { id: string; name: string }[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const batch = ids.slice(i, i + 200);
      for (let from = 0; from < batch.length;) {
        const { data, error: readError } = await db.from("teams").select("id,name").in("id", batch)
          .order("id", { ascending: true }).range(from, from + 199);
        if (readError) throw new Error("Falha ao listar equipes para revisão.");
        if (!data?.length) break;
        teams.push(...data); from += data.length;
      }
    }
    return { available: true, teams: teams.sort((a, b) => a.name.localeCompare(b.name, "pt-BR")) };
  });

/** Explicit administrator attestation, never an automated name/alias merge.
 * Existing bindings are insert-only here; mismatches require separate review. */
export const linkLiquipediaTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { teamId: string; pageId: string; identityConfirmed: boolean }) => {
    if (!input || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.teamId) ||
      !validLiquipediaId(input.pageId) || input.identityConfirmed !== true)
      throw new Error("Informe uma equipe, o ID da página e a confirmação da identidade revisada.");
    return input;
  })
  .handler(async ({ context, data }) => {
    const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (roleError || !isAdmin) throw new Error("Acesso restrito a administradores.");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const [team, local, external] = await Promise.all([
      db.from("teams").select("id").eq("id", data.teamId).maybeSingle(),
      db.from("external_ids").select("external_id,entity_id").eq("source_id", "liquipedia").eq("entity_type", "team").eq("entity_id", data.teamId).maybeSingle(),
      db.from("external_ids").select("external_id,entity_id").eq("source_id", "liquipedia").eq("entity_type", "team").eq("external_id", data.pageId).maybeSingle(),
    ]);
    if (team.error || !team.data || local.error || external.error) throw new Error("Não foi possível verificar os vínculos da equipe.");
    if ((local.data && local.data.external_id !== data.pageId) || (external.data && external.data.entity_id !== data.teamId))
      throw new Error("Vínculo Liquipedia conflitante; a identidade existente foi preservada.");
    if (local.data && external.data) return { linked: true, existing: true };
    const { LiquipediaProvider } = await import("./providers/liquipedia.server");
    const snapshot = await new LiquipediaProvider(db, { deadline: Date.now() + 20_000 }).fetchRosterHistory({ teamExternalId: data.pageId });
    if (snapshot.parseStatus === "unsupported") throw new Error("A página não possui um histórico de equipe suportado para revisão.");
    // The deployed RPC returns JSON; validate its success flag before reporting a binding.
    const { data: binding, error } = await (db as any).rpc("bind_liquipedia_team", { p_team_id: data.teamId, p_page_id: data.pageId,
      p_triggered_by: context.userId, p_review: { page_title: snapshot.pageTitle, revision_id: snapshot.revisionId,
        source_url: snapshot.sourceUrl, fetched_at: snapshot.fetchedAt, content_hash: snapshot.contentHash } });
    if (error || binding?.linked !== true) throw new Error("Não foi possível registrar vínculo e comprovante; os vínculos existentes foram preservados.");
    return { linked: true, existing: binding.existing === true, pageTitle: snapshot.pageTitle };
  });
