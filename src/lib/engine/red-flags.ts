/**
 * Bandeiras vermelhas pré-jogo (pure, deterministic). DISPLAY AND AUDIT ONLY:
 * they are frozen with the recorded pick (`inputs.redFlags`) and shown on the
 * card and the match page, but never change the picked side, a gate or a
 * threshold. Every input is as of `asOf` (the recording moment, never after
 * kickoff): roster observations later than `asOf` and fixtures inserted later
 * are not seen. Odds never enter.
 *
 * Checks per team:
 * - roster_incomplete: fewer than 5 distinct players in the latest PandaScore
 *   roster observation up to `asOf` (no observation = "não encontrado").
 * - roster_changed (v2, owner report 2026-11-11): a change that MUST reach the
 *   five who play, among the rosters (>= 5 players) of the last 14 days,
 *   counting the roster in force when the window opened. PandaScore lists the
 *   whole roster, bench included, and does not say who starts; so between two
 *   consecutive rosters a change is flagged only when the bench cannot absorb
 *   it: more players left than the old roster had beyond five (a starter
 *   certainly left), or more players arrived than the new roster has beyond
 *   five (a newcomer certainly plays). A reserve leaving a six-player roster
 *   (v1 flagged it: "chopper" leaving Spirit's bench) is not a flag.
 * - schedule_overlap: another fixture of the same team (any status except
 *   cancelled) whose start is closer to this kickoff than a series lasts:
 *   an earlier game closer than ITS duration (it may still be running), a
 *   later game closer than THIS fixture's duration (BO1 2h, BO3 5h, BO5 8h).
 * Per fixture:
 * - decisive_stage: `matchImportance(...).level === "decisiva"`.
 */
import type {MatchImportance} from "./match-importance";

export const RED_FLAGS_VERSION="red-flags-v2";
export const ROSTER_CHANGE_WINDOW_MS=14*86400_000;
const HOUR=3600_000;
/** Same result-availability durations the shadow models use. */
export function seriesDurationMs(format:string|null|undefined):number{
  const f=(format??"").toUpperCase();
  return f==="BO5"?8*HOUR:f==="BO3"?5*HOUR:2*HOUR;
}

export type RedFlagId="roster_incomplete"|"roster_changed"|"schedule_overlap"|"decisive_stage";
export type CheckState="flag"|"ok"|"unknown";
export type RedFlagCheck={id:RedFlagId;state:CheckState;detail:string;source:string;observedAt:string|null};
export type TeamRedFlags={teamId:string;checks:RedFlagCheck[]};
export type RedFlagsReport={
  version:string;asOf:string;
  team1:TeamRedFlags;team2:TeamRedFlags;
  match:RedFlagCheck[];
  /** Number of checks in state "flag" (team1 + team2 + match). */
  count:number;
  /** Set when a report frozen under an older rule had its roster_changed checks re-read
   * with this rule version, as of the same `asOf` (`recheckFrozenRoster`). */
  rosterRecheckedWith?:string;
};
export type RosterObservationRow={team_id:string;observed_at:string;player_ids:unknown};
export type ScheduleRow={id:string;team1Id:string|null;team2Id:string|null;scheduledAt:string|null;format?:string|null;status:string};
export type RedFlagsInput={
  matchId:string;team1Id:string;team2Id:string;kickoff:number;format:string|null;asOf:number;
  observations:readonly RosterObservationRow[];
  /** Teams whose roster history was fully loaded; others are reported "unknown". */
  rosterLoaded:(teamId:string)=>boolean;
  schedule:readonly ScheduleRow[];
  /** False when the schedule could not be read (overlap reported "unknown"). */
  scheduleLoaded:boolean;
  importance:MatchImportance|null;
  /** When the stage/tier behind `importance` was read from PandaScore
   * (`matches.fetched_at`): the date shown next to "Fase decisiva". */
  importanceReadAt?:string|null;
  /** Player nickname by stored player id (display only: names who left/joined in "Escalação mudou"). */
  playerName?:(playerId:string)=>string|null;
};

const ROSTER_SRC="PandaScore · observações de elenco";
const AGENDA_SRC="PandaScore · agenda (exceto canceladas)";
const iso=(t:number)=>new Date(t).toISOString();
const players=(raw:unknown):string[]|null=>Array.isArray(raw)
  ?[...new Set(raw.filter((v):v is string=>typeof v==="string"&&v.length>0))].sort():null;

function rosterChecks(teamId:string,x:RedFlagsInput):RedFlagCheck[]{
  if(!x.rosterLoaded(teamId))return [
    {id:"roster_incomplete",state:"unknown",detail:"Histórico de elenco não verificado (fonte truncada ou indisponível).",source:ROSTER_SRC,observedAt:null},
    {id:"roster_changed",state:"unknown",detail:"Histórico de elenco não verificado.",source:ROSTER_SRC,observedAt:null},
  ];
  const rows=x.observations.filter(r=>r.team_id===teamId)
    .map(r=>({at:Date.parse(r.observed_at),ids:players(r.player_ids)}))
    .filter((r):r is {at:number;ids:string[]}=>Number.isFinite(r.at)&&r.at<=x.asOf&&r.ids!==null)
    .sort((a,b)=>a.at-b.at);
  const latest=rows.at(-1);
  const incomplete:RedFlagCheck=!latest
    // No observation is missing DATA, not an incomplete roster (R10/R29: "não encontrado", never a red flag).
    // Owner report 2026-11-18: 34 of 104 teams of the next 48 h had no PandaScore roster stored and were all
    // shown as "Elenco incompleto"; none of the observed teams had fewer than 5 players.
    ?{id:"roster_incomplete",state:"unknown",detail:"Elenco não encontrado: nenhuma observação da PandaScore até a gravação.",source:ROSTER_SRC,observedAt:null}
    :{id:"roster_incomplete",state:latest.ids.length<5?"flag":"ok",
      detail:latest.ids.length+" jogadores na última observação",source:ROSTER_SRC,observedAt:iso(latest.at)};
  return [incomplete,rosterChangedCheck(rows,x.asOf,x.playerName)];
}

const plural=(n:number,one:string,many:string)=>n+" "+(n===1?one:many);
/** Players who left / arrived between two rosters and whether the bench could absorb it. */
export function rosterTransition(prev:readonly string[],next:readonly string[]):{left:number;joined:number;forced:boolean}{
  const a=new Set(prev),b=new Set(next);
  const left=[...a].filter(p=>!b.has(p)).length,joined=[...b].filter(p=>!a.has(p)).length;
  return {left,joined,forced:left>Math.max(0,a.size-5)||joined>Math.max(0,b.size-5)};
}
/** roster_changed (v2): see the file header. `rows` = one team's observations up to asOf, oldest first. */
/** "saiu fulano" / "entraram A e B" with nicknames; the plain count when any name is unknown. */
function movedText(ids:readonly string[],verbOne:string,verbMany:string,countOne:string,countMany:string,name?:(id:string)=>string|null):string{
  const names=name?ids.map(name):[];
  if(name&&ids.length&&names.every((n):n is string=>!!n))return (ids.length===1?verbOne:verbMany)+" "+(names as string[]).join(", ").replace(/, ([^,]*)$/," e $1");
  return plural(ids.length,countOne,countMany);
}
function rosterChangedCheck(rows:readonly {at:number;ids:string[]}[],asOf:number,playerName?:(id:string)=>string|null):RedFlagCheck{
  const from=asOf-ROSTER_CHANGE_WINDOW_MS;
  const before=rows.filter(r=>r.at<from).at(-1);
  const windowRows=[...(before?[before]:[]),...rows.filter(r=>r.at>=from)].filter(r=>r.ids.length>=5);
  if(!windowRows.length)return {id:"roster_changed",state:"unknown",detail:"Sem escalação completa observada nos últimos 14 dias.",source:ROSTER_SRC,observedAt:null};
  let forced:{left:number;joined:number;at:number;leftIds:string[];joinedIds:string[]}|null=null,bench:{left:number;joined:number;from:number;to:number}|null=null;
  for(let i=1;i<windowRows.length;i++){
    const p=windowRows[i-1]!,n=windowRows[i]!;
    if(p.ids.join(",")===n.ids.join(","))continue;
    const t=rosterTransition(p.ids,n.ids);
    if(t.forced)forced={left:t.left,joined:t.joined,at:n.at,
      leftIds:p.ids.filter(id=>!n.ids.includes(id)),joinedIds:n.ids.filter(id=>!p.ids.includes(id))};
    else bench={left:t.left,joined:t.joined,from:p.ids.length,to:n.ids.length};
  }
  const observedAt=iso(windowRows.at(-1)!.at);
  if(forced){
    const parts=[...(forced.left?[movedText(forced.leftIds,"saiu","saíram","jogador saiu","jogadores saíram",playerName)]:[]),
      ...(forced.joined?[movedText(forced.joinedIds,"entrou","entraram","entrou","entraram",playerName)]:[])];
    return {id:"roster_changed",state:"flag",detail:"Mudança entre os titulares nos últimos 14 dias: "+parts.join(" e ")+", mais do que o banco comporta",
      source:ROSTER_SRC,observedAt:iso(forced.at)};
  }
  if(bench)return {id:"roster_changed",state:"ok",
    detail:"Só o banco pode ter mudado nos últimos 14 dias (elenco de "+bench.from+" para "+bench.to+" jogadores): nenhuma troca obrigatória entre os cinco que jogam",
    source:ROSTER_SRC,observedAt};
  return {id:"roster_changed",state:"ok",detail:"1 escalação distinta nos últimos 14 dias",source:ROSTER_SRC,observedAt};
}

/** Display only (owner, 2026-11-18): a current-rule report keeps every state as recorded; a flagged
 * "Escalação mudou" gets the same check re-read as of the same `asOf` only to NAME who left and joined. */
function namedRosterChange(frozen:RedFlagsReport,observations:readonly RosterObservationRow[],rosterLoaded:(teamId:string)=>boolean,
  asOf:number,playerName:(playerId:string)=>string|null):RedFlagsReport{
  const flagged=(t:TeamRedFlags)=>t.checks.some(c=>c.id==="roster_changed"&&c.state==="flag")&&rosterLoaded(t.teamId);
  if(!flagged(frozen.team1)&&!flagged(frozen.team2))return frozen;
  const named=(t:TeamRedFlags):TeamRedFlags=>{
    if(!flagged(t))return t;
    const rows=observations.filter(r=>r.team_id===t.teamId)
      .map(r=>({at:Date.parse(r.observed_at),ids:players(r.player_ids)}))
      .filter((r):r is {at:number;ids:string[]}=>Number.isFinite(r.at)&&r.at<=asOf&&r.ids!==null)
      .sort((a,b)=>a.at-b.at);
    const fresh=rosterChangedCheck(rows,asOf,playerName);
    // Same rule and same data: only the wording changes. A disagreement keeps the recorded check.
    return {...t,checks:t.checks.map(c=>c.id==="roster_changed"&&fresh.state==="flag"?{...c,detail:fresh.detail}:c)};
  };
  return {...frozen,team1:named(frozen.team1),team2:named(frozen.team2)};
}

/**
 * A report frozen with a pick under an OLDER rule version keeps every check as recorded, except
 * roster_changed, which is re-read with the current rule from the observations up to the SAME
 * `asOf` (same information, corrected rule): v1 flagged a reserve leaving the roster. The stored
 * row is never rewritten; this is only what the card and the match page show.
 */
/** Display only: a frozen report recorded before 2026-11-18 shows a team with NO roster observation as a red flag
 * "Elenco incompleto". That was missing data, not a short roster, so it is read as "unknown" ("não encontrado").
 * The stored report is never rewritten. */
export function missingRosterAsUnknown(r:RedFlagsReport):RedFlagsReport{
  const stale=(c:RedFlagCheck)=>c.id==="roster_incomplete"&&c.state==="flag"&&c.observedAt===null;
  if(![...r.team1.checks,...r.team2.checks].some(stale))return r;
  const fix=(t:TeamRedFlags):TeamRedFlags=>({...t,checks:t.checks.map(c=>
    c.id==="roster_incomplete"&&c.state==="flag"&&c.observedAt===null?{...c,state:"unknown" as const}:c)});
  const team1=fix(r.team1),team2=fix(r.team2);
  return {...r,team1,team2,count:[...team1.checks,...team2.checks,...r.match].filter(c=>c.state==="flag").length};
}

export function recheckFrozenRoster(frozenRaw:RedFlagsReport,observations:readonly RosterObservationRow[],rosterLoaded:(teamId:string)=>boolean,
  playerName?:(playerId:string)=>string|null):RedFlagsReport{
  const frozen=missingRosterAsUnknown(frozenRaw);
  const asOf=Date.parse(frozen.asOf);
  if(!Number.isFinite(asOf))return frozen;
  if(frozen.version===RED_FLAGS_VERSION||frozen.rosterRecheckedWith===RED_FLAGS_VERSION)
    return playerName?namedRosterChange(frozen,observations,rosterLoaded,asOf,playerName):frozen;
  const redo=(t:TeamRedFlags):TeamRedFlags=>{
    if(!rosterLoaded(t.teamId))return t;
    const rows=observations.filter(r=>r.team_id===t.teamId)
      .map(r=>({at:Date.parse(r.observed_at),ids:players(r.player_ids)}))
      .filter((r):r is {at:number;ids:string[]}=>Number.isFinite(r.at)&&r.at<=asOf&&r.ids!==null)
      .sort((a,b)=>a.at-b.at);
    const fresh=rosterChangedCheck(rows,asOf,playerName);
    return {...t,checks:t.checks.map(c=>c.id==="roster_changed"?fresh:c)};
  };
  const team1=redo(frozen.team1),team2=redo(frozen.team2);
  const count=[...team1.checks,...team2.checks,...frozen.match].filter(c=>c.state==="flag").length;
  return {...frozen,team1,team2,count,rosterRecheckedWith:RED_FLAGS_VERSION};
}

function overlapCheck(teamId:string,x:RedFlagsInput):RedFlagCheck{
  if(!x.scheduleLoaded)return {id:"schedule_overlap",state:"unknown",detail:"Agenda não consultada.",source:AGENDA_SRC,observedAt:null};
  const own=seriesDurationMs(x.format);
  const hits=x.schedule.filter(m=>m.id!==x.matchId&&m.status!=="cancelled"&&
    (m.team1Id===teamId||m.team2Id===teamId)&&m.team1Id!==m.team2Id)
    .flatMap(m=>{
      const at=m.scheduledAt?Date.parse(m.scheduledAt):NaN;
      if(!Number.isFinite(at))return [];
      const gap=at-x.kickoff;
      const close=gap<0?-gap<seriesDurationMs(m.format):gap<own;
      return close?[{at,gap,format:m.format??null}]:[];
    }).sort((a,b)=>Math.abs(a.gap)-Math.abs(b.gap));
  const h=hits[0];
  if(!h)return {id:"schedule_overlap",state:"ok",detail:"Nenhum outro jogo dentro da duração da série",source:AGENDA_SRC,observedAt:iso(x.asOf)};
  const hours=Math.round(Math.abs(h.gap)/HOUR*10)/10;
  return {id:"schedule_overlap",state:"flag",
    detail:"Outro jogo"+(h.format?" "+h.format:"")+" "+String(hours).replace(".",",")+" h "+(h.gap<0?"antes":"depois")+" do início",
    source:AGENDA_SRC,observedAt:iso(h.at)};
}

export function redFlags(x:RedFlagsInput):RedFlagsReport{
  const team=(id:string):TeamRedFlags=>({teamId:id,checks:[...rosterChecks(id,x),overlapCheck(id,x)]});
  const t1=team(x.team1Id),t2=team(x.team2Id);
  const readAt=x.importanceReadAt&&Number.isFinite(Date.parse(x.importanceReadAt))?x.importanceReadAt:null;
  const match:RedFlagCheck[]=[x.importance
    ?{id:"decisive_stage",state:x.importance.level==="decisiva"?"flag":"ok",detail:x.importance.reasons.join(" · "),
      source:"PandaScore · fase e tier",observedAt:readAt}
    :{id:"decisive_stage",state:"unknown",detail:"Fase não encontrada.",source:"PandaScore · fase e tier",observedAt:readAt}];
  const count=[...t1.checks,...t2.checks,...match].filter(c=>c.state==="flag").length;
  return {version:RED_FLAGS_VERSION,asOf:iso(x.asOf),team1:t1,team2:t2,match,count};
}

export const RED_FLAG_LABELS:Record<RedFlagId,string>={
  roster_incomplete:"Elenco incompleto",
  roster_changed:"Escalação mudou",
  schedule_overlap:"Jogo colado na agenda",
  decisive_stage:"Fase decisiva",
};

/** Card chips (no numbers: the card's only numbers are the model/market cells). */
export function redFlagChips(r:RedFlagsReport|null|undefined,team1:string,team2:string):{id:string;label:string;long:string}[]{
  if(!r||!r.team1||!r.team2||!Array.isArray(r.match))return [];
  const out:{id:string;label:string;long:string}[]=[];
  for(const [t,name] of [[r.team1,team1],[r.team2,team2]] as const)
    for(const c of t.checks??[])if(c.state==="flag")
      out.push({id:c.id+":"+t.teamId,label:RED_FLAG_LABELS[c.id]+" · "+name,
        long:"Bandeira vermelha: "+RED_FLAG_LABELS[c.id]+" ("+name+"). Só alerta; não muda o palpite."});
  for(const c of r.match)if(c.state==="flag")
    out.push({id:c.id,label:RED_FLAG_LABELS[c.id],long:"Bandeira vermelha: "+RED_FLAG_LABELS[c.id]+". Só alerta; não muda o palpite."});
  return out;
}

/** Shape check for a report read back from `inputs.redFlags` (jsonb). */
export function isRedFlagsReport(v:unknown):v is RedFlagsReport{
  const r=v as RedFlagsReport|null;
  return !!r&&typeof r==="object"&&typeof r.version==="string"&&!!r.team1&&Array.isArray(r.team1.checks)&&
    !!r.team2&&Array.isArray(r.team2.checks)&&Array.isArray(r.match);
}
