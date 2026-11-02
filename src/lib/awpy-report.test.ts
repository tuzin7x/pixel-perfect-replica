import {describe,expect,it} from "vitest";
import {validateAwpyDemoReport} from "./awpy-report";
const original={
  schemaVersion:1,matchId:"550e8400-e29b-41d4-a716-446655440000",
  demoSha256:"a".repeat(64),mapName:"de_inferno",rounds:24,kills:120,
  extractedAt:"2026-11-02T20:00:00.000Z",
  players:[{name:"player",steamId:"76561198000000000",kills:18,deaths:15,
    assists:7,adr:82.3,kast:75}],
};
describe("Awpy offline report schema",()=>{
  it("preserves parsed stats with match and demo provenance",()=>{
    expect(validateAwpyDemoReport(original)).toEqual(original);
  });
  it("rejects fabricated or impossible values and missing demo identity",()=>{
    expect(()=>validateAwpyDemoReport({...original,rounds:NaN})).toThrow();
    expect(()=>validateAwpyDemoReport({...original,matchId:"abc"})).toThrow();
    expect(()=>validateAwpyDemoReport({...original,demoSha256:"abc"})).toThrow();
    expect(()=>validateAwpyDemoReport({...original,players:[{...original.players[0],adr:9999}]})).toThrow();
  });
  it("rejects repeated steam IDs",()=>{
    expect(()=>validateAwpyDemoReport({...original,
      players:[original.players[0],original.players[0]]})).toThrow(/repetido/);
  });
});
