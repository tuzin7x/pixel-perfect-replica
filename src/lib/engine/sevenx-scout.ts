type MapSample = { mapName:string; mapNameCanonical?:string; wins:number; played:number; latestPlayedAt?:string };
type TeamMaps = {maps:MapSample[];economy?:Record<string,number>};
type Roster = {players?:{playerId:string;playerName?:string;playerNickname?:string}[];partial?:boolean};
type RosterMove = {playerId:string;playerName:string;changeType:string;effectiveAt:string;detectedAt:string;confidence:string};
type Transfer = {playerName:string;fromTeamName?:string;toTeamName?:string;transferDate?:string;detectedAt?:string};
type Trend = {matches:number;matchWins:number;periodEnd:string};
type Sourced<T> = {at:string;data:T};
type Team = {
  "team-maps"?:Sourced<TeamMaps>;
  roster?:Sourced<Roster>;
  "roster-changes"?:Sourced<{changes:RosterMove[]}>;
  transfers?:Sourced<{transfers:Transfer[]}>;
  trends?:Sourced<{trends:Trend[]}>;
};
type Game = {map?:string;players?:{teamId:string;playerName:string;kills?:number;deaths?:number;adr?:number}[];
  rounds?:{round:number;winnerTeamId?:string;firstKillTeamId?:string}[];
  events?:{type?:string;actor?:{teamId?:string};weapon?:string}[];
  economy?:{teamId:string;rounds?:{equipmentValue?:number;startMoney?:number}[]}[]};
type Career = {playerNickname:string;totals?:{rating?:number;maps?:number}};
type Leader = {playerName?:string;teamName?:string;openingDuelSuccessRate?:number;clutchesWon?:number;utilityPerMap?:number;pistolRoundsWon?:number;pistolRoundsPlayed?:number};
export type CitoScout = {
  team1?:Team; team2?:Team; lastGame1?:Game; lastGame2?:Game; careers1?:Career[]; careers2?:Career[];
  event?:{
    participants?:Sourced<{teams:{teamId:string;seed?:number;status?:string}[]}>;
    schedule?:Sourced<{matches:{id:string;startsAt:string;stageName?:string}[]}>;
  };
  pool?:Sourced<{pool:{slug:string;name:string}[]}>;
  advanced?:Record<string,Leader[]>;
};

const mapKey=(value:string)=>value.toLowerCase().replace(/^de_/,"").replace(/[^a-z0-9]/g,"");

export function scoutedMap(team: Team|undefined,map:string,cutoff:number) {
  const data=team?.["team-maps"];
  if(!data||!(Date.parse(data.at)<=cutoff))return null;
  return data.data.maps.find(entry=>mapKey(entry.mapNameCanonical??entry.mapName??"")===mapKey(map)&&
    Number.isInteger(entry.played)&&Number.isInteger(entry.wins)&&entry.played>=3&&entry.wins>=0&&entry.wins<=entry.played&&
    (!entry.latestPlayedAt||Date.parse(entry.latestPlayedAt)<cutoff))??null;
}

function knownDate(value:string|undefined,cutoff:number,days:number) {
  const t=Date.parse(value??"");
  return t<=cutoff&&t>=cutoff-days*86400000;
}

function moves(team:Team|undefined,cutoff:number) {
  const feed=team?.["roster-changes"];
  if(!feed||!(Date.parse(feed.at)<=cutoff))return [];
  const roster=team?.roster;
  if(!roster||!(Date.parse(roster.at)<=cutoff)||roster.data.partial)return [];
  const active=new Set(roster.data.players?.map(player=>player.playerId).filter(Boolean));
  if(active.size!==5)return [];
  return feed.data.changes.filter(x=>knownDate(x.effectiveAt,cutoff,14)&&knownDate(x.detectedAt,cutoff,14)&&
    ["medium","high"].includes(x.confidence?.toLowerCase())&&
    (x.changeType==="join"&&active.has(x.playerId)||x.changeType==="leave"&&!active.has(x.playerId)));
}

export function rosterUncertainty(scout:CitoScout|undefined,cutoff:number) {
  const identities=new Set([scout?.team1,scout?.team2].flatMap(team=>moves(team,cutoff).map(move=>move.playerId)));
  // Changes increase uncertainty in the old team rating in either direction.
  return Math.min(.18,identities.size*.045);
}

export function showCitoScout(scout:CitoScout|undefined,cutoff:number,names:[string,string],ids:[string|null,string|null],match:string) {
  if(!scout)return [];
  const facts:string[]=[];
  [scout.team1,scout.team2].forEach((team,i)=>{
    if(!team)return;
    const name=names[i];
    const changes=moves(team,cutoff).slice(0,3);
    if(changes.length)facts.push(`${name} · Elenco Cito: ${changes.map(x=>`${x.playerName} (${x.changeType==="join"?"entrou":"saiu"})`).join(", ")}.`);
    else{
      const transfers=team.transfers?.data.transfers.filter(t=>knownDate(t.transferDate,cutoff,30)&&knownDate(t.detectedAt,cutoff,30)).slice(0,2);
      if(transfers?.length)facts.push(`${name} · Transferências Cito: ${transfers.map(x=>[x.playerName,x.fromTeamName,x.toTeamName].filter(Boolean).join(" → ")).join(", ")}.`);
    }
    const trend=team.trends?.data.trends.find(t=>t.matches>=3&&Date.parse(t.periodEnd)<=cutoff);
    if(trend)facts.push(`${name} · Tendência Cito: ${trend.matchWins}/${trend.matches} vitórias no período registrado.`);
    const pool=new Set(scout.pool?.data.pool.map(map=>mapKey(map.slug??map.name??"")));
    const top=team["team-maps"]?.data.maps.filter(m=>m.played>=3&&(!pool.size||pool.has(mapKey(m.mapNameCanonical??m.mapName??""))))
      .sort((a,b)=>b.played-a.played).slice(0,2);
    if(top?.length)facts.push(`${name} · Mapas mais jogados: ${top.map(m=>`${m.mapName} ${m.wins}/${m.played} vitórias`).join(" · ")}.`);
    const economy=team["team-maps"]?.data.economy;
    if(economy){
      const pairs=[["pistols","pistol"],["ecos","eco"],["force buys","force"],["compras completas","fullBuy"]]
        .filter(([,key])=>economy[key+"Rounds"]>0&&Number.isFinite(economy[key+"Wins"]));
      if(pairs.length)facts.push(`${name} · Cito: ${pairs.map(([label,key])=>economy[key+"Wins"]+"/"+economy[key+"Rounds"]+" "+label).join(" · ")}.`);
    }
    const career=(i===0?scout.careers1:scout.careers2)?.filter(p=>(p.totals?.maps??0)>=5&&Number.isFinite(p.totals?.rating)).slice(0,2);
    if(career?.length)facts.push(`${name} · Carreira Cito: ${career.map(p=>`${p.playerNickname} ${p.totals!.rating!.toFixed(2)} de rating (${p.totals!.maps} mapas)`).join(" · ")}.`);
    const game=i===0?scout.lastGame1:scout.lastGame2;
    if(game?.map){
      const rounds=(game.rounds??[]).filter(r=>r.winnerTeamId);
      const opened=rounds.filter(r=>ids[i]&&r.firstKillTeamId===ids[i]);
      const afterOpening=opened.filter(r=>r.winnerTeamId===ids[i]).length;
      const player=(game.players??[]).filter(p=>ids[i]&&p.teamId===ids[i]&&Number.isFinite(p.adr))
        .sort((a,b)=>(b.adr??0)-(a.adr??0))[0];
      const economyRows=(game.economy??[]).filter(p=>ids[i]&&p.teamId===ids[i])
        .flatMap(p=>(p.rounds??[]).map(r=>r.equipmentValue)).filter((v):v is number=>typeof v==="number"&&Number.isFinite(v));
      const events=(game.events??[]).filter(e=>ids[i]&&e.actor?.teamId===ids[i]);
      const performance=[
        rounds.length>0&&`${rounds.filter(r=>r.winnerTeamId===ids[i]).length}/${rounds.length} rounds ganhos`,
        opened.length>0&&`${afterOpening}/${opened.length} rounds ganhos após o primeiro abate`,
        player&&`${player.playerName} ${player.adr?.toFixed(1)} ADR`,
        economyRows.length>0&&`equipamento médio US$ ${Math.round(economyRows.reduce((sum,v)=>sum+v,0)/economyRows.length)} por jogador/round`,
        events.length>0&&`${events.length} eventos atribuídos ao time`,
      ].filter(Boolean);
      if(performance.length)facts.push(`${name} · ${game.map} anterior (Cito): ${performance.join(" · ")}.`);
    }
  });
  const teams=scout.event?.participants?.data.teams.filter(t=>ids.includes(t.teamId));
  const fixture=scout.event?.schedule?.data.matches.find(s=>s.id===match);
  if(teams?.length||fixture)facts.push(`Cito · ${teams?.length??0}/2 adversários aparecem nos participantes da edição${fixture?.stageName?` · fase ${fixture.stageName}`:""}.`);
  const advanced=Object.values(scout.advanced??{}).flat();
  const duels=advanced.find(x=>x.playerName&&Number.isFinite(x.openingDuelSuccessRate));
  const clutch=advanced.find(x=>x.playerName&&Number.isFinite(x.clutchesWon));
  const utility=advanced.find(x=>x.playerName&&Number.isFinite(x.utilityPerMap));
  const success=duels?.openingDuelSuccessRate??0;
  if(duels||clutch||utility)facts.push([duels&&`Abertura ${duels.playerName} · ${(success<=1?100*success:success).toFixed(1)}% de sucesso`,
    clutch&&`Clutch ${clutch.playerName}: ${clutch.clutchesWon} vitórias`,
    utility&&`Utilitária ${utility.playerName} · ${utility.utilityPerMap?.toFixed(1)} por mapa`].filter(Boolean).join(" · ")+".");
  return facts;
}
