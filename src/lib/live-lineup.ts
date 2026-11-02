import type { CitoScoreboard } from "./cito-view";

/**
 * These names must come from a match's live scoreboard, not its wider team
 * roster. Do not guess five starters by slicing a list of 6+ substitutes.
 */
export type ConfirmedLiveLineup = {
  teamId: string;
  teamName: string;
  players: { id: string | null; nickname: string; imageUrl: string | null }[];
};

export type ConfirmedLiveLineups = {
  teams: [ConfirmedLiveLineup, ConfirmedLiveLineup];
  observedAt: string;
};

export function confirmedLineupsFromScoreboard(
  scoreboard: CitoScoreboard,
  observedAt: string,
): ConfirmedLiveLineups | null {
  if (scoreboard.teams.length !== 2) return null;
  const teams: ConfirmedLiveLineup[] = [];

  for (const team of scoreboard.teams) {
    if (!team.id || !team.name) return null;
    const byId = new Map<string, { id: string | null; nickname: string; imageUrl: string | null }>();
    for (const player of scoreboard.players) {
      if (player.teamId !== team.id || !player.nick || player.nick === "Jogador") continue;
      const key = player.id || player.nick.trim().toLocaleLowerCase();
      if (!byId.has(key)) byId.set(key, { id: player.id, nickname: player.nick, imageUrl: player.imageUrl });
    }
    // Only exactly five identified scoreboard participants are confirmed.
    // Some sources include substitutes and coaches: never silently pick five.
    if (byId.size !== 5) return null;
    teams.push({ teamId: team.id, teamName: team.name, players: [...byId.values()] });
  }
  return { teams: [teams[0]!, teams[1]!], observedAt };
}

/** Align Cito's side order with the PandaScore match, including reversed sides. */
export function orderLineupsForMatch(
  lineups: ConfirmedLiveLineups | null,
  leftName: string,
  rightName: string,
): [ConfirmedLiveLineup, ConfirmedLiveLineup] | null {
  if (!lineups) return null;
  const normalize = (name: string) => name.toLocaleLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "").replace(/^the/, "");
  const [first, second] = lineups.teams;
  if (!first || !second) return null;
  if (normalize(first.teamName) === normalize(leftName) &&
      normalize(second.teamName) === normalize(rightName)) return [first, second];
  if (normalize(first.teamName) === normalize(rightName) &&
      normalize(second.teamName) === normalize(leftName)) return [second, first];
  return null;
}


type Portrait = { id:string|null;teamId:string;nickname:string;imageUrl:string };

/** Add portraits to live-confirmed participants only, never create new players. */
export function enrichConfirmedLineups(
  live: ConfirmedLiveLineups,
  portraits: Portrait[],
): ConfirmedLiveLineups {
  const canonical=(name:string)=>name.normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLocaleLowerCase().replace(/[^a-z0-9]/g,"");
  return {
    ...live,
    teams: live.teams.map(team=>({
      ...team,
      players:team.players.map(player=>{
        const match=portraits.find(photo=>photo.teamId===team.teamId && (
          player.id && photo.id && player.id===photo.id ||
          canonical(photo.nickname)===canonical(player.nickname)));
        return {...player,imageUrl:player.imageUrl??match?.imageUrl??null};
      }),
    })) as [ConfirmedLiveLineup,ConfirmedLiveLineup],
  };
}
