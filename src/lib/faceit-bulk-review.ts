/** Small bounded batch for manually reviewed FACEIT identity pairs.
 * This does not auto-verify identity: each selected pair must have independent
 * human evidence. The existing server endpoint rechecks admin role, external
 * provider identity and cross-link conflicts for EACH individual pair.
 */
export type FaceitBulkItem={
  id:string;playerId:string;faceitId:string;
};
export type FaceitBulkResult={
  approvedIds:string[];
  failures:Array<{id:string;reason:string}>;
};
export async function approveReviewedFaceitBatch<T extends FaceitBulkItem>(
  candidates:readonly T[],
  selectedIds:ReadonlySet<string>,
  independentlyVerified:boolean,
  approve:(candidate:T)=>Promise<unknown>,
):Promise<FaceitBulkResult>{
  if(!independentlyVerified)
    throw new Error("Confirme que verificou independentemente cada perfil selecionado.");
  if(!selectedIds.size)
    throw new Error("Selecione pelo menos um candidato FACEIT.");
  const selected=candidates.filter(c=>selectedIds.has(c.id));
  if(!selected.length)
    throw new Error("A lista mudou. Selecione novamente os candidatos.");
  if(selected.length>75)
    throw new Error("Limite de 75 candidatos por operação.");
  const approvedIds:string[]=[];
  const failures:FaceitBulkResult["failures"]=[];
  const seen=new Set<string>();
  // Parallelism 2 avoids a burst of provider requests / rate limits.
  for(let i=0;i<selected.length;i+=2){
    const batch=selected.slice(i,i+2);
    const outcomes=await Promise.allSettled(batch.map(async c=>{
      const key=c.playerId+":"+c.faceitId;
      if(seen.has(key))throw new Error("Par duplicado.");
      seen.add(key);
      return approve(c);
    }));
    outcomes.forEach((result,j)=>{
      const c=batch[j]!;
      if(result.status==="fulfilled")approvedIds.push(c.id);
      else failures.push({id:c.id,
        reason:result.reason instanceof Error?result.reason.message:
          "Não foi possível confirmar o vínculo."});
    });
  }
  return {approvedIds,failures};
}
