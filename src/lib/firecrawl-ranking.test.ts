import {describe,expect,it} from "vitest";
import {
  kindFromRankingUrl,parseRankingSnapshot,rankingMovements,safelyReplacesPrevious,
} from "./firecrawl-ranking";
import {verifyFirecrawlSignature} from "./firecrawl-ranking.server";
import {createHmac} from "node:crypto";

const source="https://www.hltv.org/ranking/teams";
const make=(count=12,category="HLTV World",url=source)=>({
  ranking_category:category,ranking_publication_date:"2026-11-02",source_url:url,
  teams:Array.from({length:count},(_,i)=>({
    team_name:"Team "+(i+1),ranking_position:i+1,ranking_points:1000-i*7,
    roster_players:["p1","p2"],
  })),
});

describe("Firecrawl rankings: independent, validated snapshots",()=>{
  it("identifies only two explicit HTTPS page URLs",()=>{
    expect(kindFromRankingUrl(source)).toBe("hltv_world");
    expect(kindFromRankingUrl("https://www.hltv.org/valve-ranking/teams")).toBe("valve_vrs");
    expect(kindFromRankingUrl("https://www.hltv.org/ranking/teams/2026/october/26")).toBe(null);
    expect(kindFromRankingUrl("https://evil.example/ranking/teams")).toBe(null);
    expect(kindFromRankingUrl("http://www.hltv.org/ranking/teams")).toBe(null);
  });
  it("accepts confirmed team arrays with optional scores and rosters",()=>{
    const payload=make();
    payload.teams[0]!.ranking_points=0;
    const parsed=parseRankingSnapshot(payload,source);
    expect(parsed?.teams).toHaveLength(12);
    expect(parsed?.teams[0]?.position).toBe(1);
    expect(parsed?.teams[0]?.points).toBe(0);
  });
  it("rejects mixed Valve VRS rankings on HLTV World URL",()=>{
    expect(parseRankingSnapshot(make(12,"Valve VRS"),source)).toBeNull();
    expect(parseRankingSnapshot(make(12,"HLTV World","https://www.hltv.org/valve-ranking/teams"),source)).toBeNull();
  });
  it("rejects incomplete, duplicated and unsorted source data",()=>{
    expect(parseRankingSnapshot(make(3),source)).toBeNull();
    const duplicate=make();duplicate.teams[2]!.ranking_position=2;
    expect(parseRankingSnapshot(duplicate,source)).toBeNull();
    const unsorted=make();unsorted.teams[2]!.ranking_position=99;
    expect(parseRankingSnapshot(unsorted,source)).toBeNull();
    const wrong=make();wrong.teams[3]!.ranking_points=-3;
    expect(parseRankingSnapshot(wrong,source)).toBeNull();
  });
  it("does not turn coverage loss into removed teams",()=>{
    const last=parseRankingSnapshot(make(30),source)!;
    const current=parseRankingSnapshot(make(12),source)!;
    expect(safelyReplacesPrevious(current,last)).toBe(false);
    expect(safelyReplacesPrevious(last,null)).toBe(true);
  });
  it("reports only sourced changes and does not fabricate comparisons",()=>{
    const previous=parseRankingSnapshot(make(),source)!;
    const payload=make();
    payload.teams[0]!.ranking_points+=10;
    payload.teams[1]!.ranking_points-=5;
    const current=parseRankingSnapshot(payload,source)!;
    expect(rankingMovements(current,null)).toEqual([]);
    const changed=rankingMovements(current,previous);
    expect(changed).toHaveLength(2);
    expect(changed[0]?.pointsChange).toBe(10);
    expect(changed[1]?.pointsChange).toBe(-5);
  });
  it("accepts only signed Firecrawl bodies",()=>{
    const body='{"type":"monitor.page","data":[]}';
    const secret="a-long-random-firecrawl-secret";
    const signature="sha256="+createHmac("sha256",secret).update(body).digest("hex");
    expect(verifyFirecrawlSignature(body,signature,secret)).toBe(true);
    expect(verifyFirecrawlSignature(body+" ",signature,secret)).toBe(false);
    expect(verifyFirecrawlSignature(body,null,secret)).toBe(false);
    expect(verifyFirecrawlSignature(body,"sha256="+"0".repeat(64),secret)).toBe(false);
  });
});
