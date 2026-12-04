import postgres from "postgres";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {recordLiveFix} from "../src/lib/integrity-recorder.server";

type Job={match_id:string;revision:string};
export async function runFixLive(db:any){
  const dir=process.env.CREDENTIALS_DIRECTORY;
  if(!dir)throw new Error("Credenciais do Fix indisponíveis");
  const dsn=(await readFile(join(dir,"events-dsn"),"utf8")).trim();
  const listener=postgres(dsn,{max:1,idle_timeout:0,connect_timeout:8,prepare:false});
  let running=false,pending=false,backoff:ReturnType<typeof setTimeout>|undefined;
  let runs=0,writes=0,highMs=0,lastError=0;
  async function drain(){
    pending=true;
    if(running||backoff)return;
    running=true;
    try{
      while(pending){
        pending=false;
        const {data,error}=await db.rpc("sevenx_fix_pending");
        if(error)throw new Error("Fila Fix: "+error.message);
        const jobs=(data??[]) as Job[];
        for(const job of jobs){
          const start=Date.now();
          writes+=await recordLiveFix(db,job.match_id,start);
          const {error:ackError}=await db.rpc("sevenx_fix_ack",{p_id:job.match_id,p_revision:job.revision});
          if(ackError)throw new Error("Confirmação Fix: "+ackError.message);
          runs++;
          highMs=Math.max(highMs,Date.now()-start);
        }
        if(jobs.length)pending=true;
      }
    }catch(error){
      if(Date.now()-lastError>=20_000){
        console.warn(error instanceof Error?error.message:"Falha na leitura Fix");
        lastError=Date.now();
      }
      backoff=setTimeout(()=>{backoff=undefined;void drain();},2500);
    }finally{running=false;}
  }
  await listener.listen("sevenx_fix_pending",()=>void drain(),()=>void drain());
  console.log(JSON.stringify({event:"fix_por_evento",debounceMs:0}));
  void drain();
  setInterval(()=>void drain(),20_000);
  setInterval(()=>{
    if(runs)console.log(JSON.stringify({fixRuns:runs,snapshots:writes,maxComputeMs:highMs}));
    runs=writes=highMs=0;
  },30_000);
  await new Promise<never>(()=>{});
}
