/**
 * User-facing release notes (NOT a commit log). Source of truth is the
 * human-curated src/lib/release-notes.json; the GitHub workflow may append a
 * release only from a PR with an explicit "## Notas de versão" section.
 * A release counts as published only when releasedAt <= publishedUntil,
 * which is backed by a verified check of the live site.
 */
import curated from "./release-notes.json";

export type ReleaseKind="feature"|"fix"|"improvement"|"integration";
export type ReleaseItem={kind:ReleaseKind;title:string;summary:string};
export type Release={version:string;releasedAt:string;title:string;summary:string;items:ReleaseItem[]};
export type ReleaseFeed={schemaVersion:2;publishedProof:{checkedAt:string;publishedUntil:string|null;note:string};releases:Release[]};
export type ReleaseStatus="published"|"code_only";

export const RELEASE_TIMEZONE="America/Sao_Paulo";
const KINDS=new Set(["feature","fix","improvement","integration"]);
const VERSION=/^v\d+\.\d+\.\d+$/;
const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;
/** Rejects commit-log noise and English placeholders. */
const NOISE=/^(changes|work in progress|wip|update|updates|merge|save|chore|docs?|refactor|test)\b/i;
const ENGLISH=/(?<!\p{L})(the|and|with|for|from|into|add|added|fix|fixed|feat|improve|update|refactor)(?!\p{L})/iu;
const SECRET=/(secret|api[_ -]?key|token|password|senha)\s*[:=]/i;

export function isUserFacingText(s:unknown,max:number):s is string{
  return typeof s==="string"&&s.trim().length>=4&&s.length<=max&&
    !NOISE.test(s.trim())&&!ENGLISH.test(s)&&!SECRET.test(s)&&!/https?:\/\//.test(s);
}

export function parseReleaseFeed(raw:unknown):ReleaseFeed{
  const f=raw as any;
  if(!f||f.schemaVersion!==2||!Array.isArray(f.releases)||f.releases.length>60)
    throw new Error("Notas de versão inválidas.");
  const until=f.publishedProof?.publishedUntil;
  if(until!==null&&!(typeof until==="string"&&ISO.test(until)))throw new Error("Prova de publicação inválida.");
  const seen=new Set<string>();
  const releases:Release[]=[];
  for(const r of f.releases){
    if(!r||!VERSION.test(r.version)||seen.has(r.version)||!ISO.test(r.releasedAt)||
      !isUserFacingText(r.title,90)||!isUserFacingText(r.summary,220)||
      !Array.isArray(r.items)||r.items.length<1||r.items.length>6)
      throw new Error("Versão inválida: "+String(r?.version));
    const items=r.items.map((i:any)=>{
      if(!KINDS.has(i?.kind)||!isUserFacingText(i.title,70)||!isUserFacingText(i.summary,220))
        throw new Error("Item inválido em "+r.version);
      return {kind:i.kind,title:i.title,summary:i.summary} as ReleaseItem;
    });
    seen.add(r.version);
    releases.push({version:r.version,releasedAt:r.releasedAt,title:r.title,summary:r.summary,items});
  }
  releases.sort((a,b)=>Date.parse(b.releasedAt)-Date.parse(a.releasedAt));
  return {schemaVersion:2,releases,publishedProof:{
    checkedAt:String(f.publishedProof?.checkedAt??""),publishedUntil:until??null,
    note:String(f.publishedProof?.note??"").slice(0,240)}};
}

export const CURATED_RELEASES:ReleaseFeed=parseReleaseFeed(curated);

export function releaseStatus(r:Release,feed:ReleaseFeed):ReleaseStatus{
  const until=feed.publishedProof.publishedUntil;
  return until&&Date.parse(r.releasedAt)<=Date.parse(until)?"published":"code_only";
}
export const releaseStatusLabel:Record<ReleaseStatus,string>={
  published:"Publicado",code_only:"Código atualizado, publicação não confirmada",
};
export const releaseKindName:Record<ReleaseKind,string>={
  feature:"Novidade",fix:"Correção",improvement:"Melhoria",integration:"Integração",
};
export function releaseDate(iso:string):string{
  return new Intl.DateTimeFormat("pt-BR",{timeZone:RELEASE_TIMEZONE,day:"2-digit",month:"long",
    year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(iso));
}
export function releaseStats(feed:ReleaseFeed){
  const published=feed.releases.filter(r=>releaseStatus(r,feed)==="published");
  const count=(k:ReleaseKind)=>published.reduce((n,r)=>n+r.items.filter(i=>i.kind===k).length,0);
  return {published:published.length,pending:feed.releases.length-published.length,
    features:count("feature"),fixes:count("fix"),improvements:count("improvement"),integrations:count("integration")};
}
export function filterReleases(feed:ReleaseFeed,kind:"all"|ReleaseKind):Release[]{
  if(kind==="all")return feed.releases;
  return feed.releases.map(r=>({...r,items:r.items.filter(i=>i.kind===kind)})).filter(r=>r.items.length>0);
}
