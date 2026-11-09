import type {VoidAudit} from "./engine/void-audit";

type Db=any;

/** PostgREST/Postgres "column does not exist" (migration 0065 not applied yet). */
export function missingVoidDetailColumn(error:{code?:string;message?:string}|null|undefined):boolean{
  if(!error)return false;
  return error.code==="PGRST204"||error.code==="42703"||/void_detail/.test(String(error.message??""));
}

/** Fill-once settlement update of one pending `pregame_opinions` row. A void
 * also stores the kickoff/status seen now (`void_detail`, migration 0065); if
 * that column does not exist yet the same update runs without it, so
 * settlement never stops because of the audit field. */
export async function updatePendingOpinion(db:Db,id:string,patch:Record<string,unknown>,audit:VoidAudit|null){
  const run=(p:Record<string,unknown>)=>db.from("pregame_opinions").update(p)
    .eq("id",id).eq("outcome","pending").select("id");
  if(!audit)return await run(patch);
  const first=await run({...patch,void_detail:audit});
  return missingVoidDetailColumn(first.error)?await run(patch):first;
}
