import {createServerFn} from "@tanstack/react-start";
import {requireSupabaseAuth} from "@/integrations/supabase/auth-middleware";

/**
 * Claude explains, in pt-BR, the pre-game analysis already computed by the
 * deterministic engine. It never produces probabilities or picks: it only
 * receives the engine's output and must restate it.
 */
const MODEL="anthropic/claude-sonnet-5";

const SYSTEM=`Você é o analista do 7x Intelligence (CS2). Explique em português do Brasil, em até 120 palavras, a análise pré-jogo fornecida em JSON.
Regras obrigatórias:
- Use SOMENTE os dados do JSON. Nunca invente estatísticas, jogadores, notícias ou resultados.
- Nunca crie, altere ou estime probabilidades, odds ou palpites. Se não houver palpite (pickTeamName nulo), explique por que o bot se absteve.
- Cite a probabilidade apenas se "probability1" existir, exatamente como está.
- Mencione os principais riscos e lacunas de dados.
- Não recomende apostas com dinheiro real. Texto corrido, sem títulos.`;

export const explainPick=createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .validator((input:{matchId:string})=>{
    if(typeof input?.matchId!=="string"||!/^[0-9a-f-]{36}$/i.test(input.matchId))
      throw new Error("Partida inválida.");
    return {matchId:input.matchId};
  })
  .handler(async({context,data})=>{
    const key=process.env.LOVABLE_API_KEY;
    if(!key)throw new Error("IA não configurada.");
    const {computePregameInsights}=await import("@/lib/pregame-insights.server");
    const {insights}=await computePregameInsights(context.supabase,{matchIds:[data.matchId],includeNews:false});
    const i=insights[data.matchId];
    if(!i)return {text:null as string|null,reason:"Sem análise pré-jogo disponível para esta partida."};
    const payload={
      type:i.type,title:i.title,reason:i.reason,pickTeamName:i.pickTeamName,
      probability1:i.recordedPregameModel?i.probability1:null,confidenceLabel:i.confidenceLabel,
      evidence:i.evidence,strengths:i.strengths,risks:i.risks,
      form1:i.form1,form2:i.form2,h2h:i.h2h,rank1:i.rank1,rank2:i.rank2,
    };
    const res=await fetch("https://ai.gateway.lovable.dev/v1/messages",{
      method:"POST",
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${key}`,"X-Lovable-AIG-SDK":"fetch"},
      body:JSON.stringify({model:MODEL,max_tokens:1200,stream:true,system:SYSTEM,
        messages:[{role:"user",content:JSON.stringify(payload)}]}),
    });
    if(!res.ok||!res.body){
      const msg=res.status===402?"Créditos de IA esgotados.":res.status===429?"Muitas solicitações; tente em instantes.":`Falha na IA (${res.status}).`;
      throw new Error(msg);
    }
    const reader=res.body.getReader();const dec=new TextDecoder();
    let buf="",text="",refused=false;
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      buf+=dec.decode(value,{stream:true});
      const lines=buf.split("\n");buf=lines.pop()??"";
      for(const l of lines){
        if(!l.startsWith("data:"))continue;
        try{
          const ev=JSON.parse(l.slice(5));
          if(ev.type==="content_block_delta"&&ev.delta?.type==="text_delta")text+=ev.delta.text;
          if(ev.type==="message_delta"&&ev.delta?.stop_reason==="refusal")refused=true;
          if(ev.type==="error")throw new Error(ev.error?.message??"Erro na IA.");
        }catch(e){if(e instanceof SyntaxError)continue;throw e;}
      }
    }
    if(refused)return {text:null,reason:"A IA recusou gerar esta explicação."};
    return {text:text.trim()||null,reason:text.trim()?null:"A IA não retornou texto."};
  });
