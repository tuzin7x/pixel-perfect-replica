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
