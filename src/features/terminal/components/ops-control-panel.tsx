import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { OctagonX, RefreshCw, ShieldCheck, ToggleLeft } from "lucide-react";
import { getOpsControl, pressEmergencyStop, runIntegrityNow, sendBotPickTestFn, sendTelegramTest, setOpsFlag } from "@/lib/ops-control.functions";
import { humanMs } from "@/lib/engine/latency";
import { friendlyCard, friendlySubcard } from "./terminal-friendly";

const LABEL: Record<string, string> = {
  integrity_recorder: "Gravar verificações do monitor de integridade",
  integrity_paper: "Gravar entradas simuladas (integrity-paper-v1)",
  copytrade_sim: "Simulação de copytrade",
  alerts: "Central de alertas",
};
const ACTION: Record<string, string> = { flag_changed: "Módulo alterado", emergency_stop: "Botão de emergência", reprocess_run: "Verificação manual", limits_changed: "Limites alterados", real_order: "Ordem real" };
const mb = (b: number) => (b / 1_048_576).toFixed(1).replace(".", ",") + " MB";

/** Seção 15: switches, emergency lock, measured usage and audit — outside the daily path. */
export function OpsControlPanel() {
  const read = useServerFn(getOpsControl);
  const setFlag = useServerFn(setOpsFlag);
  const stop = useServerFn(pressEmergencyStop);
  const run = useServerFn(runIntegrityNow);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["ops-control"], queryFn: () => read(), staleTime: 30_000, meta: { persist: false } });
  const refresh = () => void client.invalidateQueries({ queryKey: ["ops-control"] });
  const flag = useMutation({ mutationFn: (v: { key: string; enabled: boolean }) => setFlag({ data: v }), onSuccess: refresh });
  const [confirm, setConfirm] = useState(false);
  const emergency = useMutation({ mutationFn: () => stop(), onSuccess: () => { setConfirm(false); refresh(); } });
  const reprocess = useMutation({ mutationFn: () => run(), onSuccess: refresh });
  const tgTest = useServerFn(sendTelegramTest);
  const telegram = useMutation({ mutationFn: () => tgTest() });
  const pickTestFn = useServerFn(sendBotPickTestFn);
  const pickTest = useMutation({ mutationFn: () => pickTestFn() });
  const d = q.data;
  return (
    <section className={friendlyCard} aria-label="Administração e controle de risco">
      <h2 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck className="size-5" aria-hidden="true" /> Administração e controle de risco</h2>
      {q.isLoading && <p className="mt-2 text-sm text-muted-foreground">Carregando…</p>}
      {q.isError && <p role="alert" className="mt-2 text-sm text-red-300">{(q.error as Error).message}</p>}
      {d && (
        <div className="mt-3 space-y-4">
          <div className="rounded-xl border border-red-500/40 bg-red-500/5 p-3">
            <p className="font-semibold">Ordens reais: {d.realTrading.flag ? "LIGADAS" : "desligadas"}</p>
            <p className="text-sm text-muted-foreground">Ligue e configure em Operações › Conta real. O botão de emergência desliga as ordens reais e o copytrade real na hora.</p>
            {!confirm ? (
              <button type="button" onClick={() => setConfirm(true)} className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-red-500/60 px-3 text-sm font-bold text-red-200">
                <OctagonX className="size-4" aria-hidden="true" /> Botão de emergência
              </button>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span>Desligar agora as ordens reais e o copytrade real?</span>
                <button type="button" disabled={emergency.isPending} onClick={() => emergency.mutate()} className="min-h-10 rounded-lg bg-red-600 px-3 font-bold text-white">Bloquear agora</button>
                <button type="button" onClick={() => setConfirm(false)} className="min-h-10 rounded-lg border border-border px-3">Cancelar</button>
              </div>
            )}
            {emergency.data && <p role="status" className="mt-2 text-sm text-emerald-300">{emergency.data.blocked ? "Confirmado: ordens reais e copytrade real desligados. Registrado na auditoria." : "Atenção: o bloqueio não foi confirmado."}</p>}
          </div>

          <div className={friendlySubcard}>
            <p className="text-sm font-semibold">Alertas por Telegram: {d.telegram ? <span className="text-emerald-300">ligado</span> : <span className="text-muted-foreground">não configurado</span>}</p>
            {d.telegram && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" disabled={telegram.isPending} onClick={() => telegram.mutate()} className="min-h-9 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted disabled:opacity-60">
                  {telegram.isPending ? "Ativando…" : "Ativar robô (menu + teste)"}
                </button>
                {telegram.data && <span role="status" className={"text-xs " + (telegram.data.ok ? "text-emerald-300" : "text-red-300")}>{telegram.data.ok ? "Pronto: o menu chegou no seu Telegram." : telegram.data.reason}</span>}
                <button type="button" disabled={pickTest.isPending} onClick={() => pickTest.mutate()} className="min-h-9 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-muted disabled:opacity-60">
                  {pickTest.isPending ? "Enviando…" : "Testar palpite do bot (texto + imagem)"}
                </button>
                {pickTest.data && <span role="status" className={"text-xs " + (pickTest.data.ok ? "text-emerald-300" : "text-red-300")}>{pickTest.data.match ? `${pickTest.data.match}: ` : ""}{pickTest.data.detail}</span>}
                {pickTest.isError && <span role="alert" className="text-xs text-red-300">{(pickTest.error as Error).message}</span>}
              </div>
            )}
            {!d.telegram && <p className="text-xs text-muted-foreground">Crie um bot no Telegram com o @BotFather, mande uma mensagem para ele e descubra o seu chat id (por exemplo, com o @userinfobot). Depois, em Lovable Cloud → Secrets, cadastre <code>TELEGRAM_BOT_TOKEN</code> e <code>TELEGRAM_CHAT_ID</code>. Os alertas urgentes e importantes passam a chegar sozinhos, cada um uma vez só.</p>}
          </div>
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><ToggleLeft className="size-4" aria-hidden="true" /> Módulos</h3>
            <ul className="space-y-2">
              {Object.keys(LABEL).map((k) => {
                const on = (d.flags as Record<string, boolean>)[k] ?? false;
                return (
                  <li key={k} className={friendlySubcard + " flex flex-wrap items-center justify-between gap-2"}>
                    <span className="text-sm">{LABEL[k]}</span>
                    <button type="button" role="switch" aria-checked={on} aria-label={LABEL[k]} disabled={flag.isPending}
                      onClick={() => flag.mutate({ key: k, enabled: !on })}
                      className={"min-h-9 rounded-full border px-3 text-sm font-semibold " + (on ? "border-emerald-500/50 text-emerald-300" : "border-border text-muted-foreground")}>
                      {on ? "Ligado" : "Desligado"}
                    </button>
                  </li>
                );
              })}
            </ul>
            {flag.isError && <p role="alert" className="mt-1 text-sm text-red-300">{(flag.error as Error).message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Rodadas da coleta (24 h)", String(d.collector24h.runs)],
              ["Requisições à fonte", d.collector24h.requests.toLocaleString("pt-BR")],
              ["Respostas 429 (limite)", String(d.collector24h.rate429)],
              ["Rodadas com erro", `${d.collector24h.errorRuns} (${d.collector24h.errors} erros)`],
              ["Operações novas gravadas", d.collector24h.inserted.toLocaleString("pt-BR")],
              ["Duração típica da rodada", humanMs(d.collector24h.medianDurationMs)],
            ].map(([l, v]) => (
              <div key={l} className={friendlySubcard}><p className="text-xs text-muted-foreground">{l}</p><p className="font-bold">{v}</p></div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={reprocess.isPending} onClick={() => reprocess.mutate()} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold">
              <RefreshCw className={"size-4 " + (reprocess.isPending ? "animate-spin" : "")} aria-hidden="true" /> Rodar verificação do monitor agora
            </button>
            <span className="text-xs text-muted-foreground">Sem duplicatas: só grava quando algo mudou desde a última verificação.</span>
            {reprocess.data && <span role="status" className="text-sm">{reprocess.data.matches} partida(s), {reprocess.data.snapshots} verificação(ões) nova(s), {reprocess.data.entries} entrada(s).</span>}
            {reprocess.isError && <span role="alert" className="text-sm text-red-300">{(reprocess.error as Error).message}</span>}
          </div>

          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Uso do banco (maiores tabelas)</summary>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">{d.tables.map((t: { name: string; bytes: number; rows: number }) => <li key={t.name} className="flex justify-between gap-2"><span className="truncate font-mono text-xs">{t.name}</span><span className="text-xs text-muted-foreground">{mb(t.bytes)} · ~{t.rows.toLocaleString("pt-BR")} linhas</span></li>)}</ul>
          </details>
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Auditoria das ações de administração</summary>
            {d.audit.length ? <ul className="mt-2 space-y-1">{d.audit.map((a: { action: string; details: unknown; at: string }, i: number) => <li key={i} className="text-xs"><b>{ACTION[a.action] ?? a.action}</b> · {new Date(a.at).toLocaleString("pt-BR")} · <span className="font-mono">{JSON.stringify(a.details)}</span></li>)}</ul> : <p className="mt-2 text-xs text-muted-foreground">Nenhuma ação registrada ainda.</p>}
          </details>
          {d.gaps.map((g) => <p key={g} className="text-xs text-amber-300">Leitura incompleta: {g}</p>)}
        </div>
      )}
    </section>
  );
}
