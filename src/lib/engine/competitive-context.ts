import type {EloFixture} from "./elo";

/** Only verified fixture dates and resolved series. No fabricated player,
 * travel, preparation or exhaustion claims. We count calendar congestion,
 * not physiological fatigue. Historical result labels are never needed
 * to calculate today's load.
 */
export type TeamCalendar={
  last24h:number;last72h:number;last7d:number;
  /** Series (finished or scheduled, never cancelled) started in the 48h before
   * kickoff: the same 48h load window as the ensemble's context feature
   * (`series-lab.ts` load48h), shown next to rest. Display only. Optional: old
   * cached dossiers and frozen snapshots do not carry it. */
  last48h?:number;
  hoursSincePrevious:number|null;
};
export type MatchContext={
  team1:TeamCalendar;team2:TeamCalendar;
  meetings7d:number;meetings30d:number;
  h2h7d:{team1Wins:number;team2Wins:number;total:number};
  hasScheduleEvidence:boolean;
  evidence:string[];uncertainties:string[];
};
const HOUR=3600_000,DAY=24*HOUR;
/** 48h load window (same as the ensemble's `load48h` context feature). */
export const LOAD_WINDOW_MS=2*DAY;
const eventAt=(x:EloFixture)=>x.scheduledAt?Date.parse(x.scheduledAt):NaN;
export function competitiveContext(fixtures:EloFixture[],match:{
  id:string;team1Id:string;team2Id:string;scheduledAt:string;
}):MatchContext{
  const start=Date.parse(match.scheduledAt);
  const valid=Number.isFinite(start)&&match.team1Id!==match.team2Id&&
    !!match.team1Id&&!!match.team2Id;
  const earlier=valid?fixtures.filter(m=>m.id!==match.id&&
    m.team1Id&&m.team2Id&&m.team1Id!==m.team2Id&&
    ["finished","upcoming","live"].includes(m.status)&&
    Number.isFinite(eventAt(m))&&eventAt(m)<start&&start-eventAt(m)<=30*DAY):[];
  const forTeam=(id:string):TeamCalendar=>{
    const previous=earlier.filter(m=>m.team1Id===id||m.team2Id===id);
    const hours=previous.length?Math.round(10*(start-Math.max(...previous.map(eventAt)))/HOUR)/10:null;
    return {last24h:previous.filter(m=>start-eventAt(m)<=DAY).length,
      last48h:previous.filter(m=>start-eventAt(m)<=LOAD_WINDOW_MS).length,
      last72h:previous.filter(m=>start-eventAt(m)<=3*DAY).length,
      last7d:previous.filter(m=>start-eventAt(m)<=7*DAY).length,
      hoursSincePrevious:hours};
  };
  const t1=forTeam(match.team1Id),t2=forTeam(match.team2Id);
  const same=earlier.filter(m=>
    (m.team1Id===match.team1Id&&m.team2Id===match.team2Id)||
    (m.team1Id===match.team2Id&&m.team2Id===match.team1Id));
  const same7=same.filter(m=>start-eventAt(m)<=7*DAY);
  const results=same7.filter(m=>m.status==="finished"&&
    m.team1Score!==null&&m.team2Score!==null&&m.team1Score!==m.team2Score);
  let wins1=0,wins2=0;
  for(const row of results){
    const winner=row.team1Score!>row.team2Score!?row.team1Id:row.team2Id;
    if(winner===match.team1Id)wins1++;
    else if(winner===match.team2Id)wins2++;
  }
  const evidence=[
    "Jogos agendados nos 7 dias anteriores: "+t1.last7d+" x "+t2.last7d+".",
    "Jogos nas 24h anteriores: "+t1.last24h+" x "+t2.last24h+".",
    "Confrontos diretos nos últimos 7 dias: "+same7.length+
      "; placares confirmados: "+wins1+" a "+wins2+".",
  ];
  if(t1.hoursSincePrevious!==null&&t1.hoursSincePrevious<24)
    evidence.push("Equipe A tem outro compromisso registrado "+t1.hoursSincePrevious+"h antes deste jogo.");
  if(t2.hoursSincePrevious!==null&&t2.hoursSincePrevious<24)
    evidence.push("Equipe B tem outro compromisso registrado "+t2.hoursSincePrevious+"h antes deste jogo.");
  return {team1:t1,team2:t2,meetings7d:same7.length,
    meetings30d:same.length,h2h7d:{team1Wins:wins1,team2Wins:wins2,total:results.length},
    hasScheduleEvidence:valid&&earlier.length>0,
    evidence:valid?evidence:[],
    uncertainties:[
      "Acúmulo de jogos não comprova fadiga física ou mental.",
      "A agenda pode ter sido alterada; horários não são duração real das séries.",
      "Confrontos repetidos não garantem adaptação tática ou vantagem futura.",
    ]};
}

/** Agenda window added to the DISPLAYED rest/load factor (2026-11-09). */
export const AGENDA_WINDOW_MS=DAY;
export type AgendaRow={id:string;team1Id:string|null;team2Id:string|null;scheduledAt:string|null;status:string;format?:string|null};
/**
 * Display calendar for rest and load: the as-of finished history plus the
 * fixtures SCHEDULED in [kickoff-24h, kickoff) (any status except cancelled).
 * The as-of history drops same-day games (24h result embargo next to a
 * recorded model), which showed e.g. 71,8 h of rest for a team that plays a
 * BO3 at 18:00 and this BO1 at 19:30. A scheduled date never leaks a result:
 * agenda rows carry no score and count as scheduled, never as finished.
 * Display only: registered models keep their own features.
 * `windowMs` widens the agenda window only for the displayed 48h load
 * (`LOAD_WINDOW_MS`); rest keeps the documented 24h window.
 */
export function withRecentAgenda(history:readonly EloFixture[],agenda:readonly AgendaRow[],kickoff:number,
  windowMs:number=AGENDA_WINDOW_MS):EloFixture[]{
  const seen=new Set(history.map(h=>h.id));
  const extra=agenda.flatMap(a=>{
    const at=a.scheduledAt?Date.parse(a.scheduledAt):NaN;
    if(seen.has(a.id)||a.status==="cancelled"||!Number.isFinite(at)||at>=kickoff||kickoff-at>windowMs)return [];
    seen.add(a.id);
    return [{id:a.id,team1Id:a.team1Id,team2Id:a.team2Id,scheduledAt:a.scheduledAt,
      team1Score:null,team2Score:null,status:a.status==="live"?"live":"upcoming",format:a.format??null} as EloFixture];
  });
  return [...history,...extra];
}
