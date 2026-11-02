import {describe,expect,it} from "vitest";
import {catalogTeamCandidates,resolveCatalogTeams} from "./catalog-team-link";

describe("Gamma-only CS2 team identity linking",()=>{
  it("finds familiar teams in PandaScore without requiring same match ID",()=>{
    const markets=["FURIA","Natus Vincere","FaZe","Team Falcons","Liquid","PARIVISION"];
    const names=catalogTeamCandidates(markets);
    expect(names).toContain("Natus Vincere");
    expect(names).toContain("Team Falcons");
    const rows=markets.map((name,i)=>({id:"id-"+i,name}));
    const resolved=resolveCatalogTeams(markets,rows);
    expect(markets.every(n=>Boolean(resolved[n]))).toBe(true);
    expect(resolved["FURIA"]?.id).toBe("id-0");
  });
  it("resolves documented aliases but never guesses an ambiguous team",()=>{
    const rows=[{id:"a",name:"Natus Vincere"},{id:"b",name:"Team Falcons"},
      {id:"c",name:"FaZe"},{id:"d",name:"FaZe Clan"}];
    const found=resolveCatalogTeams(["NaVi","Falcons","FaZe"],rows);
    expect(found["NaVi"]?.id).toBe("a");
    expect(found["Falcons"]?.id).toBe("b");
    expect(found["FaZe"]).toBeNull();
  });
  it("does not accept lookalike or partial-name matching as proof",()=>{
    const rows=[{id:"a",name:"FURIA fe"},{id:"b",name:"Falcons Force"}];
    const found=resolveCatalogTeams(["FURIA","Falcons"],rows);
    expect(found["FURIA"]).toBeNull();
    expect(found["Falcons"]).toBeNull();
  });
});
