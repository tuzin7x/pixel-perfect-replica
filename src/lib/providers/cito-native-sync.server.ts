import { citoMatchId } from "../cito.server";
import { siblingRows } from "../event-sibling-links.server";
import { parseEventMarkets } from "../polymarket/event-markets";
import { loadMarkets, loadPolymarketAliasesRead } from "../polymarket/market-data.server";
import { linkFixturesToMarkets, matchGammaEventDetailed, normalizedTeam, officialGameId, type LocalFixture } from "../polymarket/market-data";

const cito = "https://api.citoapi.com/api/v1/cs2";
const conditionId = /^0x[0-9a-f]{64}$/;
type Raw = Record<string, unknown>;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function obj(value: unknown): Raw {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {};
}

export function parseCitoFixture(value: unknown) {
  const row = obj(value);
  const id = str(row.matchId) || str(row.id);
  try { citoMatchId(id); } catch { return null; }
  const a = obj(row.team1);
  const b = obj(row.team2);
  const teams = [str(row.team1Name) || str(a.name), str(row.team2Name) || str(b.name)];
  const teamIds = [str(row.team1Id) || str(a.id), str(row.team2Id) || str(b.id)];
  const starts = str(row.startsAt);
  const bo = Number(row.bestOf);
  const event = obj(row.event);
  const eventId = str(row.eventId) || str(event.id);
  const eventName = str(row.eventName) || str(event.name);
  if (!teams[0] || !teams[1] || normalizedTeam(teams[0]!) === normalizedTeam(teams[1]!) ||
      !teamIds.every(value => /^cs2-team-\d+$/.test(value)) || !/^cs2-event-\d+$/.test(eventId) || !eventName ||
      !Number.isFinite(Date.parse(starts)) || ![1, 3, 5].includes(bo)) return null;
  const status = ({ upcoming: "upcoming", scheduled: "upcoming", live: "live", in_progress: "live",
    postponed: "postponed", cancelled: "cancelled", canceled: "cancelled",
    completed: "finished", finished: "finished" } as Record<string, string>)[str(row.status)];
  if (!status) return null;
  const one = row.team1Score, two = row.team2Score;
  const wins = Math.floor(bo / 2) + 1;
  const teamInfo = obj(row.teams);
  const logo = (team: Raw, side: string) => {
    if (team.logoIsPlaceholder===true || teamInfo[side+"LogoIsPlaceholder"]===true) return null;
    const value = str(team.darkUiLogoUrl ?? team.logoUrl ?? teamInfo[side+"DarkUiLogoUrl"] ?? teamInfo[side+"LogoUrl"]);
    return /^https:\/\/api\.citoapi\.com\/(?:img\/m\/|api\/v1\/public\/images\/)[a-zA-Z0-9/_.-]+$/.test(value) ? value : null;
  };
  if (status === "finished" && (typeof one !== "number" || typeof two !== "number" ||
      !Number.isInteger(one) || !Number.isInteger(two) || Math.min(one, two) < 0 ||
      Math.max(one, two) !== wins || Math.min(one, two) >= wins ||
      str(row.winnerTeamId) !== teamIds[one > two ? 0 : 1])) return null;
  return {
    id, teams, teamIds, logos: [logo(a,"team1"),logo(b,"team2")], starts: new Date(starts).toISOString(), format: "BO" + bo, eventId, eventName, status,
    stage: str(row.stageName) || null, score1: status === "finished" ? one : null,
    score2: status === "finished" ? two : null,
  };
}

async function readCito(path: string, key: string): Promise<unknown[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(cito + path, { headers: { "x-api-key": key, Accept: "application/json" },
      signal: AbortSignal.timeout(15000), redirect: "error" });
    if (response.status >= 500 && attempt === 0) {
      await new Promise(resolve => setTimeout(resolve, 850));
      continue;
    }
    if (!response.ok) throw new Error(`CitoAPI HTTP ${response.status} em ${path.split("?")[0]}`);
    const data = (await response.json()) as { success?: boolean; data?: unknown };
    if (!data.success || !Array.isArray(data.data)) throw new Error("Resposta de partidas CitoAPI inválida.");
    return data.data;
  }
  throw new Error("CitoAPI indisponível.");
}

export async function syncNativeCitoMarkets(db: any, key: string, preview = false) {
  if (!key.trim()) throw new Error("CITO_API_KEY ausente na configuração do 7x.");
  const [upcoming, nextPage, today, recently, live, events, aliases] = await Promise.all([
    readCito("/matches/upcoming?limit=25", key), readCito("/matches/upcoming?limit=25&page=2", key),
    readCito("/matches/today?limit=30", key), readCito("/matches/recent?limit=25", key),
    readCito("/live", key), loadMarkets(), loadPolymarketAliasesRead(),
  ]);
  const parsed = [...upcoming, ...nextPage, ...today, ...recently, ...live].map(parseCitoFixture)
    .filter((row): row is NonNullable<ReturnType<typeof parseCitoFixture>> => row !== null);
  const fixturesById = new Map<string,(typeof parsed)[number]>();
  for (const row of parsed) {
    const previous = fixturesById.get(row.id);
    if (previous?.status === "finished" && row.status !== "finished") continue;
    if (previous) row.logos = row.logos.map((url,index) => url ?? previous.logos[index] ?? null);
    fixturesById.set(row.id,row);
  }
  const all = [...fixturesById.values()];
  const fixtures: LocalFixture[] = all.map(row => ({
    id: row.id, team1Name: row.teams[0]!, team2Name: row.teams[1]!, scheduledAt: row.starts,
    format: row.format, status: row.status,
  }));
  const report = linkFixturesToMarkets(events, fixtures, Date.now(), aliases.aliases);
  // These substitutions are restricted to the exact Cito fixture and official
  // Polymarket game verified together. Short labels such as NT are ambiguous globally.
  const checkedPairings = [
    ["cs2-match-2401050","1848728","Nice Try","NT"],
    ["cs2-match-2401044","1848709","WRAITH PCIFIC","PCIFIC"],
    ["cs2-match-2400833","1832128","Spectre Esports","Spectre"],
  ];
  const usedFixtures = new Set(report.links.map(link => link.fixtureId));
  const usedMarkets = new Set(report.links.map(link => link.marketId));
  for (const [fixtureId,gameId,publicName,citoName] of checkedPairings) {
    if (usedFixtures.has(fixtureId!)) continue;
    const fixture = fixtures.find(value => value.id === fixtureId);
    if (!fixture) continue;
    const matching = events.filter(event => officialGameId(obj(event).gameId) === gameId);
    const scoped = new Map(aliases.aliases);
    scoped.set(normalizedTeam(publicName!), normalizedTeam(citoName!));
    const link = matchGammaEventDetailed(matching,fixture,Date.now(),scoped).match;
    if (!link || usedMarkets.has(link.marketId)) continue;
    report.links.push(link);
    usedMarkets.add(link.marketId);
  }
  const marketById = new Map(events.flatMap(event => (event.markets ?? []).map(market => [market.id, { event, market }] as const)));
  const byCito = new Map(all.map(row => [row.id, row]));
  const input = report.links.flatMap(link => {
    const value = marketById.get(link.marketId);
    if (!value) return [];
    const course = str(obj(value.market).conditionId).toLowerCase();
    if (!conditionId.test(course)) return [];
    // Polymarket outcomes are in token order, which may be the reverse of Cito's teams.
    const raw = obj(value.market).outcomes;
    let outcomes: unknown;
    try { outcomes = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return []; }
    if (!Array.isArray(outcomes) || outcomes.length !== 2 || outcomes.some(outcome => !str(outcome))) return [];
    const parsedMarkets = parseEventMarkets(value.event);
    const primary = parsedMarkets.find(market => market.conditionId === course);
    const first = primary?.outcomes.find(outcome => outcome.tokenId === link.token1);
    const second = primary?.outcomes.find(outcome => outcome.tokenId === link.token2);
    const polyBooks = !primary?.open || !first || !second ? [] : [
      { market: "h2h", condition: course, token1: first.tokenId, token2: second.tokenId },
      ...parsedMarkets.flatMap(market => {
        const map = /^Mapa ([1-5]) · vencedor$/.exec(market.label);
        if (!map || !market.open || market.outcomes.length !== 2) return [];
        const a = market.outcomes.find(outcome => normalizedTeam(outcome.name) === normalizedTeam(first.name));
        const b = market.outcomes.find(outcome => normalizedTeam(outcome.name) === normalizedTeam(second.name));
        if (!a || !b || a.tokenId === b.tokenId || !/^\d{30,95}$/.test(a.tokenId) || !/^\d{30,95}$/.test(b.tokenId)) return [];
        return [{ market: "map_h2h_" + map[1], condition: market.conditionId, token1: a.tokenId, token2: b.tokenId }];
      }),
    ];
    return [{
      ...byCito.get(link.fixtureId), condition: course, marketName: link.title, outcome0: str(outcomes[0]), outcome1: str(outcomes[1]),
      polyBooks: polyBooks.filter(book => polyBooks.filter(candidate => candidate.market === book.market).length === 1),
      siblings: siblingRows(value.event, "", new Set([course])).map(sibling => ({
        condition: sibling.condition_id, marketName: sibling.market_name,
        outcome0: sibling.outcome_0_condition, outcome1: sibling.outcome_1_condition,
      })),
    }];
  });
  const stats = { received: upcoming.length + nextPage.length + today.length + recently.length, valid: all.length, linked: input.length,
    ambiguous: report.ambiguousFixtureIds.length };
  if (preview) return { ...stats, written: 0, preview: true };
  const results = all.filter(row => row.status === "finished" || row.status === "cancelled" || row.status === "postponed");
  const { data, error } = await db.rpc("sevenx_import_cito_markets", { incoming: input, previously_linked_results: results });
  if (error) throw new Error(`Falha ao gravar partidas Cito do 7x: ${error.message}`);
  return { ...stats, ...data, polymarketLive: events.filter(event => obj(event).live === true && obj(event).ended !== true).length };
}
