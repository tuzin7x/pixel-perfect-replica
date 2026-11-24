import { useEffect, useMemo, useState } from "react";
import { WalletChip } from "@/components/wallet-chip";
import { CopytradeRealSettings, RealTradingPanel, useTradingStatus } from "./real-trading-panel";
import { unfollowTerminalWallet } from "@/lib/pro-terminal.functions";
import { Link } from "@tanstack/react-router";
import { currentUserQuery } from "@/lib/queries";
import { holdsRealAccount } from "@/lib/real-account";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Ban, CircleCheck, Eye, FlaskConical, Lock, RefreshCw, ShieldAlert, WalletCards } from "lucide-react";
import { getCopytradeSimulation, getMyOperationsSettings, getMyPolymarket, saveMyOperationsSettings } from "@/lib/operations.functions";
import { addWatchedTerminalWallet } from "@/lib/pro-terminal.functions";
import { DEFAULT_COPY_RULES, type CopyDecision, type CopyRules } from "@/lib/engine/copytrade";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { TerminalPageIntro, TerminalEmpty, friendlyCard, friendlySubcard } from "@/features/terminal/components/terminal-friendly";
import { TerminalState, terminalDate } from "@/features/terminal/components/terminal-shared";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const usd = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "indisponível" : "US$ " + x.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: Math.abs(x) < 100 ? 2 : 0 }));
const cents = (p: number | null | undefined) => (p == null ? "—" : Math.round(p * 100) + "¢");
const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
const iso = (ms: number) => new Date(ms).toISOString();


/** Saved per user on the server (migration 0185) only: each account has its own (owner 2026-11-23; the old browser
 * copy was shared by every account signed in on the same browser). */
function useOperationsSettings() {
  const read = useServerFn(getMyOperationsSettings);
  const save = useServerFn(saveMyOperationsSettings);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["operations", "settings"], queryFn: () => read(), staleTime: 5 * 60_000, meta: { persist: false } });
  const m = useMutation({
    mutationFn: (v: { address?: string | null; rules?: Partial<CopyRules> }) => save({ data: v }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["operations", "settings"] }),
  });
  return { settings: q.data, loaded: q.isSuccess || q.isError, save: m.mutate, saving: m.isPending, saveError: m.error as Error | null };
}

function Pill({ tone, children }: { tone: "fact" | "sim" | "blocked" | "ok"; children: React.ReactNode }) {
  const cls = {
    fact: "border-sky-500/40 bg-sky-500/10 text-sky-200",
    sim: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    blocked: "border-red-500/40 bg-red-500/10 text-red-200",
    ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200",
  }[tone];
  return <span className={"inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide " + cls}>{children}</span>;
}

export function MyPolymarketView() {
  const holder = holdsRealAccount(useQuery(currentUserQuery).data?.id);
  const { timezone } = useTerminalPreferences();
  const [address, setAddress] = useState("");
  const [draft, setDraft] = useState("");
  const ops = useOperationsSettings();
  useEffect(() => {
    if (!ops.loaded) return;
    const a = ops.settings?.address ?? "";
    setAddress(a); setDraft(a);
  }, [ops.loaded, ops.settings?.address]);
  const read = useServerFn(getMyPolymarket);
  const q = useQuery({
    queryKey: ["operations", "account", address],
    queryFn: () => read({ data: { address } }),
    enabled: ADDRESS_RE.test(address),
    staleTime: 30_000,
    refetchInterval: 60_000,
    meta: { persist: false },
  });
  const d = q.data;
  const valid = ADDRESS_RE.test(draft.trim());
  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Operações" title="Minha Polymarket" icon={WalletCards}
        description="Saldo em posições, posições abertas e encerradas e as últimas operações da sua conta, lidos da API pública da Polymarket.">
        <p className="text-xs text-muted-foreground">Leitura pelo endereço público. As ordens reais usam a carteira configurada no servidor (painel "Conta real" abaixo), dentro dos seus limites.</p>
      </TerminalPageIntro>
      <form className={friendlyCard + " flex flex-wrap items-end gap-3"} onSubmit={(e) => { e.preventDefault(); if (!valid) return; const a = draft.trim().toLowerCase(); setAddress(a); ops.save({ address: a }); }}>
        <label className="min-w-[16rem] flex-1 text-sm font-semibold">
          Endereço público da sua conta (0x…)
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="0x…" spellCheck={false} autoComplete="off"
            className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm" aria-invalid={!!draft && !valid} />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">Na Polymarket: Perfil → copiar endereço. Fica salvo na sua conta do 7x (só o endereço público).</span>
        </label>
        <button type="submit" disabled={!valid} className="min-h-10 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50">Conectar (leitura)</button>
        {address && <button type="button" onClick={() => { setAddress(""); setDraft(""); ops.save({ address: null }); }} className="min-h-10 rounded-lg border border-border px-3 text-sm">Desconectar</button>}
      </form>
      {holder ? <RealTradingPanel /> : <OwnWalletCard />}
      {!address && <TerminalEmpty title="Nenhuma conta conectada">Informe o endereço público para ver posições e operações.</TerminalEmpty>}
      {address && <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="a sua conta" />}
      {d && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Valor atual das posições</p><p className="text-2xl font-black">{usd(d.valueUsd)}</p><Pill tone="fact">fonte: Polymarket</Pill></div>
            <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Posições abertas</p><p className="text-2xl font-black">{d.open?.length ?? "—"}</p></div>
            <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Conta</p><p className="font-mono text-sm">{short(d.address)}</p><p className="text-xs text-muted-foreground">lido em {terminalDate(iso(d.readAt), timezone)}</p></div>
          </div>
          {d.errors.length > 0 && <p role="alert" className="text-sm text-amber-300">Parte da leitura falhou: {d.errors.join("; ")}. Os números ausentes aparecem como indisponíveis.</p>}
          <section className={friendlyCard} aria-label="Posições abertas">
            <h2 className="font-bold">Posições abertas</h2>
            {!d.open?.length ? <p className="mt-1 text-sm text-muted-foreground">Nenhuma posição aberta.</p> : (
              <ul className="mt-2 divide-y divide-border/60">
                {d.open.map((p) => (
                  <li key={p.conditionId + p.outcome} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0"><p className="font-semibold">{p.title}</p><p className="text-muted-foreground">{p.outcome} · {p.size.toFixed(2)} cotas a {cents(p.avgPrice)} · agora {cents(p.currentPrice)}{p.redeemable ? " · pronto para resgatar" : ""}</p></div>
                    <div className="text-right"><p className="font-bold">{usd(p.valueUsd)}</p><p className={p.pnlUsd >= 0 ? "text-emerald-300" : "text-red-300"}>{p.pnlUsd >= 0 ? "+" : ""}{usd(p.pnlUsd)}</p></div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={friendlyCard} aria-label="Últimas operações">
            <h2 className="font-bold">Últimas operações</h2>
            {!d.activity?.length ? <p className="mt-1 text-sm text-muted-foreground">Sem operações registradas.</p> : (
              <ul className="mt-2 space-y-1.5 text-sm">
                {d.activity.slice(0, 30).map((a, i) => (
                  <li key={(a.tx ?? "") + i}>
                    {terminalDate(iso(a.at), timezone)} · <strong>{a.type === "TRADE" ? (a.side === "BUY" ? "Compra" : "Venda") : a.type === "REDEEM" ? "Resgate" : a.type}</strong> · {a.title}{a.outcome ? " · " + a.outcome : ""} · {usd(a.usd)}{a.price != null ? " a " + cents(a.price) : ""}
                    {a.tx && <> · <a className="text-primary hover:underline" href={`https://polygonscan.com/tx/${a.tx}`} target="_blank" rel="noreferrer">transação</a></>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

const STATE_UI: Record<CopyDecision["state"], { label: string; tone: "sim" | "blocked" | "ok" }> = {
  simulado: { label: "cópia simulada", tone: "sim" },
  saida_simulada: { label: "saída simulada", tone: "sim" },
  descartado: { label: "não copiada", tone: "blocked" },
};

function RulesForm({ rules, onChange }: { rules: CopyRules; onChange: (r: CopyRules) => void }) {
  const field = (k: keyof CopyRules, label: string, help: string, scale = 1, step = 1) => (
    <label className="text-sm font-semibold">
      {label}
      <input type="number" step={step} value={Number(rules[k]) * scale} onChange={(e) => onChange({ ...rules, [k]: Number(e.target.value) / scale })}
        className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
      <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{help}</span>
    </label>
  );
  return (
    <details id="regras" className={friendlyCard}>
      <summary className="cursor-pointer font-bold">Minhas regras de cópia</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {field("minSourceUsd", "Compra original mínima (US$)", "Só operações da carteira a partir deste valor.")}
        {field("stakeUsd", "Meu valor por cópia (US$)", "Nunca o tamanho da carteira original.")}
        {field("maxPrice", "Preço máximo (¢)", "Não compra acima disso.", 100)}
        {field("minPrice", "Preço mínimo (¢)", "Evita mercados quase decididos.", 100)}
        {field("maxPriceDiff", "Diferença máxima do preço original (¢)", "Bloqueia quando o preço já andou.", 100)}
        {field("maxSignalAgeSec", "Idade máxima do sinal (s)", "Depois disso, a oportunidade é dada como perdida.")}
        {field("maxPerMatchUsd", "Limite por partida (US$)", "Soma das cópias numa mesma partida.")}
        {field("maxPerDayUsd", "Limite por dia (US$)", "Soma das cópias no dia.")}
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={rules.copySells} onChange={(e) => onChange({ ...rules, copySells: e.target.checked })} /> Acompanhar vendas como saída
        </label>
      </div>
      <button type="button" className="mt-3 text-sm text-primary hover:underline" onClick={() => onChange(DEFAULT_COPY_RULES)}>Voltar ao padrão</button>
    </details>
  );
}

export function CopytradeView() {
  const holder = holdsRealAccount(useQuery(currentUserQuery).data?.id);
  const { timezone } = useTerminalPreferences();
  const client = useQueryClient();
  const [rules, setRules] = useState<CopyRules>(DEFAULT_COPY_RULES);
  const [days, setDays] = useState(7);
  const [mode, setMode] = useState<"observar" | "simular">("simular");
  const ops = useOperationsSettings();
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!ops.loaded) return;
    const saved = ops.settings?.rules && Object.keys(ops.settings.rules).length ? ops.settings.rules : {};
    setRules({ ...DEFAULT_COPY_RULES, ...saved });
  }, [ops.loaded, ops.settings?.rules]);
  const update = (r: CopyRules) => { setRules(r); setDirty(true); };
  const sim = useServerFn(getCopytradeSimulation);
  const key = useMemo(() => JSON.stringify({ rules, days }), [rules, days]);
  const q = useQuery({ queryKey: ["operations", "copytrade", key], queryFn: () => sim({ data: { rules, days } }), staleTime: 60_000, meta: { persist: false } });
  const follow = useServerFn(addWatchedTerminalWallet);
  const [addr, setAddr] = useState("");
  const add = useMutation({
    mutationFn: () => follow({ data: { address: addr.trim().toLowerCase() } }),
    onSuccess: () => { setAddr(""); void client.invalidateQueries({ queryKey: ["operations", "copytrade"] }); },
  });
  const d = q.data;
  const list = (d?.decisions ?? []).filter((x) => mode === "simular" || x.source.side === "BUY" || x.source.side === "SELL");
  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Operações" title="Copytrade" icon={Eye}
        description="Siga carteiras e veja o que teria acontecido se você copiasse as operações delas, com o seu valor, o preço disponível depois do atraso real, a taxa e os seus limites.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Modo">
          {([["observar", "Observar", Eye], ["simular", "Simular", FlaskConical]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}
              className={"inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold " + (mode === k ? "border-primary/60 bg-primary/15" : "border-border")}>
              <Icon className="size-4" aria-hidden="true" /> {label}
            </button>
          ))}
          {holder && <RealCopyPill />}
        </div>
      </TerminalPageIntro>
      {holder && <CopytradeRealSettings />}
      <form className={friendlyCard + " flex flex-wrap items-end gap-3"} onSubmit={(e) => { e.preventDefault(); if (ADDRESS_RE.test(addr.trim())) add.mutate(); }}>
        <label className="min-w-[16rem] flex-1 text-sm font-semibold">
          Seguir uma carteira
          <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x… (endereço público)" spellCheck={false}
            className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm" />
          <span className="mt-1 block text-xs font-normal text-muted-foreground">Ou abra uma carteira em <Link to="/pro-terminal/wallets" className="text-primary hover:underline">Fixers › Carteiras</Link> e use “Acompanhar”.</span>
        </label>
        <button type="submit" disabled={!ADDRESS_RE.test(addr.trim()) || add.isPending} className="min-h-10 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-50">Seguir</button>
        {add.isError && <p role="alert" className="w-full text-sm text-red-300">{String((add.error as Error).message)}</p>}
      </form>
      {mode === "simular" && <RulesForm rules={rules} onChange={update} />}
      {mode === "simular" && dirty && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button type="button" disabled={ops.saving} onClick={() => ops.save({ rules }, { onSuccess: () => setDirty(false) })} className="min-h-10 rounded-lg bg-primary px-4 font-bold text-primary-foreground disabled:opacity-50">Salvar regras na minha conta</button>
          {ops.saveError && <span role="alert" className="text-red-300">{ops.saveError.message}</span>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        Período:
        {[1, 7, 30].map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)} className={"min-h-9 rounded-lg border px-3 " + (days === n ? "border-primary/60 bg-primary/15" : "border-border")}>{n === 1 ? "24 h" : n + " dias"}</button>)}
        <button type="button" onClick={() => void q.refetch()} className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-3"><RefreshCw className="size-4" aria-hidden="true" /> Atualizar</button>
      </div>
      <TerminalState loading={q.isLoading} error={q.isError} empty={false} noun="o copytrade" />
      {d && (
        <>
          <nav className="flex flex-wrap gap-2 text-sm" aria-label="Seções do copytrade">
            {[["#seguidas", "Carteiras seguidas"], ["#operacoes", "Novas operações"], ["#regras", "Minhas regras"], ["#simulacao", "Simulações"], ["#reais", "Ordens reais"]].map(([h, l]) => (
              <a key={h} href={h} className="min-h-9 rounded-full border border-border px-3 py-1.5 hover:border-primary/50">{l}</a>
            ))}
          </nav>
          <section id="seguidas" className={friendlyCard} aria-label="Carteiras seguidas">
            <h2 className="font-bold">Carteiras seguidas ({d.followed.length})</h2>
            {d.gaps.map((g) => <p key={g} className="mt-1 text-sm text-muted-foreground">{g}</p>)}
            <ul className="mt-2 flex flex-wrap gap-2">
              {d.followed.map((w) => (
                <li key={w.address} className="inline-flex items-center gap-1 rounded-full border border-border pl-3 pr-1 text-sm">
                  <WalletChip address={w.address} label={w.alias} className="min-h-9" />
                  <PauseWalletButton address={w.address} />
                </li>
              ))}
            </ul>
          </section>
          {mode === "simular" && (
            <section id="simulacao" className="grid gap-3 sm:grid-cols-4" aria-label="Resultado da simulação">
              <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Cópias simuladas</p><p className="text-2xl font-black">{d.summary.copies}</p></div>
              <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Não copiadas</p><p className="text-2xl font-black">{d.summary.skipped}</p><p className="text-xs text-muted-foreground">{d.summary.missed} sem preço a tempo</p></div>
              <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Resultado (liquidadas: {d.summary.settled})</p><p className={"text-2xl font-black " + (d.summary.settled === 0 || d.summary.profitUsd === 0 ? "" : d.summary.profitUsd > 0 ? "text-emerald-300" : "text-red-300")}>{usd(d.summary.profitUsd)}</p><p className="text-xs text-muted-foreground">{d.summary.roi == null ? "sem liquidação" : `ROI ${(d.summary.roi * 100).toFixed(1)}%`}</p></div>
              <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Atraso médio até o preço</p><p className="text-2xl font-black">{d.summary.meanDelaySec == null ? "—" : Math.round(d.summary.meanDelaySec) + " s"}</p></div>
            </section>
          )}
          <section id="operacoes" className={friendlyCard} aria-label="Operações das carteiras seguidas">
            <h2 className="font-bold">{mode === "simular" ? "Oportunidades e decisões" : "Novas operações das carteiras seguidas"}</h2>
            {!list.length && <p className="mt-1 text-sm text-muted-foreground">Nenhuma operação acima de {usd(rules.minSourceUsd)} no período.</p>}
            <ul className="mt-2 space-y-2">
              {list.map((x) => (
                <li key={x.source.id} className={friendlySubcard}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{x.source.side === "BUY" ? "Comprou" : "Vendeu"} {usd(x.source.size * x.source.price)} em <strong>{x.source.outcome}</strong> a {cents(x.source.price)}</p>
                    {mode === "simular" ? <Pill tone={STATE_UI[x.state].tone}>{STATE_UI[x.state].label}</Pill> : <Pill tone="fact">operação observada</Pill>}
                  </div>
                  <p className="text-xs text-muted-foreground">{x.source.marketLabel} · {terminalDate(iso(x.source.ts), timezone)} · carteira <WalletChip address={x.source.wallet} />{x.source.txHash && <> · <a className="hover:underline" href={`https://polygonscan.com/tx/${x.source.txHash}`} target="_blank" rel="noreferrer">transação</a></>}</p>
                  {mode === "simular" && (
                    <p className="mt-1 text-sm">
                      {x.price != null ? <>Seu preço: {cents(x.price)} ({x.delaySec} s depois; diferença {Math.round((x.price - x.source.price) * 100)}¢) · {usd(x.costUsd)}{x.result && x.result !== "pending" ? ` · ${x.profitUsd != null && x.profitUsd >= 0 ? "ganharia" : "perderia"} ${usd(Math.abs(x.profitUsd ?? 0))}` : x.result === "pending" ? " · aguardando resultado" : ""}</> : null}
                      <span className="block text-muted-foreground">{x.state === "descartado" ? <><Ban className="mr-1 inline size-3.5" aria-hidden="true" />{x.reasons.join("; ")}</> : <><CircleCheck className="mr-1 inline size-3.5" aria-hidden="true" />{x.reasons.join("; ")}</>}</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />Simulação: nenhuma ordem foi enviada. O preço usado é a primeira operação observada no mesmo resultado depois de o 7x receber o sinal, mais 1¢ e a taxa da Polymarket; a coleta de operações é parcial, então oportunidades podem faltar.</p>
        </>
      )}
      {holder && <RealCopyOrders />}
    </div>
  );
}

/** Real copytrade state (automatic, within the limits set in Operações › Conta real). */
function RealCopyPill() {
  const t = useTradingStatus();
  const on = !!t.data?.flags.copy && !!t.data?.flags.real && !!t.data?.secretsOk && t.data?.geo.blocked === false;
  return (
    <Link to="/operacoes" className={"inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold " + (on ? "border-emerald-500/60 text-emerald-300" : "border-border text-muted-foreground")}
      title="Configure em Operações › Conta real">
      <Lock className="size-4" aria-hidden="true" /> Real: {on ? "ligado (automático)" : "desligado"}
    </Link>
  );
}

function PauseWalletButton({ address }: { address: string }) {
  const pause = useServerFn(unfollowTerminalWallet);
  const client = useQueryClient();
  const m = useMutation({ mutationFn: () => pause({ data: { address } }), onSuccess: () => void client.invalidateQueries({ queryKey: ["operations"] }) });
  return (
    <button type="button" disabled={m.isPending} onClick={() => m.mutate()} title="Pausar: deixa de copiar esta carteira (simulado e real)"
      className="min-h-8 rounded-full px-2 text-xs text-muted-foreground hover:bg-red-500/10 hover:text-red-200">{m.isPending ? "…" : "Pausar"}</button>
  );
}

/** Real copytrade orders (automatic, within the limits). Never mixed with the simulation. */
function RealCopyOrders() {
  const t = useTradingStatus();
  const rows = (t.data?.orders ?? []).filter((o: { source: string }) => o.source === "copytrade");
  return (
    <section id="reais" className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.04] p-4" aria-label="Ordens reais do copytrade">
      <h2 className="font-bold">Ordens reais do copytrade</h2>
      <p className="text-sm text-muted-foreground">Enviadas pela sua conta, com dinheiro real, dentro dos limites de Operações › Conta real. Descartadas mostram o motivo.</p>
      {rows.length ? (
        <ul className="mt-2 divide-y divide-border/60 text-sm">
          {rows.map((o: { id: string; created_at: string; outcome: string | null; amount_cents: number; limit_price: number; status: string; reason: string | null }) => (
            <li key={o.id} className="py-1.5">{new Date(o.created_at).toLocaleString("pt-BR")} · {o.outcome ?? "—"} · US$ {(o.amount_cents / 100).toFixed(2)} até {Math.round(Number(o.limit_price) * 100)}¢ · <b>{o.status}</b>{o.reason ? <span className="block text-xs text-muted-foreground">{o.reason}</span> : null}</li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-muted-foreground">Nenhuma ordem real de copytrade ainda.</p>}
    </section>
  );
}

/** Accounts other than the owner use their own wallet, kept only in their own browser (R58 opção B). */
function OwnWalletCard() {
  return (
    <section className={friendlyCard} aria-label="Sua carteira">
      <h2 className="flex items-center gap-2 font-bold"><WalletCards className="size-5" aria-hidden="true" /> Sua carteira para operar</h2>
      <p className="mt-1 text-sm text-muted-foreground">Cada conta tem a sua: a chave fica cifrada só no seu navegador, com a sua senha, e as ordens saem dele. Ninguém do 7x vê ou usa a sua carteira.</p>
      <Link to="/carteira" className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground">Abrir minha carteira</Link>
    </section>
  );
}
