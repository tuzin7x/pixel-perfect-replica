import {describe,expect,it} from "vitest";
import fs from "node:fs";
import {CURATED_RELEASES,isUserFacingText,parseReleaseFeed,releaseDate,releaseStatus,releaseStats} from "./release-notes";
// @ts-expect-error plain ESM script without types
import {releaseItemsFromBody,buildFeed} from "../../scripts/generate-updates.mjs";

describe("curated release notes",()=>{
  it("keeps a small, user-facing list (no commit log)",()=>{
    expect(CURATED_RELEASES.releases.length).toBeLessThanOrEqual(20);
    for(const r of CURATED_RELEASES.releases)expect(r.items.length).toBeLessThanOrEqual(6);
  });
  it("rejects commit noise, English titles, links and secrets",()=>{
    expect(isUserFacingText("Changes",90)).toBe(false);
    expect(isUserFacingText("Work in progress",90)).toBe(false);
    expect(isUserFacingText("Fix PandaScore roster import",90)).toBe(false);
    expect(isUserFacingText("Veja https://x.y",90)).toBe(false);
    expect(isUserFacingText("Chave api_key=abc vazada",90)).toBe(false);
    expect(isUserFacingText("Palpites não somem ao vivo",90)).toBe(true);
  });
  it("marks a release published only up to the verified live-site cut-off",()=>{
    const f=CURATED_RELEASES;
    const cut=Date.parse(f.publishedProof.publishedUntil!);
    for(const r of f.releases)
      expect(releaseStatus(r,f)).toBe(Date.parse(r.releasedAt)<=cut?"published":"code_only");
    expect(releaseStatus({...f.releases[0]!,releasedAt:"2099-01-01T00:00:00Z"},f)).toBe("code_only");
    expect(releaseStats(f).published+releaseStats(f).pending).toBe(f.releases.length);
  });
  it("shows Brasília time",()=>{
    expect(releaseDate("2026-11-02T15:29:20Z")).toContain("12:29");
  });
  it("rejects duplicate versions",()=>{
    const r=CURATED_RELEASES.releases[0]!;
    expect(()=>parseReleaseFeed({schemaVersion:2,publishedProof:{publishedUntil:null},releases:[r,r]})).toThrow();
  });
});

describe("release feed generator",()=>{
  it("only reads explicit Notas de versão lines with a tag",()=>{
    expect(releaseItemsFromBody("feat: add stuff\n- Changes")).toEqual([]);
    const body="Texto técnico\n## Notas de versão\n- [novidade] Filtro por mapa: Agora dá para ver a forma da equipe em cada mapa.\n- [melhoria] Changes: nada\n- sem marcador qualquer coisa aqui";
    expect(releaseItemsFromBody(body)).toEqual([{kind:"feature",title:"Filtro por mapa",summary:"Agora dá para ver a forma da equipe em cada mapa."}]);
  });
  it("is deterministic offline and matches the committed public feed",async()=>{
    delete process.env.GITHUB_TOKEN;
    const a=await buildFeed(),b=await buildFeed();
    expect(a).toEqual(b);
    expect(JSON.parse(fs.readFileSync("public/updates-feed.json","utf8"))).toEqual(a);
    expect(()=>parseReleaseFeed(a)).not.toThrow();
  });
});
