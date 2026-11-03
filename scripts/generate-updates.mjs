/**
 * Release-notes feed generator (pt-BR, user-facing). NOT a commit log.
 *
 * Sources, in order:
 *  1. src/lib/release-notes.json — human-curated releases (source of truth).
 *  2. Merged PRs whose body has an explicit "## Notas de versão" section with
 *     lines "- [novidade|melhoria|correção|integração] Título: descrição".
 *     Everything else (commits, chores, docs, tests, merges) is ignored.
 * Without GitHub env it runs offline (curated only). Output is deterministic:
 * no wall-clock timestamp, so an unchanged input never produces a commit.
 */
import fs from "node:fs";
import path from "node:path";

const root=process.cwd();
const curated=JSON.parse(fs.readFileSync(path.join(root,"src/lib/release-notes.json"),"utf8"));
const output=path.join(root,"public/updates-feed.json");
const KIND={novidade:"feature",melhoria:"improvement","correção":"fix",correcao:"fix","integração":"integration",integracao:"integration"};
const NOISE=/^(changes|work in progress|wip|update|merge|save|chore|docs?|refactor|test)\b/i;
const ENGLISH=/(?<!\p{L})(the|and|with|for|from|into|add|added|fix|fixed|feat|improve|update|refactor)(?!\p{L})/iu;
const SECRET=/(secret|api[_ -]?key|token|password|senha)\s*[:=]/i;
const ok=(s,max)=>typeof s==="string"&&s.length>=4&&s.length<=max&&!NOISE.test(s)&&!ENGLISH.test(s)&&!SECRET.test(s)&&!/https?:\/\//.test(s);
const clean=s=>String(s??"").replace(/[\x60*_#\t\r<>]/g,"").replace(/\s+/g," ").trim();

/** Exported for tests: parse one PR body into release items (or none). */
export function releaseItemsFromBody(body){
  const m=String(body??"").match(/(?:^|\n)#{1,3}\s*Notas de versão\s*\n([\s\S]*?)(?=\n#{1,3}\s|$)/i);
  if(!m)return [];
  const items=[];
  for(const line of m[1].split("\n")){
    const x=line.trim().match(/^[-*]\s*\[([^\]]+)\]\s*([^:]{4,70}):\s*(.{8,220})$/);
    if(!x)continue;
    const kind=KIND[x[1].trim().toLowerCase()];
    const title=clean(x[2]),summary=clean(x[3]);
    if(kind&&ok(title,70)&&ok(summary,220))items.push({kind,title,summary});
  }
  return items.slice(0,6);
}

async function prReleases(){
  const repository=process.env.GITHUB_REPOSITORY,token=process.env.GITHUB_TOKEN;
  if(!repository||!token)return [];
  if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository))throw new Error("Invalid repository");
  const r=await fetch("https://api.github.com/repos/"+repository+"/pulls?state=closed&per_page=100",{
    headers:{Accept:"application/vnd.github+json",Authorization:"Bearer "+token,"User-Agent":"cs2-intelligence-release-notes"},
    signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw new Error("GitHub lookup failed: HTTP "+r.status);
  const latest=Math.max(...curated.releases.map(x=>Date.parse(x.releasedAt)));
  const out=[];
  for(const pr of await r.json()){
    if(!pr.merged_at||pr.base?.ref!=="main"||Date.parse(pr.merged_at)<=latest)continue;
    const items=releaseItemsFromBody(pr.body);
    const title=clean(String(pr.body??"").match(/(?:^|\n)Título da versão:\s*(.+)/i)?.[1]);
    if(!items.length||!ok(title,90))continue;   // no reliable summary -> omit
    out.push({releasedAt:pr.merged_at.replace(/\.\d+Z$/,"Z"),title,summary:items[0].summary,items});
  }
  out.sort((a,b)=>Date.parse(a.releasedAt)-Date.parse(b.releasedAt));
  let [maj,min]=curated.releases.map(x=>x.version).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))[0].slice(1).split(".").map(Number);
  return out.map(x=>({version:"v"+maj+"."+(++min)+".0",...x}));
}

export async function buildFeed(){
  const releases=[...curated.releases,...await prReleases()]
    .sort((a,b)=>Date.parse(b.releasedAt)-Date.parse(a.releasedAt)).slice(0,60);
  return {schemaVersion:2,publishedProof:curated.publishedProof,releases};
}

if(import.meta.url===`file://${process.argv[1]}`){
  const feed=await buildFeed();
  fs.writeFileSync(output,JSON.stringify(feed,null,2)+"\n");
  process.stdout.write("Notas de versão: "+feed.releases.length+" versões\n");
}
