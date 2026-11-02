import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {ENRICHED_MODEL_VERSION} from "./engine/enriched-learning";

export type AiEnrichmentStatus={
  configured:boolean;apiAuthenticated:boolean;lastProbeTime:string|null;
  playersImported:number;rosterObservations:number;
  faceitLinked:number;faceitSnapshots:number;
  demoReports:number;verifiedDemos:number;
  eligible:boolean;trainingRows:number;holdoutRows:number;
  faceitSamples:number;awpySamples:number;
  lastEvaluated:string|null;lastCollector:string|null;
  lastCollectorStatus:string|null;lastCollectorIssue:string|null;reason:string;
  challengerBrier:number|null;eloBrier:number|null;formBrier:number|null;
  pairedLower95:number|null;formLower95:number|null;distinctTeams:number|null;
};
export const getAiEnrichmentStatus=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<AiEnrichmentStatus>=>{
    const {data:isAdmin,error}=await context.supabase.rpc("has_role",
      {_user_id:context.userId,_role:"admin"});
    if(error||!isAdmin)throw new Error("Apenas administradores consultam as fontes.");
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const db=supabaseAdmin as any;
    const base:AiEnrichmentStatus={
      configured:Boolean(process.env.FACEIT_API_KEY),apiAuthenticated:false,
      lastProbeTime:null,playersImported:0,rosterObservations:0,
      faceitLinked:0,
      faceitSnapshots:0,demoReports:0,verifiedDemos:0,
      eligible:false,trainingRows:0,holdoutRows:0,faceitSamples:0,
      awpySamples:0,lastEvaluated:null,lastCollector:null,
      lastCollectorStatus:null,lastCollectorIssue:null,
      reason:"Aguardando estatísticas com identidade e data verificadas.",
      challengerBrier:null,eloBrier:null,formBrier:null,
      pairedLower95:null,formLower95:null,distinctTeams:null,
    };
    const [links,snapshots,demos,verified,audits,runs,players,rosters]=await Promise.all([
      db.from("external_ids").select("id",{count:"exact",head:true})
        .eq("source_id","faceit"),
      (db as any).from("faceit_team_snapshots").select("id",{count:"exact",head:true}),
      db.from("awpy_demo_reports").select("id",{count:"exact",head:true}),
      (db as any).from("awpy_team_attestations").select("id",{count:"exact",head:true}),
      (db as any).from("enriched_model_audits")
        .select("*")
        .eq("version",ENRICHED_MODEL_VERSION)
        .order("evaluated_at",{ascending:false}).limit(1),
      db.from("data_sync_logs").select("started_at,status,error_message,details")
        .eq("source_id","faceit").eq("job_type","model_agents")
        .order("started_at",{ascending:false}).limit(1),
      db.from("players").select("id",{count:"exact",head:true})
        .eq("source_id","pandascore"),
      db.from("rosters").select("id",{count:"exact",head:true})
        .eq("source_id","pandascore"),
    ]);
    // Never display a falsely reassuring zero if any required table or
    // counter is unavailable. Administrators must see the actual failure.
    if(links.error||snapshots.error||demos.error||verified.error||
      audits.error||runs.error||players.error||rosters.error)
      throw new Error("Diagnóstico AI indisponível: falha de consulta às fontes, auditorias ou agentes.");
    const row=(audits.data??[])[0] as any;
    const lastRun=(runs.data??[])[0] as any;
    const auth=lastRun?.details?.faceitAuth;
    const apiAuthenticated=auth?.authenticated===true;
    return {...base,
      apiAuthenticated,lastProbeTime:apiAuthenticated?auth.checkedAt??null:null,
      playersImported:players.count??0,rosterObservations:rosters.count??0,
      faceitLinked:links.count??0,faceitSnapshots:snapshots.count??0,
      demoReports:demos.count??0,verifiedDemos:verified.count??0,
      eligible:Boolean(row?.eligible),trainingRows:Number(row?.train_count??0),
      holdoutRows:Number(row?.holdout_count??0),
      faceitSamples:Number(row?.faceit_samples??0),
      awpySamples:Number(row?.awpy_samples??0),
      lastEvaluated:row?.evaluated_at??null,
      lastCollector:runs.data?.[0]?.started_at??null,
      lastCollectorStatus:runs.data?.[0]?.status??null,
      lastCollectorIssue:runs.data?.[0]?.error_message??null,
      reason:row?.reason??base.reason,
      challengerBrier:row?.model_brier??null,
      eloBrier:row?.baseline_brier??null,
      formBrier:row?.form_baseline_brier??row?.params?.formBaselineBrier??null,
      pairedLower95:row?.improvement_lower95??null,
      formLower95:row?.form_improvement_lower95??row?.params?.formImprovementLower95??null,
      distinctTeams:row?.distinct_teams??null,
    };
  });
