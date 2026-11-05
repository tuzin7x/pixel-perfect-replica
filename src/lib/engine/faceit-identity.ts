/** Provisional cross-provider identities must never be used for training.
 * Even an identical nickname and country may belong to different people.
 */
export type FaceitCandidateIdentity={
  id:string;nickname:string;country:string|null;sourceUrl:string;
  hasCs2:boolean;gamePlayerId:string|null;
  /** FACEIT "verified" badge, CS2 skill level (1-10) and Elo, when returned. */
  verified?:boolean;skillLevel?:number|null;elo?:number|null;
};
export type PandaPlayerIdentity={
  id:string;nickname:string;country:string|null;
};
export type CandidateAssessment={
  eligible:boolean;
  reason:"nickname_and_country_candidate"|"nickname_only_candidate"|
    "nickname_mismatch"|"country_mismatch"|"no_cs2_account"|"bad_identity";
};
const normalized=(s:string)=>
  s.normalize("NFKC").trim().toLocaleLowerCase("en-US");
export function assessFaceitCandidate(
  panda:PandaPlayerIdentity,faceit:FaceitCandidateIdentity,
):CandidateAssessment{
  if(!/^[A-Za-z0-9-]{8,100}$/.test(faceit.id)||
    !faceit.sourceUrl.startsWith("https://www.faceit.com/")||
    !panda.nickname.trim()||!faceit.nickname.trim())
    return {eligible:false,reason:"bad_identity"};
  if(!faceit.hasCs2)return {eligible:false,reason:"no_cs2_account"};
  if(normalized(panda.nickname)!==normalized(faceit.nickname))
    return {eligible:false,reason:"nickname_mismatch"};
  const pc=panda.country?.trim().toUpperCase()||null;
  const fc=faceit.country?.trim().toUpperCase()||null;
  if(pc&&fc&&pc!==fc)
    return {eligible:false,reason:"country_mismatch"};
  return {eligible:true,reason:pc&&fc?
    "nickname_and_country_candidate":"nickname_only_candidate"};
}

/** Extract the Steam identity only from the exact official PandaScore
 * player record. Conflicting or malformed fields fail closed. Nickname aliases
 * on FACEIT are irrelevant when the same 64-bit Steam account is proven.
 */
export function officialPandaSteamId(
  pandaRaw:unknown,expectedPandaId:string,expectedNickname:string,
):string|null{
  if(!pandaRaw||typeof pandaRaw!=="object"||Array.isArray(pandaRaw))
    return null;
  const p=pandaRaw as Record<string,unknown>;
  if(String(p.id??"")!==expectedPandaId||
    typeof p.name!=="string"||
    normalized(p.name)!==normalized(expectedNickname))
    return null;
  const fields=[p.steam_id,p.steam_id64,p.steamid64];
  if(fields.some(x=>x!==undefined&&x!==null&&typeof x!=="string"))
    return null;
  const values=fields.filter((x):x is string=>typeof x==="string"&&x.length>0);
  if(values.length===0||new Set(values).size!==1)return null;
  return /^7656119[0-9]{10}$/.test(values[0]!)?values[0]!:null;
}

/** Match identifiers from independent providers, never nickname similarity. */
export function matchingOfficialSteam(
  pandaRaw:unknown,expectedPandaId:string,expectedNickname:string,
  faceit:FaceitCandidateIdentity,
):string|null{
  const steam=officialPandaSteamId(pandaRaw,expectedPandaId,expectedNickname);
  return steam&&faceit.hasCs2&&faceit.gamePlayerId===steam?steam:null;
}

/** Owner-approved automatic link (no manual review) when several independent
 * signals agree: same nickname (case/punctuation-insensitive), no country
 * conflict, a CS2 account, AND a professional-grade profile (FACEIT verified
 * badge, or level 10 with Elo >= 2000). Anything weaker is not linked. */
export const AUTO_LINK_MIN_ELO=2000;
const loose=(s:string)=>s.normalize("NFKC").toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]/gu,"");
export function autoLinkDecision(panda:PandaPlayerIdentity,faceit:FaceitCandidateIdentity):{link:boolean;evidence:string}{
  if(!faceit.hasCs2||!/^[A-Za-z0-9-]{8,100}$/.test(faceit.id))return {link:false,evidence:"sem conta CS2"};
  if(!loose(panda.nickname)||loose(panda.nickname)!==loose(faceit.nickname))return {link:false,evidence:"apelido diferente"};
  const pc=panda.country?.trim().toUpperCase()||null,fc=faceit.country?.trim().toUpperCase()||null;
  if(pc&&fc&&pc!==fc)return {link:false,evidence:"país diferente"};
  const pro=faceit.verified===true||(faceit.skillLevel===10&&(faceit.elo??0)>=AUTO_LINK_MIN_ELO);
  if(!pro)return {link:false,evidence:"perfil sem sinal profissional"};
  return {link:true,evidence:`apelido igual; país ${pc&&fc?"igual":"não informado"}; `+
    (faceit.verified?"FACEIT verificado":`nível 10, Elo ${faceit.elo}`)};
}

/** Similarity for teammate co-play discovery (different nicknames allowed):
 * normalised Levenshtein ratio, or containment of a >=4-char core. */
export function nicknameSimilarity(a:string,b:string):number{
  const x=loose(a),y=loose(b);
  if(!x||!y)return 0;
  if(x===y)return 1;
  if((x.length>=4&&y.includes(x))||(y.length>=4&&x.includes(y)))return 0.85;
  const d:number[][]=Array.from({length:x.length+1},(_,i)=>[i,...Array(y.length).fill(0)]);
  for(let j=1;j<=y.length;j++)d[0]![j]=j;
  for(let i=1;i<=x.length;i++)for(let j=1;j<=y.length;j++)
    d[i]![j]=Math.min(d[i-1]![j]!+1,d[i]![j-1]!+1,d[i-1]![j-1]!+(x[i-1]===y[j-1]?0:1));
  return 1-d[x.length]![y.length]!/Math.max(x.length,y.length);
}
