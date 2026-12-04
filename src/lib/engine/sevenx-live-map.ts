type Side = "CT" | "TR";
type Player = { team?: string; side?: string; alive?: boolean | null; hp?: number; kills?: number; deaths?: number;
  adr?: number; weapon?: string | null; armor?: number | null; money?: number | null; helmet?: boolean | null;
  defuse_kit?: boolean | null };
type RoundEvent = { kind?: string; official?: boolean; round_number?: number; actor?: string };
type Input = {
  a: number; b: number; round: number; teams: [string, string];
  players: Player[]; events: RoundEvent[]; bomb: boolean;
  clock?: number | null;
  bombClock?: number | null;
  defusing?: boolean | null;
  defuseClock?: number | null;
};

function sideName(value?: string): Side | undefined {
  const name = value?.toUpperCase().replace(/[ _-]/g, "");
  if (name === "CT" || name === "COUNTERTERRORIST") return "CT";
  if (name === "T" || name === "TR" || name === "TERRORIST") return "TR";
}

function valueBetween(value: number | null | undefined, low: number, high: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;
}

const bounded = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const opposite = (side: Side): Side => side === "CT" ? "TR" : "CT";

function weaponPower(weapon?: string | null) {
  const name=weapon?.toLowerCase().replace(/^weapon_/,"").replace(/[^a-z0-9]/g,"");
  if(!name)return null;
  if(/^(ak47|m4a1|m4a1s|m4a1silencer|m4a4|awp|aug|sg553|galil|galilar|famas|scar20|g3sg1)$/.test(name))return 1;
  if(/^(mp[579]|mp5sd|mac10|ump45|p90|bizon|ppbizon|nova|xm1014|mag7|sawedoff|negev|m249|ssg08)$/.test(name))return .65;
  if(/^(usp|usps|uspsilencer|glock|glock18|p2000|hkp2000|p250|deagle|deserteagle|tec9|fiveseven|cz75|cz75auto|elite|dualberettas|revolver|r8)$/.test(name))return .3;
  return null;
}

/** Live map estimate from sports telemetry. The caller supplies only fresh, map-aligned snapshots. */
export function sevenxLiveMap(input: Input) {
  const { a, b, round, teams, players, events, bomb } = input;
  if (![a, b].every(score => Number.isInteger(score) && valueBetween(score, 0, 200))) return null;
  const played = a + b;
  const regulation = Math.min(a, b) < 12;
  const offset = regulation ? 0 : 12 + 3 * Math.floor((Math.min(a, b) - 12) / 3);
  const winAt = regulation ? 13 : offset + 4;
  if (a >= winAt || b >= winAt) return null;

  const groups = teams.map(team => players.filter(player => player.team === team));
  const votes = new Set<Side>();
  groups.forEach((group, index) => group.forEach(player => {
    const side = sideName(player.side);
    if (side) votes.add(index === 0 ? side : opposite(side));
  }));
  const aligned = round === played + 1;
  const currentSide = aligned && votes.size === 1 ? [...votes][0] : undefined;
  const remainingOnSide = (regulation ? 12 : 3) - (regulation ? played % 12 : (played - 24) % 3);
  const willSwap = !!currentSide && (regulation ? played < 12 : played - 2 * offset < 3);

  // Only official results explicitly attributed to CT/TR establish a side advantage.
  const sideResults = new Map<number, Side>();
  for (const event of events) {
    const index = teams.findIndex(team => team === event.actor);
    let inferred: Side | undefined;
    if (currentSide && valueBetween(event.round_number, 1, 24) && round <= 24 && index >= 0) {
      const sameHalf = (event.round_number <= 12) === (round <= 12);
      inferred = sameHalf === (index === 0) ? currentSide : opposite(currentSide);
    }
    const side = sideName(event.actor) ?? inferred;
    if (event.kind === "round" && event.official && side && Number.isInteger(event.round_number) &&
        valueBetween(event.round_number, 1, played)) sideResults.set(event.round_number, side);
  }
  const ctWins = [...sideResults.values()].filter(side => side === "CT").length;
  const sideBoost = bounded((ctWins + 6) / (sideResults.size + 12) - .5, -.13, .13);
  const stats = groups.map(group => group.filter(p => valueBetween(p.kills, 0, 200) && valueBetween(p.deaths, 0, 200)));
  const performance = played >= 3 && stats.every(group => group.length >= 4);
  const differential = (group: Player[]) => group.reduce((sum, p) => sum + (p.kills! - p.deaths!), 0) / group.length;
  const momentum = performance ? bounded((differential(stats[0]) - differential(stats[1])) / ((played + 6) * 2), -.075, .075) : 0;
  const base = .5 + momentum;
  const rate = (side?: Side) => bounded(base + (side === "CT" ? sideBoost : side === "TR" ? -sideBoost : 0), .15, .85);
  const living = groups.map(group => group.filter(p => p.alive === true || (p.alive == null && valueBetween(p.hp, 1, 100))));
  const completeRoster = groups.every(group => group.length >= 4 && group.length <= 5 &&
    group.every(p => typeof p.alive === "boolean" || valueBetween(p.hp, 0, 100)));
  const observingRound = aligned && completeRoster && living.every(group => group.length > 0) &&
    !events.some(event => event.kind === "round" && event.round_number === round);
  const hpFraction = (group: Player[]) => group.reduce((sum, p) => sum + (valueBetween(p.hp, 0, 100) ? p.hp : 100), 0) / 500;
  const weapons=living.map(group=>group.map(p=>weaponPower(p.weapon)));
  const loadout=observingRound&&weapons.every(group=>group.every(value=>value!==null))?
    weapons.map(group=>group.reduce<number>((sum,value)=>sum+(value??0),0)/group.length):null;
  const equipmentEdge=loadout? .055*(loadout[0]-loadout[1]):0;
  const protection=observingRound&&living.every(group=>group.every(p=>valueBetween(p.armor,0,100)&&typeof p.helmet==="boolean"))?
    living.map(group=>group.reduce((sum,p)=>sum+p.armor!/100+.25*Number(p.helmet),0)/(group.length*1.25)):null;
  const armorEdge=protection?.length? .035*(protection[0]-protection[1]):0;
  const sameSidesNext=!!currentSide&&remainingOnSide>1;
  const bank=observingRound&&sameSidesNext&&groups.every(group=>group.length===5&&group.every(p=>valueBetween(p.money,0,16000)))?
    groups.map(group=>group.reduce((sum,p)=>sum+p.money!,0)):null;
  const bankEdge=bank?.length?bounded((bank[0]-bank[1])/20000,-1,1)*.045:0;
  const roundEdge = observingRound ? .14 * (living[0].length - living[1].length) +
    .13 * (hpFraction(living[0]) - hpFraction(living[1])) + equipmentEdge + armorEdge : 0;
  let bombRead:"short"|"defusing"|"window"|null=null;
  let objectiveEdge=0,clockEdge=0;
  if(observingRound&&currentSide){
    const ct=living[currentSide==="CT"?0:1];
    const trSign=currentSide==="TR"?1:-1;
    if(bomb){
      objectiveEdge=trSign*.12;
      if(valueBetween(input.bombClock,0,60)){
        const completion=input.defusing===true&&valueBetween(input.defuseClock,0,15)?input.defuseClock:null;
        const kit=ct.some(p=>p.defuse_kit===true);
        const knownKits=kit||ct.every(p=>typeof p.defuse_kit==="boolean");
        const minimum=completion??(input.defusing===false&&knownKits?(kit?5:10):null);
        if(minimum!==null){
          if(input.bombClock+1<minimum){bombRead="short";objectiveEdge=trSign*.28;}
          else if(completion!==null&&input.bombClock>=completion+2){bombRead="defusing";objectiveEdge=-trSign*.07;}
          else if(completion===null&&input.bombClock>=minimum+2){bombRead="window";}
        }
      }
    }else if(living.some(group=>group.length<4)&&valueBetween(input.clock,1,12)){
      clockEdge=-trSign*(13-input.clock)*.007;
    }
  }

  // MR12, then MR3 overtime. With no observed side for a future block, use a neutral side adjustment.
  const memo = new Map<string, number>();
  function solve(x: number, y: number, target: number, tied: number, tiedValue: number, probability: (step: number) => number): number {
    if (x >= target) return 1;
    if (y >= target) return 0;
    if (x === tied && y === tied) return tiedValue;
    const key = x + ":" + y;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const p = probability(x + y);
    const chance = p * solve(x + 1, y, target, tied, tiedValue, probability) +
      (1 - p) * solve(x, y + 1, target, tied, tiedValue, probability);
    memo.set(key, chance);
    return chance;
  }
  const overtimeWin = solve(0, 0, 4, 3, 0, () => base);
  memo.clear();
  const overtimeTie = solve(0, 0, 4, 3, 1, () => base) - overtimeWin;
  const overtime = overtimeWin / (1 - overtimeTie);
  memo.clear();
  const probability = (step: number) => {
    const elapsed = step - (played - 2 * offset);
    const side = !currentSide || elapsed < remainingOnSide || !willSwap ? currentSide : opposite(currentSide);
    return bounded(rate(side) + (elapsed===0?roundEdge+objectiveEdge+clockEdge:elapsed===1?bankEdge:0),.025,.975);
  };
  const chance = solve(a - offset, b - offset, regulation ? 13 : 4, regulation ? 12 : 3, overtime, probability);
  const nextSide = willSwap && currentSide ? opposite(currentSide) : undefined;
  return { chance, currentSide, nextSide, remainingOnSide, performance, observingRound,
    alive: observingRound ? living.map(group => group.length) : null,
    hp: observingRound ? groups.map(group=>Math.round(hpFraction(group)*500)) : null,
    equipmentEdge, armorEdge, bank, bankEdge, clockEdge, bombRead, momentum, bombUsed: objectiveEdge!==0,
    nextSideEdge: nextSide && sideResults.size >= 3 ? Math.sign(rate(nextSide) - rate(currentSide)) : 0 };
}
