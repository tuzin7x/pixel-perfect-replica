import {useState} from "react";
import {useMutation} from "@tanstack/react-query";
import {useServerFn} from "@tanstack/react-start";
import {toast} from "sonner";
import {Database,FileJson,Search} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {SectionTitle} from "@/components/status";
import {getFaceitResearch} from "@/lib/faceit.functions";
import {importAwpyDemoReport} from "@/lib/awpy.functions";
import {validateAwpyDemoReport,type AwpyDemoReport} from "@/lib/awpy-report";

export function FaceitAwpyAdminPanel(){
  const [kind,setKind]=useState<"player"|"team">("player");
  const [query,setQuery]=useState("");
  const search=useServerFn(getFaceitResearch);
  const research=useMutation({
    mutationFn:()=>search({data:{kind,query:query.trim()}}),
    onError:(error:Error)=>toast.error(error.message),
  });
  const importReport=useServerFn(importAwpyDemoReport);
  const [parsed,setParsed]=useState<AwpyDemoReport|null>(null);
  const [fileError,setFileError]=useState<string|null>(null);
  const upload=useMutation({
    mutationFn:async()=>{if(!parsed)throw new Error("Nenhum relatório validado.");
      return importReport({data:parsed});},
    onSuccess:(r)=>toast.success(r.duplicate?
      "Relatório já cadastrado. Nenhuma duplicação realizada.":
      "Relatório Awpy registrado com sucesso."),
    onError:(error:Error)=>toast.error(error.message),
  });
  const r=research.data?.result;
  return <section className="mb-10 space-y-3">
    <SectionTitle eyebrow="Fontes complementares de CS2"
      title="Pesquisa FACEIT e análise de demos Awpy"/>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <strong className="flex items-center gap-2 text-sm">
            <Search className="size-4 text-primary"/> FACEIT Data API
          </strong>
          <Badge variant="muted">Consulta real · somente admin</Badge>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          Consulta jogadores ou equipes FACEIT pelo nickname exato. Não vincula
          automaticamente uma equipe FACEIT a um time profissional do PandaScore.
          Usa FACEIT_API_KEY apenas no servidor.
        </p>
        <div className="flex gap-2">
          <select value={kind} onChange={e=>setKind(e.target.value as "player"|"team")}
            aria-label="Tipo de pesquisa FACEIT"
            className="rounded-md border bg-background px-2 py-2 text-xs">
            <option value="player">Jogador</option>
            <option value="team">Equipe</option>
          </select>
          <Input value={query} onChange={e=>setQuery(e.target.value)}
            maxLength={60} placeholder="Nickname exato no FACEIT"
            onKeyDown={e=>{if(e.key==="Enter"&&!research.isPending&&query.trim().length>=2)
              research.mutate();}}/>
          <Button size="sm" disabled={research.isPending||query.trim().length<2}
            onClick={()=>research.mutate()}>
            {research.isPending?"Buscando…":"Pesquisar"}
          </Button>
        </div>
        {research.isSuccess&&!r&&<p className="text-xs text-muted-foreground">
          Nada encontrado com identificação única. Confira o nickname.
        </p>}
        {r&&<div className="space-y-2 rounded-md border p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <strong>{r.name}</strong>
            <a className="text-primary underline" href={r.sourceUrl}
              target="_blank" rel="noopener noreferrer">Ver fonte FACEIT</a>
          </div>
          {r.elo!==null&&<p>Elo FACEIT: <strong>{r.elo}</strong></p>}
          {r.skillLevel!==null&&<p>Nível: {r.skillLevel}</p>}
          {r.statistics.length===0&&<p className="text-muted-foreground">
            A FACEIT não retornou métricas gerais para este perfil.
          </p>}
          <div className="grid grid-cols-2 gap-2">
            {r.statistics.map(s=><div key={s.name} className="rounded bg-muted/15 p-2">
              <p className="text-muted-foreground">{s.name}</p><strong>{s.value}</strong>
            </div>)}
          </div>
          {r.segments.map(x=><div key={x.label} className="border-t pt-2">
            <strong>{x.label}</strong>
            <p className="mt-1 text-muted-foreground">
              {x.stats.map(s=>s.name+": "+s.value).join(" · ")}
            </p>
          </div>)}
          <p className="text-muted-foreground">Estatísticas FACEIT são descritivas,
            não um palpite nem percentual de vitória profissional.</p>
        </div>}
      </Card>
      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <strong className="flex items-center gap-2 text-sm">
            <Database className="size-4 text-primary"/> Awpy · demos CS2
          </strong>
          <Badge variant="muted">Análise pós-jogo</Badge>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          Processe uma demo autorizada localmente com Awpy e importe apenas o JSON
          de resultados. A demo não é enviada. Exige migração
          <code className="mx-1">0005_awpy_demo_reports.sql</code> aplicada no Supabase.
        </p>
        <div className="rounded-md bg-muted/15 p-2 font-mono text-[10px] leading-5 break-all">
          python scripts/awpy_extract.py game.dem --match-id UUID --output report.json
        </div>
        <label className="block text-xs font-semibold" htmlFor="awpy-file">
          Relatório JSON do Awpy
        </label>
        <input id="awpy-file" type="file" accept=".json,application/json"
          className="w-full text-xs file:mr-3 file:rounded-md file:border file:bg-muted/20 file:px-3 file:py-2"
          onChange={e=>{
            setParsed(null);setFileError(null);
            const file=e.target.files?.[0];
            if(!file)return;
            if(file.size>65_536){setFileError("Arquivo maior que 64 KB.");return;}
            void file.text().then(text=>{
              try{setParsed(validateAwpyDemoReport(JSON.parse(text)));}
              catch(error){setFileError(error instanceof Error?error.message:
                "Relatório inválido.");}
            }).catch(()=>setFileError("Não foi possível ler o arquivo."));
          }}/>
        {fileError&&<p role="alert" className="text-xs text-destructive">{fileError}</p>}
        {parsed&&<div className="space-y-1 rounded-md border p-3 text-xs">
          <p className="flex items-center gap-2 font-semibold"><FileJson className="size-4"/>
            {parsed.mapName} · {parsed.rounds} rounds
          </p>
          <p>{parsed.players.length} jogadores · {parsed.kills} eventos de kill</p>
          <p className="break-all text-muted-foreground">Partida: {parsed.matchId}</p>
          <p className="text-muted-foreground">
            Só será aceito se a partida estiver concluída no banco.
            Os dados não são injetados retroativamente nas previsões.
          </p>
        </div>}
        <Button disabled={!parsed||upload.isPending} onClick={()=>upload.mutate()}>
          {upload.isPending?"Importando…":"Importar análise para o banco"}
        </Button>
      </Card>
    </div>
  </section>;
}
