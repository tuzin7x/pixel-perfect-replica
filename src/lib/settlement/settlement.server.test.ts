import {describe,expect,it,vi} from "vitest";
import {findMaturedPicks} from "@/lib/bot-winrate.server";
import {settlePregameOpinions} from "@/lib/pregame-opinions.server";
import {resolveFinishedPredictions} from "./settlement.server";

const kickoff="2026-11-02T19:30:00Z";
const created="2026-11-02T18:00:00Z";
const match={id:"match",status:"finished",format:"bo3",scheduled_at:kickoff,
  team1_id:"A",team2_id:"B",team1_score:2,team2_score:1};
const prediction={id:"forecast",match_id:"match",created_at:created,team1_win_prob:.6,
  inputs_snapshot:{team1Id:"A",team2Id:"B",fixtureScheduledAt:kickoff}};
const bot={id:"bot",match_id:"match",prediction_id:"forecast",predicted_team_id:"A",
  created_at:created,scheduled_at:kickoff,odds_decimal:2,stake_units:1};
const opinion={id:"opinion",match_id:"match",picked_team_id:"A",team1_id:"A",team2_id:"B",
  recorded_at:created,scheduled_at:kickoff};

/** Small read/update fake: no external services or real competitive data. */
function database(
  rows:Record<string,any[]>,errors:Record<string,Error>={},
  updatedRows:Record<string,any[]>={},updateErrors:Record<string,unknown>={},
){
  const updates:Array<{table:string;patch:any}>=[];
  const selections:Array<{table:string;columns:string}>=[];
  const db={from:vi.fn((table:string)=>{
    let patch:any;
    let advanced=false;
    const q:any={
      select:(columns:string)=>{selections.push({table,columns});return q;},
      update:(value:any)=>{patch=value;return q;},
      eq:()=>q,lt:()=>q,lte:()=>q,gte:()=>q,is:()=>q,in:()=>q,
      or:()=>{advanced=true;return q;},order:()=>q,limit:()=>q,
      then:(resolve:(value:unknown)=>unknown)=>{
        if(patch)updates.push({table,patch});
        return Promise.resolve(resolve({
          data:advanced?[]:patch?(updatedRows[table]??rows[table]??[]):(rows[table]??[]),
          error:(patch?updateErrors[table]:null)??errors[table]??null,
        }));
      },
    };
    return q;
  })};
  return {db,updates,selections};
}

describe("official settlement uses immutable fixture identity",()=>{
  for(const ledger of ["bot_picks","pregame_opinions"] as const){
    const run=ledger==="bot_picks"?findMaturedPicks:settlePregameOpinions;
    const setup=(m:any,p:any=prediction)=>database({
      [ledger]:[ledger==="bot_picks"?bot:opinion],matches:[m],predictions:p?[p]:[],
    });
    it(`${ledger}: unknown postponement remains pending, later result settles`,async()=>{
      const delayed=setup({...match,status:"postponed",scheduled_at:null,
        team1_score:null,team2_score:null});
      expect(await run(delayed.db)).toBe(0);
      expect(delayed.updates).toEqual([]);
      const finished=setup({...match,scheduled_at:"2026-11-02T19:45:00Z"});
      expect(await run(finished.db)).toBe(1);
      expect(finished.updates[0]?.patch.outcome).toBe("won");
      expect(finished.selections.find(s=>s.table==="matches")?.columns).toContain("format");
    });
    it(`${ledger}: replaced opponent voids instead of scoring a different fixture`,async()=>{
      const state=setup({...match,team2_id:"C"});
      expect(await run(state.db)).toBe(1);
      expect(state.updates[0]?.patch.outcome).toBe("void");
      if(ledger==="bot_picks")expect(state.updates[0]?.patch.profit_units).toBe(0);
    });
    it(`${ledger}: finished partial BO3 score stays pending`,async()=>{
      const state=setup({...match,team1_score:1,team2_score:0});
      expect(await run(state.db)).toBe(0);
      expect(state.updates).toEqual([]);
    });
  }
  it("bot picks never recover missing or mismatched snapshot identity from current slots",async()=>{
    for(const saved of [[],[{...prediction,inputs_snapshot:{}}],[{...prediction,match_id:"other"}]]){
      const state=database({bot_picks:[bot],matches:[match],predictions:saved});
      expect(await findMaturedPicks(state.db)).toBe(0);
      expect(state.updates).toEqual([]);
    }
  });
  it("pregame opinion settlement does not overcount an already-claimed row",async()=>{
    const state=database({
      pregame_opinions:[opinion],matches:[match],
    },{}, {pregame_opinions:[]});
    expect(await settlePregameOpinions(state.db)).toBe(0);
    expect(state.updates).toHaveLength(1);
    expect(state.selections).toContainEqual({table:"pregame_opinions",columns:"id"});
  });
  it("a row refused by the DB guard stays pending without aborting the run",async()=>{
    const second={...opinion,id:"opinion2"};
    const state=database({pregame_opinions:[opinion,second],matches:[match]},{},{},
      {pregame_opinions:{code:"23514",message:"pregame_opinion_result_not_official"}});
    expect(await settlePregameOpinions(state.db)).toBe(0);
    expect(state.updates).toHaveLength(2);
    const other=database({pregame_opinions:[opinion],matches:[match]},{},{},
      {pregame_opinions:{code:"57014",message:"timeout"}});
    await expect(settlePregameOpinions(other.db)).rejects.toMatchObject({code:"57014"});
  });
  it("a pick refused by the DB guard is counted and reported by the settlement run, never silent (R20-R22)",async()=>{
    const second={...opinion,id:"opinion2"};
    const refusal={code:"23514",message:"pregame_opinion_result_not_official"};
    const stats={guardRefused:0};
    expect(await settlePregameOpinions(database({pregame_opinions:[opinion,second],matches:[match]},{},{},
      {pregame_opinions:refusal}).db,stats)).toBe(0);
    expect(stats.guardRefused).toBe(2);
    const {settlePendingLedgers}=await import("./settlement.server");
    const run=await settlePendingLedgers(database({pregame_opinions:[opinion,second],matches:[match]},{},{},
      {pregame_opinions:refusal}).db);
    expect(run.issues.filter(i=>i.startsWith("palpites: 2 recusado(s) pelo gatilho guard_pregame_opinion"))).toHaveLength(1);
  });
  it("bot settlement counts only rows actually updated when a parallel cron wins first",async()=>{
    // The stale reader sees a pending pick, but its conditional UPDATE returns
    // zero rows because another cron has already moved outcome from pending.
    const state=database({
      bot_picks:[bot],matches:[match],predictions:[prediction],
    },{}, {bot_picks:[]});
    expect(await findMaturedPicks(state.db)).toBe(0);
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]?.patch.outcome).toBe("won");
    expect(state.selections).toContainEqual({table:"bot_picks",columns:"id"});
  });
  it("a failed forecast read prevents bot settlement",async()=>{
    const state=database({bot_picks:[bot],matches:[match]}, {predictions:new Error("read failed")});
    await expect(findMaturedPicks(state.db)).rejects.toThrow("read failed");
    expect(state.updates).toEqual([]);
  });
  it("forecast scoring also rejects a finished but incomplete BO3",async()=>{
    const state=database({predictions:[prediction],matches:[{...match,team1_score:1,team2_score:0}]});
    expect(await resolveFinishedPredictions(state.db)).toEqual({resolved:0,skipped:{no_official_result:1}});
    expect(state.updates).toEqual([]);
    expect(state.selections.find(s=>s.table==="matches")?.columns).toContain("format");
  });
  // Shapes of the real rows 18f32402 and a8a5efe5 (2026-11-03/05): the provider
  // swapped team 1 <-> team 2 after the record and every run skipped them as
  // `team_reassigned` (10 rows, settlement log). Team ids shortened.
  it("forecast of the same pair in swapped slots resolves, scored from the snapshot's team 1",async()=>{
    const lost={id:"f-lost",match_id:"m-lost",created_at:"2026-11-03T15:07:04.350129+00:00",
      team1_win_prob:"0.5323220145654679",
      inputs_snapshot:{team1Id:"S1",team2Id:"S2",fixtureScheduledAt:"2026-11-03T18:00:00+00:00"}};
    const won={id:"f-won",match_id:"m-won",created_at:"2026-11-04T20:37:05.423301+00:00",
      team1_win_prob:"0.4923964010883769",
      inputs_snapshot:{team1Id:"W1",team2Id:"W2",fixtureScheduledAt:"2026-11-05T15:00:00+00:00"}};
    const replaced={id:"f-other",match_id:"m-other",created_at:created,team1_win_prob:.6,
      inputs_snapshot:{team1Id:"A",team2Id:"B",fixtureScheduledAt:kickoff}};
    const state=database({predictions:[lost,won,replaced],matches:[
      // slot 1 (the snapshot's team 2) wins 2-1: the snapshot's team 1 lost.
      {id:"m-lost",status:"finished",format:"BO3",scheduled_at:"2026-11-03T18:45:05+00:00",
        team1_id:"S2",team2_id:"S1",team1_score:2,team2_score:1},
      // slot 2 (the snapshot's team 1) wins 1-2, start moved 2h35 earlier.
      {id:"m-won",status:"finished",format:"BO3",scheduled_at:"2026-11-05T12:25:19+00:00",
        team1_id:"W2",team2_id:"W1",team1_score:1,team2_score:2},
      // a team really replaced: still not scored.
      {...match,id:"m-other",team1_id:"C",team2_id:"A"},
    ]},{},{predictions:[{id:"one"}]});
    expect(await resolveFinishedPredictions(state.db)).toEqual({resolved:2,skipped:{team_reassigned:1}});
    expect(state.updates).toHaveLength(2);
    const [a,b]=state.updates.map(u=>u.patch);
    expect(a.actual_winner_team_id).toBe("S2");
    expect(a.brier).toBeCloseTo(0.2833667271910382,12);     // p^2, not (1-p)^2 = 0.2187
    expect(a.log_loss).toBeCloseTo(0.7599752852008956,12);  // -ln(1-p)
    expect(b.actual_winner_team_id).toBe("W1");
    expect(b.brier).toBeCloseTo(0.2576614136280319,12);     // (1-p)^2, not p^2 = 0.2425
    expect(b.log_loss).toBeCloseTo(0.708471193617361,12);   // -ln(p)
    for(const patch of [a,b])
      expect(Object.keys(patch).sort()).toEqual(["actual_winner_team_id","brier","log_loss","resolved_at"]);
  });
  // The page is read oldest first: one refused row used to throw and no newer
  // forecast was resolved (what this code would do before migration 0162 is applied).
  it("a forecast refused by the DB guard stays open, is counted and reported, without aborting the others",async()=>{
    const second={...prediction,id:"forecast2"};
    const refusal={code:"23514",message:"prediction_fixture_changed"};
    const state=database({predictions:[prediction,second],matches:[match]},{},{},{predictions:refusal});
    expect(await resolveFinishedPredictions(state.db)).toEqual({resolved:0,skipped:{guard_refused:2}});
    expect(state.updates).toHaveLength(2);
    const {settlePendingLedgers}=await import("./settlement.server");
    const run=await settlePendingLedgers(database({predictions:[prediction,second],matches:[match]},{},{},{predictions:refusal}).db);
    expect(run.predictionsSkipped).toEqual({guard_refused:2});
    expect(run.issues.filter(i=>i.startsWith("previsões: 2 recusada(s) pelo gatilho protect_prediction"))).toHaveLength(1);
    // Any other write error still stops the step.
    const other=database({predictions:[prediction],matches:[match]},{},{},{predictions:{code:"57014",message:"timeout"}});
    await expect(resolveFinishedPredictions(other.db)).rejects.toThrow("Não foi possível avaliar uma previsão concluída.");
  });
});

describe("settle-only reconciler and idempotency",()=>{
  it("settlePendingLedgers never records new picks or analyses",async()=>{
    const {settlePendingLedgers}=await import("./settlement.server");
    const state=database({pregame_opinions:[opinion],matches:[match],bot_picks:[],predictions:[]});
    const run=await settlePendingLedgers(state.db);
    expect(run.opinionsSettled).toBe(1);
    expect(run.opinionsRecorded).toBe(0);
    expect(run.analysesSnapshotted).toBe(0);
    expect(state.db.from.mock.calls.map((c:any[])=>c[0])).not.toContain("pregame_analyses");
  });
  it("a second run after settlement finds nothing pending (no double count)",async()=>{
    const first=database({pregame_opinions:[opinion],matches:[match]});
    expect(await settlePregameOpinions(first.db)).toBe(1);
    const second=database({pregame_opinions:[],matches:[match]});
    expect(await settlePregameOpinions(second.db)).toBe(0);
    expect(second.updates).toEqual([]);
  });
  it("a fixture without a valid format stays pending",async()=>{
    const state=database({pregame_opinions:[opinion],matches:[{...match,format:null}]});
    expect(await settlePregameOpinions(state.db)).toBe(0);
    expect(state.updates).toEqual([]);
  });
  it("merges early and final runs without losing issues",async()=>{
    const {mergeSettlementRuns}=await import("./settlement.server");
    const a={predictionsResolved:1,predictionsSkipped:{x:1},botPicksSettled:0,catalogSettled:0,
      staleJobsClosed:0,opinionsRecorded:0,opinionsSettled:2,analysesSnapshotted:0,issues:["a"]};
    const m=mergeSettlementRuns(a,{...a,opinionsSettled:1,opinionsRecorded:3,issues:["b"]});
    expect(m).toMatchObject({predictionsResolved:2,opinionsSettled:3,opinionsRecorded:3,
      predictionsSkipped:{x:2},issues:["a","b"]});
    expect(mergeSettlementRuns(a,null)).toBe(a);
  });
});

describe("settlePendingLedgers time budget",()=>{
  it("defers non-critical steps after the deadline and reports them (never silent success)",async()=>{
    const {settlePendingLedgers}=await import("./settlement.server");
    const {db}=database({});
    const run=await settlePendingLedgers(db,{deadline:Date.now()-1});
    const deferred=run.issues.filter(i=>i.includes("adiado por limite de tempo"));
    expect(deferred.map(i=>i.split(":")[0])).toEqual(["bot_picks","sinais","previsões","arena","shadow"]);
    // The stale-job reaper and the visible picks always run, even past the deadline.
    const tables=db.from.mock.calls.map((c:any[])=>c[0]);
    expect(tables).toContain("pregame_opinions");
    expect(tables).not.toContain("bot_picks");
  });
  it("settles visible pre-game picks first",async()=>{
    const {settlePendingLedgers}=await import("./settlement.server");
    const {db}=database({});
    await settlePendingLedgers(db);
    const tables=db.from.mock.calls.map((c:any[])=>c[0]);
    expect(tables.indexOf("pregame_opinions")).toBeLessThan(tables.indexOf("bot_picks"));
    expect(tables.indexOf("pregame_opinions")).toBeLessThan(tables.indexOf("predictions"));
  });
});
