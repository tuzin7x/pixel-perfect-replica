import { useState } from "react";
import { friendlyOrderReason } from "@/lib/engine/order-reason";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, ShieldCheck, Wallet } from "lucide-react";
import {
  approveCopyOrder,
  cancelOrder,
  getTradingStatus,
  saveLimits,
} from "@/lib/trading.functions";
import { setOpsFlag } from "@/lib/ops-control.functions";
import { currentUserQuery } from "@/lib/queries";
import { holdsRealAccount } from "@/lib/real-account";

const STATUS: Record<string, string> = {
  detected: "aguardando aprovação",
  eligible: "elegível",
  discarded: "descartada",
  submitted: "enviada",
  partially_filled: "executada em parte",
  filled: "executada",
  rejected: "recusada",
  cancelled: "cancelada",
  failed: "falhou",
};
const TONE: Record<string, string> = {
  filled: "text-emerald-300",
  partially_filled: "text-emerald-300",
  submitted: "text-sky-300",
  discarded: "text-muted-foreground",
  rejected: "text-red-300",
  failed: "text-red-300",
  cancelled: "text-muted-foreground",
};
const usd = (x: number) => "US$ " + x.toFixed(2).replace(".", ",");

/** The owner's real account (R58/R60): read only for the owner; every other account trades with its own wallet. */
export function useTradingStatus() {
  const read = useServerFn(getTradingStatus);
  const holder = holdsRealAccount(useQuery(currentUserQuery).data?.id);
  return useQuery({
    queryKey: ["trading-status"],
    queryFn: () => read(),
    enabled: holder,
    staleTime: 15_000,
    refetchInterval: 30_000,
    meta: { persist: false },
  });
}

/** Seções 10-12: conta real (dona, Colômbia). Real and simulated never look alike: this panel is the only real one. */
export function RealTradingPanel() {
  const q = useTradingStatus();
  const client = useQueryClient();
  const refresh = () => void client.invalidateQueries({ queryKey: ["trading-status"] });
  const setFlag = useServerFn(setOpsFlag);
  const flag = useMutation({
    mutationFn: (v: { key: string; enabled: boolean }) => setFlag({ data: v }),
    // One click turns it on: the switch shows the new state at once (owner 2026-11-24: "clicar 500 vezes").
    onMutate: (v) => client.setQueryData(["trading-status"], (old: any) => old ? { ...old, flags: { ...old.flags, [v.key === "real_trading" ? "real" : "copy"]: v.enabled } } : old),
    onSettled: refresh,
  });
  const save = useServerFn(saveLimits);
  const limits = useMutation({
    mutationFn: (v: Parameters<typeof save>[0]["data"]) => save({ data: v }),
    onSuccess: refresh,
  });
  const cancel = useServerFn(cancelOrder);
  const cancelM = useMutation({
    mutationFn: (id: string) => cancel({ data: { id } }),
    onSuccess: refresh,
  });
  const approve = useServerFn(approveCopyOrder);
  const approveM = useMutation({
    mutationFn: (id: string) => approve({ data: { id } }),
    onSuccess: refresh,
  });
  const d = q.data;
  const [form, setForm] = useState<Record<string, number> | null>(null);
  const f =
    form ??
    (d
      ? {
          maxOrderUsd: d.settings.maxOrderCents / 100,
          maxDayUsd: d.settings.maxDayCents / 100,
          maxPriceCents: Math.round(d.settings.maxPrice * 100),
          maxSignalAgeS: d.settings.maxSignalAgeS,
          copyMinSourceUsd: d.settings.copyMinSourceUsd,
          maxDriftCents: Math.round(d.settings.maxPriceDrift * 100),
        }
      : null);
  return (
    <section
      className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.04] p-4"
      aria-label="Conta real"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Wallet className="size-5" aria-hidden="true" /> Conta real na Polymarket
        </h2>
        <span className="rounded-full border border-emerald-500/60 px-2 py-0.5 text-[11px] font-bold uppercase text-emerald-200">
          dinheiro real
        </span>
      </div>
      {q.isLoading && <p className="mt-2 text-sm text-muted-foreground">Verificando a conta…</p>}
      {q.isError && (
        <p role="alert" className="mt-2 text-sm text-red-300">
          {(q.error as Error).message}
        </p>
      )}
      {d && f && (
        <div className="mt-3 space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-border/60 p-3">
              <p className="text-xs text-muted-foreground">{d.executor === "vps" ? "Servidor de Estocolmo" : "Carteira no servidor"}</p>
              {d.executor === "vps" ? (
                !d.vps?.alive ? <p className="font-semibold text-amber-300">desligado</p>
                  : <p className={"font-semibold " + (d.vps.keyOk ? "text-emerald-300" : "text-amber-300")}>
                      ligado · {d.vps.mode === "real" ? "modo real" : "modo teste"}{d.vps.keyOk ? "" : " · sem chave"}
                    </p>
              ) : d.secretsOk ? (
                <p className="font-semibold text-emerald-300">configurada</p>
              ) : (
                <p className="font-semibold text-amber-300">não configurada</p>
              )}
              {d.executor === "vps" && d.vps?.alive && d.vps.feeds && (
                <p className="text-[11px] text-muted-foreground">
                  tempo real: {String(d.vps.feeds.rtds ?? "—")} · blockchain: {String(d.vps.feeds.chain ?? "—")}
                  {d.vps.feeds.lastLatencyMs != null ? ` · última cópia ${Math.round(Number(d.vps.feeds.lastLatencyMs))} ms após o negócio` : ""}
                </p>
              )}
              {d.account?.funder && (
                <p className="truncate font-mono text-xs">{d.account.funder}</p>
              )}
              {d.account?.error && <p className="text-xs text-red-300">{d.account.error}</p>}
            </div>
            <div className="rounded-xl border border-border/60 p-3">
              <p className="text-xs text-muted-foreground">País visto pela Polymarket (servidor)</p>
              <p
                className={
                  "font-semibold " +
                  (d.geo.blocked === false ? "text-emerald-300" : "text-amber-300")
                }
              >
                {d.geo.country ?? "—"} ·{" "}
                {d.geo.blocked === false
                  ? "liberado"
                  : d.geo.blocked
                    ? "bloqueado para novas ordens"
                    : "não confirmado"}
              </p>
            </div>
            <div className="rounded-xl border border-border/60 p-3">
              <p className="text-xs text-muted-foreground">Saldo</p>
              <p className="font-semibold">
                {d.account?.balanceUsd != null ? usd(d.account.balanceUsd) : "—"}
              </p>
              <p className="text-xs text-muted-foreground">
                Usado hoje: {usd(d.spentTodayCents / 100)} de {usd(d.settings.maxDayCents / 100)}
              </p>
            </div>
          </div>

          {d.executor === "vps" && !d.secretsOk && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
              <p className="flex items-center gap-1.5 font-semibold">
                <KeyRound className="size-4" aria-hidden="true" /> Para ligar o copytrade no servidor de Estocolmo
              </p>
              <p className="mt-1 text-muted-foreground">
                O bot roda 24 h no seu servidor (pode desligar o PC) e copia as carteiras seguidas no Bitcoin 5 minutos,
                com a chave guardada só lá. Siga o guia <code>docs/operations/copytrade-estocolmo.md</code>: são 4 comandos
                no terminal do servidor. Ele começa em <b>modo teste</b> (só registra o que faria); o modo real é você
                quem liga, no servidor e aqui ("Ordens reais" + "Copytrade real").
              </p>
            </div>
          )}
          {d.executor !== "vps" && !d.secretsOk && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
              <p className="flex items-center gap-1.5 font-semibold">
                <KeyRound className="size-4" aria-hidden="true" /> Para ligar as ordens reais
              </p>
              <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>
                  Na Polymarket: Perfil → Configurações → <b>Exportar chave privada</b>. Copie
                  também o <b>endereço do perfil</b> (onde ficam os fundos).
                </li>
                <li>
                  No Lovable: Cloud → <b>Secrets</b> → adicione <code>POLYMARKET_PRIVATE_KEY</code>{" "}
                  (a chave) e <code>POLYMARKET_FUNDER_ADDRESS</code> (o endereço).
                </li>
                <li>
                  Volte aqui e ligue "Ordens reais". A chave nunca aparece no site, no banco nem nos
                  registros.
                </li>
              </ol>
              <p className="mt-1 text-xs text-muted-foreground">
                Nunca cole a chave em chat, e-mail ou formulário: só no campo de segredos do Lovable
                Cloud.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2">
            {(
              [
                ["real_trading", "Apostas reais (manual)", d.flags.real],
              ] as const
            ).map(([k, label, on]) => (
              <div
                key={k}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-3"
              >
                <span className="text-sm font-semibold">{label}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={label}
                  disabled={flag.isPending}
                  onClick={() => flag.mutate({ key: k, enabled: !on })}
                  className={
                    "min-h-9 rounded-full border px-3 text-sm font-bold " +
                    (on
                      ? "border-emerald-500/60 text-emerald-300"
                      : "border-border text-muted-foreground")
                  }
                >
                  {on ? "Ligado" : "Desligado"}
                </button>
              </div>
            ))}
          </div>
          {flag.isError && (
            <p role="alert" className="text-sm text-red-300">
              {(flag.error as Error).message}
            </p>
          )}


          {approveM.isError && (
            <p role="alert" className="text-sm text-red-300">
              {(approveM.error as Error).message}
            </p>
          )}
          <div>
            <h3 className="mb-2 text-sm font-semibold">Ordens reais (as 30 mais recentes)</h3>
            {d.orders.length ? (
              <ul className="divide-y divide-border/60 rounded-xl border border-border/60 text-sm">
                {d.orders.map(
                  (o: {
                    id: string;
                    created_at: string;
                    source: string;
                    side: string;
                    outcome: string | null;
                    limit_price: number;
                    amount_cents: number;
                    status: string;
                    reason: string | null;
                    clob_order_id: string | null;
                    avg_price: number | null;
                  }) => (
                    <li
                      key={o.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <span>
                        {new Date(o.created_at).toLocaleString("pt-BR")} ·{" "}
                        {o.source === "copytrade" ? "copytrade" : "manual"} ·{" "}
                        {o.side === "BUY" ? "compra" : "venda"} {o.outcome ?? ""} ·{" "}
                        {usd(o.amount_cents / 100)} até {Math.round(Number(o.limit_price) * 100)}¢
                        {o.avg_price ? ` · médio ${(Number(o.avg_price) * 100).toFixed(1)}¢` : ""}
                      </span>
                      <span className={"font-semibold " + (TONE[o.status] ?? "")}>
                        {STATUS[o.status] ?? o.status}
                      </span>
                      {o.reason && (
                        <span className="basis-full text-xs text-muted-foreground" title={friendlyOrderReason(o.reason).tech ?? undefined}>{friendlyOrderReason(o.reason).text}</span>
                      )}
                      {o.status === "detected" && (
                        <button
                          type="button"
                          disabled={approveM.isPending}
                          onClick={() => approveM.mutate(o.id)}
                          className="min-h-8 rounded-lg bg-emerald-600 px-2 text-xs font-bold text-white"
                        >
                          Aprovar e enviar
                        </button>
                      )}
                      {o.status === "submitted" && o.clob_order_id && (
                        <button
                          type="button"
                          onClick={() => cancelM.mutate(o.id)}
                          className="min-h-8 rounded-lg border border-border px-2 text-xs"
                        >
                          Cancelar
                        </button>
                      )}
                    </li>
                  ),
                )}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nenhuma ordem real ainda.</p>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Cada ordem é conferida antes de sair: chaves ligadas, limites, país liberado pela
            Polymarket e preço no livro. Ordens são do tipo "executa o que der até o preço limite";
            o resto é cancelado. O botão de emergência em Ajustes desliga tudo na hora.
          </p>
        </div>
      )}
    </section>
  );
}


/**
 * Copytrade real (owner 2026-11-24: "copytrade é na outra aba"): its switch and its limits live in the Copytrade tab.
 * The limits bind the automatic copies only (R58): the per-order value is the size of each copy.
 */
export function CopytradeRealSettings() {
  const q = useTradingStatus();
  const client = useQueryClient();
  const refresh = () => void client.invalidateQueries({ queryKey: ["trading-status"] });
  const setFlag = useServerFn(setOpsFlag);
  const flag = useMutation({
    mutationFn: (v: { key: string; enabled: boolean }) => setFlag({ data: v }),
    onMutate: (v) => client.setQueryData(["trading-status"], (old: any) => old ? { ...old, flags: { ...old.flags, copy: v.enabled } } : old),
    onSettled: refresh,
  });
  const save = useServerFn(saveLimits);
  const limits = useMutation({ mutationFn: (v: Parameters<typeof save>[0]["data"]) => save({ data: v }), onSuccess: refresh });
  const d = q.data;
  const [form, setForm] = useState<Record<string, number> | null>(null);
  const f = form ?? (d ? {
    maxOrderUsd: d.settings.maxOrderCents / 100, maxDayUsd: d.settings.maxDayCents / 100,
    maxPriceCents: Math.round(d.settings.maxPrice * 100), maxSignalAgeS: d.settings.maxSignalAgeS,
    copyMinSourceUsd: d.settings.copyMinSourceUsd, maxDriftCents: Math.round(d.settings.maxPriceDrift * 100),
  } : null);
  if (!d || !f) return null;
  const on = !!d.flags.copy;
  return (
    <section className="space-y-3 rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.04] p-4" aria-label="Copytrade real">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Copytrade real (automático)</h2>
        <button type="button" role="switch" aria-checked={on} aria-label="Copytrade real automático" disabled={flag.isPending}
          onClick={() => flag.mutate({ key: "copytrade_real", enabled: !on })}
          className={"min-h-9 rounded-full border px-3 text-sm font-bold " + (on ? "border-emerald-500/60 text-emerald-300" : "border-border text-muted-foreground")}>
          {on ? "Ligado" : "Desligado"}
        </button>
      </div>
      {flag.isError && <p role="alert" className="text-sm text-red-300">{(flag.error as Error).message}</p>}
      <p className="text-xs text-muted-foreground">Copia sozinho as compras das carteiras seguidas, pelo servidor de Estocolmo. Os limites abaixo valem só para as cópias; suas apostas manuais não têm limite.</p>
          <form
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              limits.mutate(f as never);
              setForm(null);
            }}
          >
            {(
              [
                ["maxOrderUsd", "Valor de cada cópia (US$)"],
                ["maxDayUsd", "Máximo por dia nas cópias (US$)"],
                ["maxPriceCents", "Preço máximo da cópia (¢)"],
                ["maxDriftCents", "Preço pode andar até (¢)"],
                ["copyMinSourceUsd", "Copiar só compras a partir de (US$)"],
                ["maxSignalAgeS", "Idade máxima do sinal (s)"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="text-xs font-semibold">
                {label}
                <input
                  type="number"
                  value={f[k]}
                  onChange={(e) => setForm({ ...f, [k]: Number(e.target.value) })}
                  className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
                />
              </label>
            ))}
            <button
              type="submit"
              disabled={limits.isPending}
              className="col-span-2 min-h-10 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground sm:col-span-3"
            >
              <ShieldCheck className="mr-1 inline size-4" aria-hidden="true" />
              Salvar limites das cópias
            </button>
            {limits.isError && (
              <p role="alert" className="col-span-2 text-sm text-red-300">
                {(limits.error as Error).message}
              </p>
            )}
          </form>
    </section>
  );
}
