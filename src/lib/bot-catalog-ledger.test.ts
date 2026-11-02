import {describe,expect,it} from "vitest";
import {selectVerifiedCatalogResult} from "./bot-catalog-ledger.server";
const pick={team1_id:"a",team2_id:"b",scheduled_at:"2026-11-04T12:00:00Z"};
const finished=(id:string,at:string,a="a",b="b",s1=2,s2=0)=>({
  id,status:"finished",format:"BO3",
  scheduled_at:at,team1_id:a,team2_id:b,team1_score:s1,team2_score:s2,
});
describe("real-result settlement of Gamma pregame opinions",()=>{
  it("settles only the same two teams in the genuine time window",()=>{
    expect(selectVerifiedCatalogResult(pick,[
      finished("ok","2026-11-04T12:30:00Z"),
      finished("unrelated","2026-11-04T12:30:00Z","c","d"),
      finished("other-week","2026-11-07T12:30:00Z"),
    ])).toEqual({matchId:"ok",winnerId:"a"});
  });
  it("accepts reverse team order without reversing the actual winner",()=>{
    expect(selectVerifiedCatalogResult(pick,[
      finished("reverse","2026-11-04T12:30:00Z","b","a",2,0),
    ])).toEqual({matchId:"reverse",winnerId:"b"});
  });
  it("refuses to fabricate a winner for ambiguous duplicated fixtures",()=>{
    const m=finished("1","2026-11-04T12:30:00Z");
    expect(selectVerifiedCatalogResult(pick,[m,{...m,id:"2"}])).toBeNull();
  });
  it("does not settle ongoing, tied or distant matches",()=>{
    expect(selectVerifiedCatalogResult(pick,[
      {...finished("live","2026-11-04T12:30:00Z"),status:"live"},
      finished("tie","2026-11-04T12:30:00Z","a","b",1,1),
      finished("distant","2026-11-04T18:00:00Z"),
    ])).toBeNull();
  });
});
