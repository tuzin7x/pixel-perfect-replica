type MapSample = { mapName:string; mapNameCanonical?:string; wins:number; played:number; latestPlayedAt?:string };
type TeamMaps = {maps:MapSample[];economy?:Record<string,number>};
type Roster = {players?:{playerId:string;playerName?:string;playerNickname?:string}[];partial?:boolean};
type RosterMove = {playerId:string;playerName:string;changeType:string;effectiveAt:string;detectedAt:string;confidence:string};
type Transfer = {transferKey?:string;playerName:string;fromTeamId?:string;fromTeamName?:string;toTeamId?:string;
  toTeamName?:string;transferDate?:string;detectedAt?:string};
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
type Leader = {playerId?:string;teamId?:string;playerName?:string;teamName?:string;openingDuelSuccessRate?:number;
  openingDuelAttempts?:number;clutchAttempts?:number;clutchesWon?:number;utilityPerMap?:number;maps?:number;
  pistolRoundsWon?:number;pistolRoundsPlayed?:number};
type BracketMatch = {id?:string;matchId?:string;winnerType?:string;loserType?:string;teams?:{id?:string;placeholder?:boolean}[]};
type Bracket = {matches?:BracketMatch[];swiss?:{format?:string;buckets?:{record?:string;matches?:BracketMatch[]}[]}};
export type CitoScout = {
  team1?:Team; team2?:Team; lastGame1?:Game; lastGame2?:Game; careers1?:Career[]; careers2?:Career[];
  transferFeed?:Transfer[];
  event?:{
    participants?:Sourced<{teams:{teamId:string;seed?:number;status?:string}[]}>;
    schedule?:Sourced<{matches:{id:string;startsAt:string;stageName?:string}[]}>;
    standings?:Sourced<{teams:{teamId:string;seed?:number;placement?:number}[]}>;
    bracket?:Sourced<Bracket>;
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

/** Hypotheses for paired pre-kickoff evaluation. The entry engine uses its existing sporting estimate. */
export function scoutingCandidates(scout:CitoScout|undefined,ids:[string|null,string|null],prior:number,cutoff:number) {
  if(!scout||!(prior>0&&prior<1))return null;
  const result:Record<string,number>={};
  const average=(values:number[])=>values.reduce((sum,value)=>sum+value,0)/values.length;
  const ratio=(a:number|undefined,b:number|undefined,min:number)=>{
    if(typeof a!=="number"||typeof b!=="number"||!Number.isFinite(a)||!Number.isFinite(b)||a<0||a>b||b<min)return null;
    return (a+2)/(b+4);
  };
  function compare(key:string,a:number|null,b:number|null,scale:number){
    if(a===null||b===null||!Number.isFinite(a)||!Number.isFinite(b))return;
    const change=Math.max(-.15,Math.min(.15,(a-b)*scale));
    result[key]=1/(1+Math.exp(-(Math.log(prior/(1-prior))+change)));
  }
  const lookup=(team:Team|undefined)=>{
    const trends=team?.trends?.data.trends.filter(t=>Date.parse(t.periodEnd)<=cutoff);
    const trend=trends?.sort((a,b)=>Date.parse(b.periodEnd)-Date.parse(a.periodEnd))[0];
    const economy=team?.["team-maps"]?.data.economy;
    return {trend:ratio(trend?.matchWins,trend?.matches,10),pistol:ratio(economy?.pistolWins,economy?.pistolRounds,20),
      eco:ratio(economy?.ecoWins,economy?.ecoRounds,20)};
  };
  const a=lookup(scout.team1),b=lookup(scout.team2);
  compare("forma",a.trend,b.trend,.3);
  compare("pistol",a.pistol,b.pistol,.35);
  compare("economia",a.eco,b.eco,.3);
  const rating=(players:Career[]|undefined)=>{
    const usable=(players??[]).flatMap(p=>typeof p.totals?.rating==="number"&&(p.totals.maps??0)>=20?[p.totals.rating]:[]);
    return usable.length>=3?average(usable):null;
  };
  compare("carreira",rating(scout.careers1),rating(scout.careers2),.35);
  const teams=[scout.team1,scout.team2];
  const leaders=(key:string,value:(p:Leader)=>number|null)=>ids.map((id,i)=>{
    const roster=new Set(teams[i]?.roster?.data.players?.map(p=>p.playerId));
    if(!id||roster.size!==5)return null;
    const readings=(scout.advanced?.[key]??[]).flatMap(p=>{
      const score=p.teamId===id&&p.playerId&&roster.has(p.playerId)?value(p):null;
      return score===null?[]:[score];
    });
    return readings.length>=3?average(readings):null;
  });
  for(const [signal,observations] of Object.entries({
    abertura:leaders("opening",p=>typeof p.openingDuelSuccessRate==="number"&&(p.openingDuelAttempts??0)>=30?
      (p.openingDuelSuccessRate>1?p.openingDuelSuccessRate/100:p.openingDuelSuccessRate):null),
    clutch:leaders("clutches",p=>ratio(p.clutchesWon,p.clutchAttempts,20)),
    utilitaria:leaders("utility",p=>typeof p.utilityPerMap==="number"&&(p.maps??0)>=20?p.utilityPerMap/50:null),
  }))compare(signal,observations[0],observations[1],.25);
  return Object.keys(result).length?{baseline:prior,variants:result}:null;
}

export function bracketImpact(bracket:Bracket|undefined,match:string,ids:[string|null,string|null]) {
  if(!bracket||!match||!ids[0]||!ids[1]||ids[0]===ids[1])return null;
  const same=(m:BracketMatch)=>{
    const id=m.id??(m.matchId&&/^\d+$/.test(m.matchId)?"cs2-match-"+m.matchId:m.matchId);
    const teams=m.teams?.filter(t=>!t.placeholder).map(t=>t.id)??[];
    return id===match&&teams.length===2&&ids.every(team=>teams.includes(team!));
  };
  if(bracket.swiss?.format==="swiss_16_teams_3_wins_advance_3_losses_eliminated"){
    const bucket=bracket.swiss.buckets?.find(item=>item.matches?.some(same));
    const record=/^([0-2]):([0-2])$/.exec(bucket?.record??"");
    if(record){
      const wins=Number(record[1]),losses=Number(record[2]);
      return `Swiss ${wins}–${losses} para os dois. ${wins===2?"Quem ganhar se classifica.":`Quem ganhar fica ${wins+1}–${losses}.`} ${losses===2?"Quem perder é eliminado.":`Quem perder fica ${wins}–${losses+1}.`}`;
    }
  }
  const game=bracket.matches?.find(same);
  if(!game)return null;
  const winner:Record<string,string>={"event winner":"Quem ganhar leva o título.","proceeds to next round":"Quem ganhar avança à próxima rodada.",
    qualified:"Quem ganhar se classifica."};
  const loser:Record<string,string>={eliminated:"Quem perder é eliminado.","moves to lower bracket":"Quem perder vai para a chave inferior."};
  return [winner[game.winnerType?.toLowerCase()??""],loser[game.loserType?.toLowerCase()??""]].filter(Boolean).join(" ")||null;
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
      const transfers=Array.from(new Map([...(team.transfers?.data.transfers??[]),...(scout.transferFeed??[])]
        .filter(t=>ids[i]&&(t.fromTeamId===ids[i]||t.toTeamId===ids[i])&&t.transferKey&&
          knownDate(t.transferDate,cutoff,30)&&knownDate(t.detectedAt,cutoff,30)).map(t=>[t.transferKey,t])).values()).slice(0,2);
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
  const impact=bracketImpact(scout.event?.bracket?.data,match,ids);
  if(impact)facts.unshift("Cito · Chave oficial. "+impact);
  else {
    const standings=scout.event?.standings?.data.teams.filter(t=>ids.includes(t.teamId)&&Number.isFinite(t.seed));
    if(standings?.length)facts.push("Cito · Seeds oficiais: "+standings.map(t=>names[ids.indexOf(t.teamId)]+" #"+t.seed).join(" · ")+".");
  }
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
