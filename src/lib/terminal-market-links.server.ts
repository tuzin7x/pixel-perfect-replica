import { readConditionClaims, type Db } from "./pro-terminal-readers";
import { loadMarkets, loadPolymarketAliasesRead } from "./polymarket/market-data.server";
import { verifyTerminalMarketLinks } from "./terminal-market-links";

export async function readVerifiedTerminalLinks(db: Db) {
  const now = Date.now();
  const { data: matches, error } = await db
    .from("matches")
    .select(
      "id,status,scheduled_at,format,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)",
    )
    .in("status", ["upcoming", "live"])
    .gte("scheduled_at", new Date(now - 8 * 3600_000).toISOString())
    .lte("scheduled_at", new Date(now + 4 * 86400_000).toISOString())
    .limit(501);
  if (error || !matches || matches.length > 500)
    throw new Error("Não foi possível verificar a lista completa de partidas da janela.");
  const fixtures = matches.map((m) => ({
    id: m.id,
    status: m.status,
    scheduledAt: m.scheduled_at,
    format: m.format,
    team1Name: m.team1?.name ?? "",
    team2Name: m.team2?.name ?? "",
  }));
  if (!fixtures.length) return { links: [], checkedFixtures: 0, ambiguous: 0, refused: 0 };
  const [events, aliases] = await Promise.all([loadMarkets(), loadPolymarketAliasesRead()]);
  if (!aliases.ok) throw new Error("A consulta de identidades de equipes falhou. Tente novamente.");
  const candidates = verifyTerminalMarketLinks(events, fixtures, [], now, aliases.data);
  // Check claims by historical fixtures as well as the current schedule.
  const saved = await readConditionClaims(
    db,
    candidates.links.map((link) => link.condition_id),
  );
  return verifyTerminalMarketLinks(events, fixtures, saved, now, aliases.data);
}
