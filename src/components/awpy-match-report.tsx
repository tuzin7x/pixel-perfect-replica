import {useQuery} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {Card} from "@/components/ui/card";
import {getAwpyMatchReports} from "@/lib/awpy.functions";

type Saved={
  id:string;map_name:string;round_count:number;kill_count:number;
  player_stats:unknown;imported_at:string;demo_sha256:string;
};
export function AwpyMatchReport({matchId}:{matchId:string}){
  const get=useServerFn(getAwpyMatchReports);
  const q=useQuery({queryKey:["awpy_reports",matchId],queryFn:()=>get({data:{matchId}}),
    staleTime:90_000,retry:false});
  if(q.isLoading||q.data?.ready===false||!q.data?.reports?.length)return null;
  if(q.isError)return null;
  return <section className="mt-4">
    <Card className="space-y-3 p-4">
      <div>
        <h2 className="text-sm font-bold">Estatísticas de demos · Awpy</h2>
        <p className="text-xs text-muted-foreground">
          Dados extraídos de arquivos .dem por um administrador. A associação
          à partida foi declarada no momento da importação e não valida
          automaticamente os elencos ou a autoria da gravação.
        </p>
      </div>
      {(q.data.reports as Saved[]).map(report=>{
        const players=Array.isArray(report.player_stats)?report.player_stats:[];
        return <div key={report.id} className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <strong>{report.map_name}</strong>
            <span className="text-muted-foreground">
              {report.round_count} rounds · {report.kill_count} kills
            </span>
          </div>
          <div tabIndex={0} role="region" aria-label="Tabela do relatório da partida" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            <table className="w-full text-left text-[11px]">
              <thead className="border-b text-muted-foreground">
                <tr><th className="py-2 pr-3">Jogador</th>
                  <th className="pr-3">K</th><th className="pr-3">D</th>
                  <th className="pr-3">A</th><th className="pr-3">ADR</th>
                  <th>KAST</th></tr>
              </thead>
              <tbody>{players.filter((p):p is Record<string,unknown>=>
                !!p&&typeof p==="object"&&!Array.isArray(p)).slice(0,30).map((p,i)=>
                <tr key={String(p.steamId??i)} className="border-b last:border-0">
                  <td className="py-1.5 pr-3">{String(p.name??"—")}</td>
                  <td className="pr-3">{String(p.kills??"—")}</td>
                  <td className="pr-3">{String(p.deaths??"—")}</td>
                  <td className="pr-3">{String(p.assists??"—")}</td>
                  <td className="pr-3">{p.adr===null?"—":String(p.adr)}</td>
                  <td>{p.kast===null?"—":String(p.kast)+"%"}</td>
                </tr>)}</tbody>
            </table>
          </div>
          <p className="text-[10px] text-muted-foreground">
            Importado em {new Date(report.imported_at).toLocaleDateString("pt-BR")} ·
            SHA-256 {report.demo_sha256.slice(0,12)}…
          </p>
        </div>;
      })}
    </Card>
  </section>;
}
