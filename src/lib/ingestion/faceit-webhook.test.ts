import {beforeEach,describe,expect,it,vi} from "vitest";
import {createRateLimiter,parseFaceitEvent,safeDemoUrls,tokenMatches,verifiedFinishedResult} from "./faceit-webhook";

const NOW=Date.parse("2026-11-03T04:00:00Z");
const ev=(event:string,extra:Record<string,unknown>={},payload:Record<string,unknown>={})=>({
  transaction_id:"tx-1",event,event_id:"ev-1",timestamp:"2026-11-03T03:59:00Z",
  payload:{id:"1-abcd-1234",organizer_id:"org-1",...payload},...extra,
});
const SECRET="s".repeat(40);

describe("FACEIT webhook auth header",()=>{
  it("accepts only the exact configured token",()=>{
    expect(tokenMatches(SECRET,SECRET)).toBe(true);
    expect(tokenMatches(SECRET+"x",SECRET)).toBe(false);
    expect(tokenMatches("t".repeat(40),SECRET)).toBe(false);
    expect(tokenMatches(null,SECRET)).toBe(false);
  });
  it("refuses when the backend secret is missing or short",()=>{
    expect(tokenMatches("abc","abc")).toBe(false);
    expect(tokenMatches("x",undefined)).toBe(false);
  });
});

describe("FACEIT webhook schema",()=>{
  it("parses an allowlisted event",()=>{
    const r=parseFaceitEvent(ev("match_status_ready"),NOW);
    expect(r.ok&&r.value.dedupeKey).toBe("match_status_ready:1-abcd-1234:once");
  });
  it("ignores events outside the allowlist",()=>{
    expect(parseFaceitEvent(ev("championship_created"),NOW)).toEqual({ok:false,reason:"unsupported_event"});
  });
  it("rejects malformed bodies and entity ids",()=>{
    expect(parseFaceitEvent({event:"match_status_ready"},NOW)).toEqual({ok:false,reason:"invalid_shape"});
    expect(parseFaceitEvent(ev("match_status_ready",{}, {id:"../x"}),NOW)).toEqual({ok:false,reason:"invalid_entity"});
  });
  it("rejects replays older than 7 days and future timestamps",()=>{
    expect(parseFaceitEvent(ev("match_status_ready",{timestamp:"2026-10-20T00:00:00Z"}),NOW))
      .toEqual({ok:false,reason:"stale"});
    expect(parseFaceitEvent(ev("match_status_ready",{timestamp:"2026-11-03T05:00:00Z"}),NOW))
      .toEqual({ok:false,reason:"future"});
  });
  it("retries of the same status share one dedupe key even with new transaction ids",()=>{
    const a=parseFaceitEvent(ev("match_status_finished"),NOW);
    const b=parseFaceitEvent(ev("match_status_finished",{transaction_id:"tx-2",event_id:"ev-2"}),NOW);
    expect(a.ok&&b.ok&&a.value.dedupeKey===b.value.dedupeKey).toBe(true);
  });
  it("versions tournament updates by updated_at",()=>{
    const a=parseFaceitEvent(ev("tournament_object_updated",{},{updated_at:"2026-11-03T01:00:00Z"}),NOW);
    const b=parseFaceitEvent(ev("tournament_object_updated",{},{updated_at:"2026-11-03T02:00:00Z"}),NOW);
    expect(a.ok&&b.ok&&a.value.dedupeKey!==b.value.dedupeKey).toBe(true);
  });
  it("keeps only https FACEIT demo links",()=>{
    expect(safeDemoUrls(["https://demos.faceit-cdn.net/a.dem.gz","http://demos.faceit-cdn.net/b","https://evil.com/c"]))
      .toEqual(["https://demos.faceit-cdn.net/a.dem.gz"]);
  });
});

describe("FACEIT finished result re-check",()=>{
  const m={match_id:"1-abcd-1234",status:"FINISHED",finished_at:1793678400,
    results:{winner:"faction1",score:{faction1:2,faction2:1}},
    teams:{faction1:{faction_id:"f1",name:"A"},faction2:{faction_id:"f2",name:"B"}}};
  it("accepts a coherent FINISHED match",()=>{
    expect(verifiedFinishedResult(m,"1-abcd-1234")?.winner).toBe("faction1");
  });
  it("rejects other ids, unfinished or inconsistent scores",()=>{
    expect(verifiedFinishedResult(m,"1-other-id")).toBeNull();
    expect(verifiedFinishedResult({...m,status:"ONGOING"},"1-abcd-1234")).toBeNull();
    expect(verifiedFinishedResult({...m,results:{winner:"faction2",score:{faction1:2,faction2:1}}},"1-abcd-1234")).toBeNull();
  });
});

it("rate limiter blocks above the limit within the window",()=>{
  const allow=createRateLimiter(2,1000);
  expect([allow(0),allow(1),allow(2),allow(2000)]).toEqual([true,true,false,true]);
});

// ---- Server handler with a mocked database ----
type Row=Record<string,unknown>;
const db:{rows:Row[];links:Row[]}={rows:[],links:[]};
function table(name:string){
  const filters:[string,unknown][]=[];let op:"select"|"insert"|"update"="select";let payload:Row={};
  const match=(r:Row)=>filters.every(([k,v])=>r[k]===v);
  const q:Record<string,unknown>={
    select:()=>q,eq:(k:string,v:unknown)=>{filters.push([k,v]);return q;},
    insert:(p:Row)=>{op="insert";payload=p;return q;},
    update:(p:Row)=>{op="update";payload=p;return q;},
    maybeSingle:async()=>{
      if(name==="external_ids")return {data:db.links.find(match)??null,error:null};
      if(op==="insert"){
        if(db.rows.some(r=>r.dedupe_key===payload.dedupe_key))return {data:null,error:{code:"23505"}};
        const row={id:"row"+db.rows.length,...payload};db.rows.push(row);return {data:{id:row.id},error:null};
      }
      const r=db.rows.find(match);if(r&&op==="update")Object.assign(r,payload);
      return {data:r?{id:r.id}:null,error:null};
    },
    then:(res:(v:unknown)=>void)=>{db.rows.filter(match).forEach(r=>Object.assign(r,payload));res({error:null});},
  };
  return q;
}
vi.mock("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:table}}));

describe("FACEIT webhook handler",()=>{
  beforeEach(()=>{db.rows=[];db.links=[];});
  const parsed=(e:string,p:Record<string,unknown>={})=>{
    const r=parseFaceitEvent(ev(e,{},p),NOW);if(!r.ok)throw new Error("bad");return r.value;
  };
  const finished={match_id:"1-abcd-1234",status:"FINISHED",results:{winner:"faction2",score:{faction1:0,faction2:2}}};
  it("verifies finished via API and dedupes replays",async()=>{
    const {handleFaceitEvent}=await import("@/lib/faceit-webhook.server");
    const fetchMatch=vi.fn(async()=>finished);
    expect(await handleFaceitEvent(parsed("match_status_finished"),fetchMatch)).toBe("verified");
    expect(await handleFaceitEvent(parsed("match_status_finished"),fetchMatch)).toBe("duplicate");
    expect(fetchMatch).toHaveBeenCalledTimes(1);
    expect(db.rows[0]?.processing_status).toBe("verified");
  });
  it("marks network failures and re-verifies on a later retry",async()=>{
    const {handleFaceitEvent}=await import("@/lib/faceit-webhook.server");
    expect(await handleFaceitEvent(parsed("match_status_finished"),async()=>{throw new TypeError("fetch failed");}))
      .toBe("verification_failed");
    expect(db.rows[0]?.error_code).toBe("network_error");
    // Re-audit F11: the failed check is attempt 1 and has a retry slot (FACEIT itself may never resend).
    expect(db.rows[0]?.verify_attempts).toBe(1);
    expect(typeof db.rows[0]?.next_verify_at).toBe("string");
    expect(await handleFaceitEvent(parsed("match_status_finished"),async()=>finished)).toBe("verified");
    expect(db.rows[0]?.next_verify_at).toBeNull();
  });
  it("flags an API answer that is not FINISHED as mismatch",async()=>{
    const {handleFaceitEvent}=await import("@/lib/faceit-webhook.server");
    expect(await handleFaceitEvent(parsed("match_status_finished"),async()=>({...finished,status:"ONGOING"}))).toBe("mismatch");
  });
  it("records demo links without authorizing processing",async()=>{
    const {handleFaceitEvent}=await import("@/lib/faceit-webhook.server");
    expect(await handleFaceitEvent(parsed("match_demo_ready",{demo_url:["https://demos.faceit-cdn.net/x.dem.gz"]}))).toBe("recorded");
    expect(db.rows[0]?.demo_urls).toEqual(["https://demos.faceit-cdn.net/x.dem.gz"]);
    expect(db.rows[0]?.demo_processing_authorized).toBeUndefined();
  });
  it("links only through an explicit FACEIT match mapping",async()=>{
    const {handleFaceitEvent}=await import("@/lib/faceit-webhook.server");
    await handleFaceitEvent(parsed("match_status_ready"));
    expect(db.rows[0]?.linked_match_id).toBeNull();
    db.links.push({source_id:"faceit",entity_type:"match",external_id:"1-abcd-1234",entity_id:"m-uuid"});
    await handleFaceitEvent(parsed("match_object_created"));
    expect(db.rows[1]?.linked_match_id).toBe("m-uuid");
  });
});
