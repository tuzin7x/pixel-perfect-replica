/** Provisional cross-provider identities must never be used for training.
 * Even an identical nickname and country may belong to different people.
 */
export type FaceitCandidateIdentity={
  id:string;nickname:string;country:string|null;sourceUrl:string;
  hasCs2:boolean;gamePlayerId:string|null;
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
