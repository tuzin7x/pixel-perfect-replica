import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

export type CoverageOverview={
  version:string|null;analysed:number;picked:number;avgCoverage:number|null;
  byLevel:Record<string,number>;
  factors:{id:string;label:string;available:number;partial:number;missing:number}[];
  recorded:number;lastComputedAt:string|null;
};
/** Admin instrumentation: coverage % per source type over upcoming analyses. */
export const getCoverageOverview=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<CoverageOverview>=>{
    const db=context.supabase as any;
    const {data,error}=await db.from("pregame_analyses")
      .select("analysis_version,picked_team_id,evidence_level,coverage_pct,coverage,computed_at")
      .gt("scheduled_at",new Date().toISOString()).order("computed_at",{ascending:false}).limit(400);
    if(error)throw new Error("Não foi possível ler a cobertura.");
    // The T-3h re-snapshot (ANALYSIS_T3H_VERSION) is a second look at a subset of
    // fixtures; the overview keeps describing the main version.
    const rows=((data??[]) as any[]).filter(r=>!String(r.analysis_version).endsWith("-t3h"));
    const version=rows[0]?.analysis_version??null;
    const cur=rows.filter(r=>r.analysis_version===version);
    const f=new Map<string,{id:string;label:string;available:number;partial:number;missing:number}>();
    const byLevel:Record<string,number>={"0":0,"1":0,"2":0,"3":0};
    for(const r of cur){
      byLevel[String(r.evidence_level)]=(byLevel[String(r.evidence_level)]??0)+1;
      for(const x of r.coverage?.factors??[]){
        const e=f.get(x.id)??{id:x.id,label:x.label,available:0,partial:0,missing:0};
        if(x.status==="available"||x.status==="partial"||x.status==="missing")e[x.status as "available"]++;
        f.set(x.id,e);
      }
    }
    const {count}=await db.from("pregame_opinions").select("id",{count:"exact",head:true});
    return {version,analysed:cur.length,picked:cur.filter(r=>r.picked_team_id).length,
      avgCoverage:cur.length?Math.round(cur.reduce((s,r)=>s+r.coverage_pct,0)/cur.length):null,
      byLevel,factors:[...f.values()],recorded:count??0,lastComputedAt:cur[0]?.computed_at??null};
  });
