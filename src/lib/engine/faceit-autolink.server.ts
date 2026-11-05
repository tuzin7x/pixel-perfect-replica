/**
 * Automatic FACEIT identity linking (owner-approved, no manual queue):
 * 1) re-evaluate pending nickname candidates with the full profile
 *    (verified badge / level 10 + Elo) -> autoLinkDecision;
 * 2) teammate co-play: a linked player's recent FACEIT matches reveal the
 *    accounts his teammates play with; an unlinked roster teammate is linked
 *    when exactly one frequent co-player has a similar nickname and a
 *    professional-grade profile without country conflict.
 * Every link goes through link_faceit_auto with its evidence (auditable).
 */
import { autoLinkDecision, nicknameSimilarity } from "./faceit-identity";

type Db = any;
const CO_MIN_GAMES = 3, SIM_MIN = 0.7;

async function link(db: Db, playerId: string, f: { id: string; nickname: string; sourceUrl: string }, canonical: string, evidence: string) {
  const { data, error } = await db.rpc("link_faceit_auto", { p_player_id: playerId, p_faceit_id: f.id, p_canonical_name: canonical,
    p_faceit_name: f.nickname, p_source_url: f.sourceUrl, p_evidence: evidence.slice(0, 400) });
  return !error && data === true;
}

export async function autoLinkPendingCandidates(db: Db, opts: { deadline: number; max?: number }) {
  const { lookupFaceitPlayerById } = await import("@/lib/providers/faceit.server");
  const { data: rows } = await db.from("faceit_player_candidates").select("player_id,faceit_player_id,pandascore_nickname,pandascore_country")
    .eq("status", "pending").order("discovered_at", { ascending: true }).limit(opts.max ?? 25);
  let checked = 0, linked = 0;
  for (const r of rows ?? []) {
    if (Date.now() > opts.deadline - 3_000) break;
    checked++;
    const f = await lookupFaceitPlayerById(r.faceit_player_id).catch(() => null);
    if (!f) continue;
    const d = autoLinkDecision({ id: r.player_id, nickname: r.pandascore_nickname, country: r.pandascore_country }, f);
    if (d.link && await link(db, r.player_id, f, r.pandascore_nickname, d.evidence)) linked++;
  }
  return { checked, linked };
}

export async function discoverByTeammates(db: Db, opts: { deadline: number; maxTeams?: number }) {
  const { faceitCoPlayers, lookupFaceitPlayerById } = await import("@/lib/providers/faceit.server");
  const { data: soon } = await db.from("matches").select("team1_id,team2_id").in("status", ["upcoming", "live"])
    .lte("scheduled_at", new Date(Date.now() + 7 * 86400_000).toISOString()).limit(400);
  const teamIds = [...new Set((soon ?? []).flatMap((m: any) => [m.team1_id, m.team2_id]).filter(Boolean))] as string[];
  let teams = 0, linked = 0, requests = 0;
  for (let i = 0; i < teamIds.length && teams < (opts.maxTeams ?? 8); i += 50) {
    const { data: roster } = await db.from("rosters").select("team_id,player_id,player:players(nickname,country)")
      .in("team_id", teamIds.slice(i, i + 50)).is("left_at", null).limit(600);
    const ids = [...new Set((roster ?? []).map((r: any) => r.player_id))];
    const links = new Map<string, string>();
    for (let k = 0; k < ids.length; k += 100) {
      const { data: ex } = await db.from("external_ids").select("entity_id,external_id").eq("source_id", "faceit").eq("entity_type", "player").in("entity_id", ids.slice(k, k + 100));
      for (const e of ex ?? []) links.set(e.entity_id, e.external_id);
    }
    const byTeam = new Map<string, any[]>();
    for (const r of roster ?? []) byTeam.set(r.team_id, [...(byTeam.get(r.team_id) ?? []), r]);
    for (const [, members] of byTeam) {
      if (Date.now() > opts.deadline - 5_000 || teams >= (opts.maxTeams ?? 8)) break;
      const anchor = members.find(m => links.has(m.player_id));
      const missing = members.filter(m => !links.has(m.player_id) && m.player?.nickname);
      if (!anchor || !missing.length) continue;
      teams++;
      const co = await faceitCoPlayers(links.get(anchor.player_id)!, 40).catch(() => new Map());
      requests++;
      const frequent = [...co].filter(([, v]) => v.count >= CO_MIN_GAMES);
      for (const m of missing) {
        const scored = frequent.map(([id, v]) => ({ id, v, s: nicknameSimilarity(m.player.nickname, v.nickname) }))
          .filter(x => x.s >= SIM_MIN).sort((a, b) => b.s - a.s);
        if (scored.length !== 1 && !(scored.length > 1 && scored[0]!.s - scored[1]!.s >= 0.2)) continue; // ambiguous
        const best = scored[0]!;
        if (Date.now() > opts.deadline - 3_000) break;
        const f = await lookupFaceitPlayerById(best.id).catch(() => null);
        requests++;
        if (!f?.hasCs2) continue;
        const pc = m.player.country?.toUpperCase() ?? null, fc = f.country?.toUpperCase() ?? null;
        if (pc && fc && pc !== fc) continue;
        if (!(f.verified || (f.skillLevel === 10 && (f.elo ?? 0) >= 2000))) continue;
        const ev = `colega de ${anchor.player?.nickname ?? "time"} em ${best.v.count} partidas recentes; FACEIT "${f.nickname}" ~ "${m.player.nickname}" (similaridade ${best.s.toFixed(2)}); ${f.verified ? "verificado" : `nível 10, Elo ${f.elo}`}`;
        if (await link(db, m.player_id, f, m.player.nickname, ev)) { linked++; links.set(m.player_id, f.id); }
      }
    }
  }
  return { teams, linked, requests };
}
