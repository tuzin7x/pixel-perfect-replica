/**
 * Public release-notes feed generator, executed only inside GitHub Actions.
 *
 * Scope: merged PRs and direct commits on main since the known baseline.
 * Secret-free output: no raw diffs, author emails, API keys or private files.
 * A GitHub merge is an INTEGRATED change; this feed is not a substitute
 * for checking whether Lovable completed a production deployment.
 */
import fs from "node:fs";
import path from "node:path";

const root=process.cwd();
const seed=JSON.parse(fs.readFileSync(path.join(root,"src/lib/updates-seed.json"),"utf8"));
const output=path.join(root,"public/updates-feed.json");
const baselineSha="33a3efd750d8035404dc4e7afbfad0d1dcde843d";
const baselinePr=12;
const repository=process.env.GITHUB_REPOSITORY;
const token=process.env.GITHUB_TOKEN;
if(!repository||!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)||!token)
  throw new Error("GitHub Actions repository and token are required.");

const headers={
  Accept:"application/vnd.github+json",
  Authorization:"Bearer "+token,
  "User-Agent":"cs2-intelligence-updates-feed",
  "X-GitHub-Api-Version":"2022-11-28",
};
async function get(url){
  const r=await fetch("https://api.github.com/repos/"+repository+url,{headers,
    signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw new Error("GitHub update-feed lookup failed: HTTP "+r.status+" for "+url);
  return r.json();
}
async function paged(resource,maxPages=12){
  const result=[];
  for(let page=1;page<=maxPages;page++){
    const rows=await get(resource+(resource.includes("?")?"&":"?")+"per_page=100&page="+page);
    if(!Array.isArray(rows))throw new Error("Invalid GitHub response");
    result.push(...rows);
    if(rows.length<100)break;
    if(page===maxPages)throw new Error("GitHub history is longer than the fetch safety cap");
  }
  return result;
}
const clean=(value,max=240)=>String(value??"")
  .replace(/https?:\/\/\S+/g,"")
  .replace(/\[([^\]]+)\]\([^)]+\)/g,"$1")
  .replace(/<[^>]*>/g,"")
  .replace(/[\x60*_#\t\r]/g,"")
  .replace(/\s+/g," ").trim().slice(0,max);
function category(title){
  const t=title.toLocaleLowerCase();
  if(/fix|bug|corrig|falha|erro|duplicad|problema|ajust/.test(t))return "fix";
  if(/webhook|firecrawl|integra|conex|api|sincroni/.test(t))return "integration";
  if(/melhor|performance|otimiz|ampli|aceler|refin|pagin/.test(t))return "improvement";
  return "feature";
}
function bulletPoints(body){
  // Optional human-written release notes take precedence over technical PR text.
  const all=String(body??"");
  const userSection=all.match(/(?:^|\n)#{1,3}\s*(?:Notas de versão|Notas para usuários|O que mudou)\s*\n([\s\S]*?)(?=\n#{1,3}\s|\s*$)/i);
  const source=userSection?.[1]??all;
  const lines=source.split("\n").map(line=>line.trim())
    .filter(line=>/^[-*]\s+/.test(line))
    .map(line=>clean(line.replace(/^[-*]\s+/,""),170))
    .filter(line=>line.length>=12 && !/(secret|api.key|token|password)\s*[:=]/i.test(line));
  return [...new Set(lines)].slice(0,3);
}
function summaryFor(title,body,kind){
  const section=String(body??"")
    .split("\n").filter(s=>s.trim()&&!/^#{1,6}\s/.test(s) && !/^[-*]\s/.test(s));
  const first=clean(section[0]??"",225);
  if(first.length>25)return first;
  return kind==="fix"
    ?"Correção integrada ao projeto para deixar a experiência mais consistente e confiável."
    :"Nova evolução do CS2 Intelligence incorporada ao projeto principal.";
}
const merged=(await paged("/pulls?state=closed",10))
  .filter(pr=>pr.merged_at&&pr.base?.ref==="main");
const allMergedSha=new Set(merged.map(pr=>pr.merge_commit_sha).filter(Boolean));
const commits=[];
let foundBaseline=false;
for(let page=1;page<=10;page++){
  const rows=await get("/commits?sha=main&per_page=100&page="+page);
  if(!Array.isArray(rows))throw new Error("Invalid commits history response");
  for(const c of rows){
    if(c.sha===baselineSha){foundBaseline=true;break;}
    commits.push(c);
  }
  if(foundBaseline)break;
  if(rows.length<100)break;
}
if(!foundBaseline)throw new Error("Baseline commit missing; refusing partial change history.");

const arrivals=[];
for(const pr of merged){
  if(pr.number<=baselinePr)continue;
  const title=clean(pr.title,100);
  const kind=category(title);
  arrivals.push({
    id:"pr-"+pr.number,publishedAt:pr.merged_at,kind,
    title,summary:summaryFor(title,pr.body,kind),
    details:bulletPoints(pr.body),featured:kind==="feature",
    source:"merged-pr",
  });
}
for(const commit of commits){
  if(allMergedSha.has(commit.sha))continue;
  const message=String(commit.commit?.message??"").split("\n")[0];
  if(/^\s*chore\(updates\):/i.test(message))continue;
  const title=clean(message.replace(/^(feat|fix|docs|refactor|perf|chore|ui|test)(?:\([^)]*\))?:\s*/i,""),100);
  if(!title)continue;
  const kind=category(message);
  arrivals.push({
    id:"commit-"+commit.sha.slice(0,12),
    publishedAt:commit.commit?.committer?.date??commit.commit?.author?.date,
    kind,title,
    summary:summaryFor(title,commit.commit?.message,kind),
    details:[],featured:false,source:"main-commit",
  });
}
arrivals.sort((a,b)=>Date.parse(a.publishedAt)-Date.parse(b.publishedAt)||
  a.id.localeCompare(b.id));
let minor=baselinePr,patch=0;
for(const entry of arrivals){
  if(entry.source==="merged-pr"){minor++;patch=0;}
  else patch++;
  entry.version="v0."+minor+"."+patch;
}
const combined=[...arrivals,...seed.entries].sort((a,b)=>
  Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||
  b.id.localeCompare(a.id));
const seen=new Set();
const entries=combined.filter(e=>{
  if(seen.has(e.id))return false;
  seen.add(e.id);return true;
}).slice(0,350);
const result={
  schemaVersion:1,version:arrivals.at(-1)?.version??seed.version,
  generatedAt:new Date().toISOString(),source:"github-main",entries,
};
fs.writeFileSync(output,JSON.stringify(result,null,2)+"\n");
process.stdout.write("Release feed: "+result.version+" | "+
  entries.length+" entries | "+arrivals.length+" updates since baseline\n");
