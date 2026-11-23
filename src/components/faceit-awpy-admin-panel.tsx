import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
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
import {findCanonicalFaceitTargets,importOfficialPandaPlayer,linkFaceitToCanonical,getFaceitReviewQueue,rejectFaceitCandidate} from "@/lib/faceit-link.functions";
import {confirmAwpyTeamAttribution} from "@/lib/awpy-attestation.functions";
import {getAiEnrichmentStatus} from "@/lib/enrichment-status.functions";
import {getAiReliabilityDiagnostics} from "@/lib/ai-reliability.functions";
import {approveReviewedFaceitBatch} from "@/lib/ingestion/faceit-bulk-review";

type FaceitLinkCandidate={
  id:string;playerId:string;faceitId:string;
  playerName:string;playerUrl:string;faceitName:string;faceitUrl:string;
  playerCountry:string|null;faceitCountry:string|null;
  reason:string;discoveredAt:string;
};
export function FaceitAwpyAdminPanel(){
  const client=useQueryClient();
  const readReviewQueue=useServerFn(getFaceitReviewQueue);
  const reviewQueue=useQuery({
    queryKey:["faceit_player_candidate_review"],
    queryFn:()=>readReviewQueue(),staleTime:90_000,refetchInterval:4*60_000,
    refetchIntervalInBackground:false,retry:0,
  });
  const [reviewSelectedIds,setReviewSelectedIds]=useState<string[]>([]);
  const [reviewConfirmed,setReviewConfirmed]=useState(false);
  const [reviewErrors,setReviewErrors]=useState<string[]>([]);
  const candidates:FaceitLinkCandidate[]=reviewQueue.data?.candidates??[];
  const selectedIds=new Set(reviewSelectedIds);
  const selectedCount=candidates.filter(c=>selectedIds.has(c.id)).length;
  const allSelected=candidates.length>0&&selectedCount===candidates.length;
  const toggleReview=(id:string,checked:boolean)=>{
    setReviewSelectedIds(previous=>checked
      ?[...new Set([...previous,id])]
      :previous.filter(x=>x!==id));
    setReviewConfirmed(false);
    setReviewErrors([]);
  };
  const approveReview=useServerFn(linkFaceitToCanonical);
  const approveCandidates=useMutation({
    mutationFn:()=>approveReviewedFaceitBatch(
      candidates,selectedIds,reviewConfirmed,
      c=>approveReview({data:{kind:"player",entityId:c.playerId,faceitId:c.faceitId}}),
    ),
    onSuccess:result=>{
      const succeeded=result.approvedIds.length;
      const failed=result.failures.length;
      const names=new Map(candidates.map(c=>[c.id,c.playerName]));
      setReviewErrors(result.failures.map(f=>
        (names.get(f.id)??"Jogador")+": "+f.reason));
      setReviewSelectedIds(result.failures.map(f=>f.id));
      setReviewConfirmed(false);
      if(succeeded)toast.success(succeeded+" vínculo(s) confirmado(s) e auditado(s).");
      if(failed)toast.error(failed+" candidato(s) não puderam ser vinculados.");
      void client.invalidateQueries({queryKey:["faceit_player_candidate_review"]});
      void client.invalidateQueries({queryKey:["ai_enrichment_status_v2"]});
    },
    onError:(e:Error)=>toast.error(e.message),
  });
  const rejectReview=useServerFn(rejectFaceitCandidate);
  const rejectCandidate=useMutation({
    mutationFn:(candidateId:string)=>rejectReview({data:{candidateId}}),
    onSuccess:(_,candidateId)=>{
      toast.success("Correspondência descartada. Não será usada pelo modelo.");
      setReviewSelectedIds(current=>current.filter(id=>id!==candidateId));
      setReviewConfirmed(false);
      setReviewErrors([]);
      void client.invalidateQueries({queryKey:["faceit_player_candidate_review"]});
    },
    onError:(e:Error)=>toast.error(e.message),
  });
  const readReliability=useServerFn(getAiReliabilityDiagnostics);
  const reliability=useQuery({
    queryKey:["cs2_ai_reliability_4_pillars"],
    queryFn:()=>readReliability(),
    staleTime:60_000,refetchInterval:4*60_000,
    refetchIntervalInBackground:false,retry:0,
  });
  const readStatus=useServerFn(getAiEnrichmentStatus);
  const status=useQuery({queryKey:["ai_enrichment_status_v2"],
    queryFn:()=>readStatus(),staleTime:60_000,refetchInterval:3*60_000,
    refetchIntervalInBackground:false,retry:0});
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
  const [targetName,setTargetName]=useState("");
  const [targetId,setTargetId]=useState("");
  const [importedTarget,setImportedTarget]=useState<{id:string;name:string}|null>(null);
  const [confirmedLink,setConfirmedLink]=useState(false);
  const targetSearchFn=useServerFn(findCanonicalFaceitTargets);
  const targets=useMutation({
    mutationFn:()=>targetSearchFn({data:{kind,query:targetName.trim()||r?.name||""}}),
    onError:(err:Error)=>toast.error(err.message),
  });
  const importPlayerFn=useServerFn(importOfficialPandaPlayer);
  const importPlayer=useMutation({
    mutationFn:(externalId:string)=>importPlayerFn({data:{externalId}}),
    onSuccess:(result)=>{
      setImportedTarget({id:result.id,name:result.name});
      setTargetId(result.id);
      setConfirmedLink(false);
      toast.success(result.already?"Jogador PandaScore já cadastrado.":
        "Jogador importado pelo ID oficial. Confira a identidade antes de vincular.");
      void client.invalidateQueries({queryKey:["ai_enrichment_status_v2"]});
    },
    onError:(err:Error)=>toast.error(err.message),
  });
  const linkFn=useServerFn(linkFaceitToCanonical);
  const link=useMutation({
    mutationFn:()=>{
      if(!r||!targetId||!confirmedLink)throw new Error("Confirme a identidade manualmente.");
      return linkFn({data:{kind,entityId:targetId,faceitId:r.id}});
    },
    onSuccess:(v)=>{
      toast.success(v.already?"Vínculo já existia.":"Identidade FACEIT vinculada e auditada.");
      setTargetId("");setConfirmedLink(false);setImportedTarget(null);
      void client.invalidateQueries({queryKey:["ai_enrichment_status_v2"]});
      void client.invalidateQueries({queryKey:["faceit_player_candidate_review"]});
    },
    onError:(e:Error)=>toast.error(e.message),
  });
  const [ids1,setIds1]=useState("");
  const [ids2,setIds2]=useState("");
  const [confirmedAwpy,setConfirmedAwpy]=useState(false);
  const attestFn=useServerFn(confirmAwpyTeamAttribution);
  const attest=useMutation({
    mutationFn:()=>{
      if(!parsed)throw new Error("Importe primeiro o relatório.");
      const list=(v:string)=>v.split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean);
      return attestFn({data:{
        demoSha256:parsed.demoSha256,team1SteamIds:list(ids1),
        team2SteamIds:list(ids2),confirmed:confirmedAwpy,
      }});
    },
    onSuccess:()=>toast.success("Jogadores atribuídos e disponíveis ao treinamento futuro."),
    onError:(e:Error)=>toast.error(e.message),
  });
  return <section className="mb-10 space-y-3">
    <SectionTitle eyebrow="Fontes complementares de CS2"
      title="Pesquisa FACEIT e análise de demos Awpy"/>
    <Card className="space-y-3 p-4">
      <div className="space-y-1">
        <strong className="text-sm">Confiabilidade verificada do 7x Intelligence AI</strong>
        <p className="text-xs text-muted-foreground">
          Os indicadores só ficam positivos quando existem evidências observadas,
          histórico prospectivo suficiente e testes confiáveis. Não são garantias de vitória.
        </p>
      </div>
      {reliability.isError&&<p role="alert" className="text-xs text-warning">
        Auditoria indisponível. Não foi possível comprovar a confiabilidade neste momento.
      </p>}
      {!reliability.data&&!reliability.isError&&
        <p className="text-xs text-muted-foreground">Verificando os quatro critérios…</p>}
      {reliability.data&&<div className="grid gap-3 sm:grid-cols-2">
        {([
          {name:"Estrutura do software",data:reliability.data.software},
          {name:"Qualidade das previsões",data:reliability.data.predictions},
          {name:"Aprendizado FACEIT/Awpy",data:reliability.data.sources},
          {name:"Confiabilidade do histórico",data:reliability.data.history},
        ] as const).map(item=><div key={item.name}
          className="space-y-1 rounded-md border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-xs">{item.name}</strong>
            <Badge variant={item.data.grade==="high"?"success":
              item.data.grade==="developing"?"warning":"muted"}>
              {item.data.grade==="high"?"Alta, demonstrada":
                item.data.grade==="developing"?"Em validação":"Ainda não comprovada"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{item.data.reason}</p>
        </div>)}
      </div>}
      {reliability.data&&<p className="text-xs text-muted-foreground">
        Previsões verificáveis: {reliability.data.scored} ·
        Brier: {reliability.data.brier?.toFixed(4)??"indisponível"} ·
        Elo: {reliability.data.eloBrier?.toFixed(4)??"indisponível"} ·
        Erro de calibração: {reliability.data.calibrationError===null?
          "indisponível":(100*reliability.data.calibrationError).toFixed(1).replace(".", ",")+"%"}.
      </p>}
    </Card>
    {status.data&&<Card className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm">Agentes de dados e treinamento da IA V2</strong>
        <Badge variant={status.data.eligible?"success":"muted"}>
          {status.data.eligible?"Modelo enriquecido aprovado":"Modelo enriquecido em pesquisa"}
        </Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <p>FACEIT: <strong>{status.data.apiAuthenticated?"API autenticada":
          status.data.configured?"Chave presente, teste pendente":"Chave pendente"}</strong></p>
        <p>Jogadores importados: <strong>{status.data.playersImported}</strong></p>
        <p>Elencos observados: <strong>{status.data.rosterObservations}</strong></p>
        <p>Vínculos FACEIT: <strong>{status.data.faceitLinked}</strong></p>
        <p>Snapshots: <strong>{status.data.faceitSnapshots}</strong></p>
        <p>Demos atribuídas: <strong>{status.data.verifiedDemos}/{status.data.demoReports}</strong></p>
        <p>Treino: <strong>{status.data.trainingRows}</strong></p>
        <p>Teste posterior: <strong>{status.data.holdoutRows}</strong></p>
        <p>Exemplos FACEIT: <strong>{status.data.faceitSamples}</strong></p>
        <p>Exemplos Awpy: <strong>{status.data.awpySamples}</strong></p>
      </div>
      {status.data.challengerBrier!==null&&<p className="text-xs">Brier da V2: {status.data.challengerBrier.toFixed(4)} · Elo: {status.data.eloBrier?.toFixed(4)??"—"} · Elo + forma: {status.data.formBrier?.toFixed(4)??"—"} · Equipes distintas: {status.data.distinctTeams??"—"}</p>}
      <p className="text-xs text-muted-foreground">{status.data.reason}</p>
      {status.data.apiAuthenticated&&<p className="text-xs text-success">
        A chave foi validada por consulta autenticada à FACEIT CS2.
        A identidade de cada jogador ainda requer confirmação separada.
      </p>}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant={status.data.lastCollectorStatus==="success"?"success":"muted"}>
          {status.data.lastCollectorStatus==="success"?"Agente executou":
            status.data.lastCollectorStatus==="error"?"Falha no agente":
            status.data.lastCollectorStatus==="partial"?"Agente parcial":
            "Agente sem execução confirmada"}
        </Badge>
        {status.data.lastCollector&&<span className="text-muted-foreground">
          Último ciclo: {new Date(status.data.lastCollector).toLocaleString("pt-BR")}
        </span>}
      </div>
      {status.data.lastCollectorIssue&&<p className="text-xs text-warning" role="alert">
        {status.data.lastCollectorIssue}
      </p>}
      <p className="text-[11px] text-muted-foreground">
        Agente agendado a cada 4 horas via GitHub Actions. O ciclo pode atrasar.
        Sem dados com horário anterior à partida, o Elo continua sendo referência.
      </p>
    </Card>}
    {status.isError&&<p role="alert" className="text-xs text-warning">
      Diagnóstico de agentes indisponível. Consulte os registros do servidor.
    </p>}
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm">Verificação automática FACEIT · jogadores profissionais</strong>
        <Badge variant="muted">{reviewQueue.data?.candidates.length??0} sem identidade oficial comprovada</Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        O sistema importa jogadores pelo ID PandaScore e verifica automaticamente
        identidades FACEIT a cada 30 minutos. Não é necessário aprovar perfis
        manualmente. Vínculos com SteamID64 oficial idêntico são aprovados
        sozinhos; os demais continuam sem acesso ao treinamento até existir prova.
      </p>
      <details className="rounded-md border p-3 text-xs">
        <summary className="cursor-pointer font-medium">
          Ver candidatos ainda sem prova (revisão manual opcional)
        </summary>
      {reviewQueue.isError&&<p className="text-xs text-warning" role="alert">
        A lista de candidatos está indisponível. Confira se a migração 0009 foi aplicada.
      </p>}
      {reviewQueue.isPending&&<p className="text-xs text-muted-foreground">
        Buscando candidatos do banco…
      </p>}
      {reviewQueue.data&&reviewQueue.data.candidates.length===0&&
        <p className="text-xs text-muted-foreground">
          Nenhuma identidade aguardando revisão. O agente continuará pesquisando novos jogadores.
        </p>}
      {candidates.length>0&&<div className="space-y-3 border-t pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium tabular-nums">
            {selectedCount} de {candidates.length} selecionados
          </span>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline"
              disabled={approveCandidates.isPending||allSelected}
              onClick={()=>{
                setReviewSelectedIds(candidates.map(c=>c.id));
                setReviewConfirmed(false);setReviewErrors([]);
              }}>Selecionar tudo</Button>
            <Button size="sm" variant="outline"
              disabled={approveCandidates.isPending||selectedCount===0}
              onClick={()=>{
                setReviewSelectedIds([]);
                setReviewConfirmed(false);setReviewErrors([]);
              }}>Limpar seleção</Button>
          </div>
        </div>
        <label className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning/5 p-2.5 text-xs leading-5">
          <input type="checkbox" checked={reviewConfirmed}
            disabled={selectedCount===0||approveCandidates.isPending}
            onChange={e=>setReviewConfirmed(e.target.checked)}
            className="mt-0.5"/>
          Confirmo que conferi em fontes independentes a identidade de
          TODOS os jogadores selecionados. Não estou aprovando só
          porque o nickname ou o país coincidem.
        </label>
        <Button size="sm" disabled={!reviewConfirmed||selectedCount===0||
          approveCandidates.isPending||rejectCandidate.isPending}
          onClick={()=>approveCandidates.mutate()}>
          {approveCandidates.isPending?"Confirmando vínculos…":
            "Confirmar selecionados ("+selectedCount+")"}
        </Button>
        <p className="text-[11px] leading-4 text-muted-foreground">
          Cada vínculo será conferido novamente pela API FACEIT e
          auditado no servidor. Vínculos conflitantes serão recusados.
          Selecionar tudo não comprova identidade.
        </p>
        {reviewErrors.length>0&&<div role="alert"
          className="space-y-1 rounded-md border border-warning/30 p-2 text-xs">
          <strong>Não confirmados ({reviewErrors.length}):</strong>
          {reviewErrors.map((item,i)=><p key={i}>{item}</p>)}
        </div>}
      </div>}
      {reviewQueue.data&&<div className="max-h-[480px] space-y-2 overflow-y-auto">
        {reviewQueue.data.candidates.map((c:FaceitLinkCandidate)=><div key={c.id}
          className="space-y-2 rounded-md border p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{c.playerName} ({c.playerCountry??"país não informado"})</strong>
            <Badge variant="muted">Pendente, não confirmado</Badge>
          </div>
          <p>FACEIT: <strong>{c.faceitName}</strong>
            {" · "}{c.faceitCountry??"país não informado"}</p>
          <p className="text-muted-foreground">
            {c.reason==="nickname_and_country_candidate"?
              "Nickname e país coincidem, mas não confirmam identidade.":
              "Somente nickname coincide. Identidade com evidência insuficiente."}
          </p>
          <div className="flex flex-wrap gap-3">
            <a className="text-primary underline" href={c.playerUrl}
              target="_blank" rel="noopener noreferrer">Perfil PandaScore</a>
            <a className="text-primary underline" href={c.faceitUrl}
              target="_blank" rel="noopener noreferrer">Perfil FACEIT</a>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox"
                aria-label={"Selecionar "+c.playerName+" para confirmação"}
                checked={selectedIds.has(c.id)}
                disabled={approveCandidates.isPending||rejectCandidate.isPending}
                onChange={e=>toggleReview(c.id,e.target.checked)}/>
              Selecionar
            </label>
            <Button size="sm" variant="outline"
              disabled={approveCandidates.isPending||rejectCandidate.isPending}
              onClick={()=>rejectCandidate.mutate(c.id)}>Descartar</Button>
          </div>
        </div>)}
      </div>}
      </details>
    </Card>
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
          <select value={kind} onChange={e=>{
              setKind(e.target.value as "player"|"team");
              setTargetId("");setTargetName("");setImportedTarget(null);setConfirmedLink(false);
            }}
            aria-label="Tipo de pesquisa FACEIT"
            className="rounded-md border bg-background px-2 py-2 text-xs">
            <option value="player">Jogador</option>
            <option value="team">Equipe</option>
          </select>
          <Input value={query} onChange={e=>{
              setQuery(e.target.value);
              setTargetId("");setImportedTarget(null);setConfirmedLink(false);
            }}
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
          <div className="space-y-2 border-t pt-3">
            <strong>Vincular a um registro real do histórico</strong>
            <p className="text-muted-foreground">Confira manualmente os dois perfis.
              Nicknames iguais não comprovam que sejam a mesma pessoa ou equipe.</p>
            <div className="flex gap-2">
              <Input value={targetName}
                onChange={e=>{setTargetName(e.target.value);setTargetId("");
                  setImportedTarget(null);setConfirmedLink(false);}}
                maxLength={60} placeholder="Nick profissional ou ID PandaScore (ex.: donk)"/>
              <Button size="sm" variant="outline"
                disabled={targets.isPending||!(targetName.trim()||r?.name)}
                onClick={()=>targets.mutate()}>{targets.isPending?"Buscando…":"Localizar"}</Button>
            </div>
            <p className="text-muted-foreground">
              O nickname FACEIT pode ser diferente do nickname competitivo.
              Pesquise pelo nome usado nos campeonatos, nome real local ou ID PandaScore.
              A busca consulta o banco e a API oficial PandaScore, sem vincular por apelido.
            </p>
            {targets.data&&<select className="w-full rounded-md border bg-background p-2"
              value={targetId} aria-label="Identidade canônica"
              onChange={e=>{setTargetId(e.target.value);setConfirmedLink(false);}}>
              <option value="">Escolha a identidade correta</option>
              {targets.data.targets.map((t:{id:string;name:string;realName:string|null})=>
                <option key={t.id} value={t.id}>
                  {t.name}{t.realName?" · "+t.realName:""} ({t.id.slice(0,8)})
                </option>)}
              {importedTarget&&!targets.data.targets.some((t:{id:string})=>t.id===importedTarget.id)&&
                <option value={importedTarget.id}>{importedTarget.name} · importado do PandaScore</option>}
            </select>}
            {targets.data?.providerError&&kind==="player"&&
              <p role="alert" className="text-xs text-warning">
                Busca externa: {targets.data.providerError}
              </p>}
            {targets.data&&targets.data.pandaCandidates.length>0&&kind==="player"&&
              <div className="space-y-2 rounded-md border p-2">
                <strong>Jogadores encontrados diretamente na PandaScore</strong>
                <p className="text-muted-foreground">
                  Se o jogador ainda não aparece no histórico local, importe pelo ID
                  oficial. Importar NÃO comprova que esse perfil seja o usuário FACEIT.
                </p>
                {targets.data.pandaCandidates.map((p:{
                  externalId:string;nickname:string;realName:string|null;
                  teamName:string|null;country:string|null;
                })=><div key={p.externalId}
                  className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
                  <div>
                    <strong>{p.nickname}</strong>
                    <p className="text-muted-foreground">
                      {p.realName??"Nome real indisponível"} ·
                      {p.teamName?" "+p.teamName+" ·":""} {p.country??"sem país"} ·
                      ID {p.externalId}
                    </p>
                  </div>
                  <Button size="sm" variant="outline" disabled={importPlayer.isPending}
                    onClick={()=>importPlayer.mutate(p.externalId)}>
                    {importPlayer.isPending?"Importando…":"Importar registro"}
                  </Button>
                </div>)}
              </div>}
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={confirmedLink}
                onChange={e=>setConfirmedLink(e.target.checked)}/>
              Confirmei a identidade comparando os perfis e a equipe/jogador real.
            </label>
            <Button size="sm" disabled={!targetId||!confirmedLink||link.isPending}
              onClick={()=>link.mutate()}>Confirmar vínculo FACEIT</Button>
          </div>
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
        {parsed&&<div className="space-y-2 border-t pt-3 text-xs">
          <strong>Atribuir jogadores às duas equipes do jogo</strong>
          <p className="text-muted-foreground">Depois de importar o relatório,
            confira manualmente quem representou cada equipe. Awpy não
            reconhece automaticamente as organizações por CT/T.</p>
          <div className="max-h-32 overflow-y-auto rounded-md border p-2">
            {parsed.players.map((p,i)=><p key={i} className="font-mono text-[10px]">
              {p.name} · {p.steamId??"Steam ID ausente"}
            </p>)}
          </div>
          <label className="block font-semibold">Steam IDs da equipe 1 (separados por vírgula)</label>
          <Input value={ids1} onChange={e=>setIds1(e.target.value)}
            placeholder="76561198..., 76561198..."/>
          <label className="block font-semibold">Steam IDs da equipe 2 (separados por vírgula)</label>
          <Input value={ids2} onChange={e=>setIds2(e.target.value)}
            placeholder="76561198..., 76561198..."/>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmedAwpy}
              onChange={e=>setConfirmedAwpy(e.target.checked)}/>
            Confirmei os jogadores e suas equipes na partida concluída original.
          </label>
          <Button size="sm" disabled={!confirmedAwpy||!upload.isSuccess||attest.isPending}
            onClick={()=>attest.mutate()}>Validar atribuição para treinamento</Button>
        </div>}
      </Card>
    </div>
  </section>;
}
