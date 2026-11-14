import {useMutation} from "@tanstack/react-query";
import {Sparkles} from "lucide-react";
import {Button} from "@/components/ui/button";
import {explainPick} from "@/lib/ai-pick-explainer.functions";

export function AiPickExplainer({matchId}:{matchId:string}){
  const m=useMutation({mutationFn:()=>explainPick({data:{matchId}})});
  return (
    <section aria-labelledby="ai-explain-title" className="mt-4 rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="ai-explain-title" className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-primary"/> Explicação do palpite
        </h2>
        <Button size="sm" variant="secondary" disabled={m.isPending} onClick={()=>m.mutate()}>
          {m.isPending?"Carregando…":m.data?"Atualizar":"Explicar"}
        </Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">Gerada a partir do palpite registrado antes do jogo, com os números gravados. Nada é recalculado aqui.</p>
      {m.isError&&<p role="alert" className="mt-3 text-sm text-destructive">{m.error instanceof Error?m.error.message:"Erro ao gerar."}</p>}
      {m.data?.text&&<p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{m.data.text}</p>}
      {m.data&&!m.data.text&&<p className="mt-3 text-sm text-muted-foreground">{m.data.reason}</p>}
    </section>
  );
}
