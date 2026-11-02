import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";
import {buildEloReport} from "@/lib/engine/elo";
import {trainLearningModel} from "@/lib/engine/learning";
import {compareChronologicalElo,type ChallengerReport} from "@/lib/engine/elo-challenger";
import {loadFixtures} from "@/lib/engine/prediction-jobs.server";
import {trainingGate,GATE_LABELS,type TrainingGate} from "@/lib/engine/training-readiness";
import {verifiedPolymarketMarket} from "@/lib/polymarket/pick-eligibility";

export type TrainingCandidate={
  id:string;team1:string;team2:string;scheduledAt:string;format:string|null;
  team1Games:number;team2Games:number;
  marketVerified:boolean;marketUrl:string|null;
  modelProbability:number|null;gate:TrainingGate;reason:string;
};
export type TrainingDiagnostics={
  checkedAt:string;validResults:number;walkForwardSamples:number;
  challenger:ChallengerReport;
  model:{evaluated:boolean;eligible:boolean;trainSize:number;holdoutSize:number;
    brier:number|null;baselineBrier:number|null;logLoss:number|null;
    accuracy:number|null;baselineAccuracy:number|null;
    trainedThrough:string|null};
  futureChecked:number;marketCoverage:{requested:number;matched:number;withBooks:number};
  marketError:string|null;predictionsRegistered:number;botPicksRegistered:number;
  candidates:TrainingCandidate[];
};

let recent:{at:number;value:TrainingDiagnostics}|null=null;
const TTL_MS=90_000;
/** Admin-only factual training audit. No writing, no synthetic picks. */
export const getTrainingDiagnostics=createServerFn({method:"GET"})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<TrainingDiagnostics>=>{
    const {data:allowed,error:roleError}=await context.supabase.rpc("has_role",{
      _user_id:context.userId,_role:"admin",
    });
    if(roleError||!allowed)throw new Error("Acesso restrito a administradores.");
    const now=Date.now();
    if(recent&&now-recent.at<TTL_MS)return recent.value;
    const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
    const db=supabaseAdmin as any;
    const [fixtures,upcoming,predictions,picks]=await Promise.all([
      loadFixtures(db),
      db.from("matches")
        .select("id,status,scheduled_at,format,team1_id,team2_id,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
        .eq("status","upcoming")
        .gt("scheduled_at",new Date(now+60_000).toISOString())
        .lte("scheduled_at",new Date(now+4*86400_000).toISOString())
        .order("scheduled_at",{ascending:true}).limit(50),
      db.from("predictions").select("id",{count:"exact",head:true}),
      db.from("bot_picks").select("id",{count:"exact",head:true}),
    ]);
    if(upcoming.error||predictions.error||picks.error)
      throw new Error("Falha ao consultar a integridade dos dados de treinamento.");
    const report=buildEloReport(fixtures);
    const trained=trainLearningModel(fixtures,now);
    const challenger=compareChronologicalElo(fixtures,now);
    const rows=(upcoming.data??[]) as Array<{
      id:string;status:string;scheduled_at:string;format:string|null;
      team1_id:string|null;team2_id:string|null;
      team1:{name:string}|null;team2:{name:string}|null;
    }>;
    const predictionsById=new Map(report.predictions.map(p=>[p.matchId,p]));
    let marketCoverage={requested:0,matched:0,withBooks:0};
    let marketError:string|null=null;
    let quotes:Record<string,import("@/lib/polymarket/market-data").QuoteResult>={};
    try{
      const {getPolymarketQuotesForFixtures}=await import("@/lib/polymarket/market-data.server");
      const result=await getPolymarketQuotesForFixtures(rows.map(m=>({
        id:m.id,status:m.status,format:m.format,scheduledAt:m.scheduled_at,
        team1Name:m.team1?.name??"",team2Name:m.team2?.name??"",
      })));
      marketCoverage=result.coverage;
      quotes=result.quotes;
    }catch{
      marketError="Polymarket indisponível nesta consulta; mercados não verificados.";
    }
    const candidates:TrainingCandidate[]=rows.map(m=>{
      const p=predictionsById.get(m.id);
      const q=quotes[m.id];
      const marketVerified=verifiedPolymarketMarket(q,m.id,now);
      const gate=trainingGate({
        status:m.status,scheduledAt:m.scheduled_at,now,
        hasTeams:!!m.team1_id&&!!m.team2_id&&m.team1_id!==m.team2_id,
        finishedGames:report.finishedCount,
        team1Games:p?.team1.games??0,team2Games:p?.team2.games??0,
        backtestSamples:report.evaluation.count,
        marketVerified,probability:p?.probability1??null,
      });
      return {
        id:m.id,team1:m.team1?.name??"A definir",
        team2:m.team2?.name??"A definir",
        scheduledAt:m.scheduled_at,format:m.format,
        team1Games:p?.team1.games??0,team2Games:p?.team2.games??0,
        marketVerified,marketUrl:marketVerified?q?.marketUrl??null:null,
        modelProbability:gate==="ready"?p?.probability1??null:null,
        gate,reason:GATE_LABELS[gate],
      };
    });
    const value:TrainingDiagnostics={
      checkedAt:new Date(now).toISOString(),
      challenger,
      validResults:report.finishedCount,
      walkForwardSamples:report.evaluation.count,
      model:{
        evaluated:trained!==null,eligible:trained?.eligible??false,
        trainSize:trained?.trainingCount??0,holdoutSize:trained?.holdoutCount??0,
        brier:trained?.testBrier??null,
        baselineBrier:trained?.eloBrier??null,
        logLoss:trained?.testLogLoss??null,
        accuracy:trained?.testAccuracy??null,
        baselineAccuracy:trained?.eloAccuracy??null,
        trainedThrough:trained?.trainedThrough??null,
      },
      futureChecked:rows.length,marketCoverage,marketError,
      predictionsRegistered:predictions.count??0,botPicksRegistered:picks.count??0,
      candidates,
    };
    recent={at:now,value};
    return value;
  });
