import { useEffect, useState } from "react";
import { friendlyOrderReason } from "@/lib/engine/order-reason";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock, Zap } from "lucide-react";
import { finishMyRealOrder, getMyWallet, reserveMyRealOrder } from "@/lib/my-wallet.functions";
import { getBetRoute, getRealOrder, placeOrder } from "@/lib/trading.functions";
import { openKey } from "@/lib/vault-crypto";
import { statusFromResponse } from "@/lib/engine/trading-guards";
import type { BetTarget } from "./quick-bet";

const STATUS: Record<string, string> = {
  filled: "Executada", partially_filled: "Executada em parte", submitted: "Enviada", rejected: "Recusada pela Polymarket",
  cancelled: "Nada executado (sem oferta no seu preço)", failed: "Falhou", discarded: "Não enviada",
};
const cents = (p: number | null) => (p === null ? "—" : (p * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "¢");
const odd = (p: number | null) => (p && p > 0 && p < 1 ? (1 / p).toFixed(2).replace(".", ",") : "—");
/** Price slack over the best offer, so a fast market still fills; never above the viewer's maximum price. */
const SLACK = 0.02;

/** Route: the real-account holder bets through the Stockholm server; everyone else from their own vault. */
export function QuickBetTicket({ target, onDone }: { target: BetTarget; onDone: () => void }) {
  const readRoute = useServerFn(getBetRoute);
  const route = useQuery({ queryKey: ["bet-route"], queryFn: () => readRoute(), staleTime: 10_000, meta: { persist: false } });
  if (route.isLoading) return <p className="p-3 text-sm text-muted-foreground">Abrindo…</p>;
  if (route.data?.holder && route.data.executor === "vps") return <ServerTicket target={target} route={route.data} />;
  return <VaultTicket target={target} onDone={onDone} />;
}

function useLiveAsk(tokenId: string, initial: number | null | undefined) {
  const [ask, setAsk] = useState<number | null>(initial ?? null);
  useEffect(() => {
    let alive = true;
    const tick = async () => { const bt = await import("@/lib/browser-trading"); const a = await bt.bestAsk(tokenId); if (alive && a !== null) setAsk(a); };
    void tick();
    const t = window.setInterval(() => void tick(), 2500);
    return () => { alive = false; window.clearInterval(t); };
  }, [tokenId]);
  return ask;
}

/** Any amount: quick chips plus a free field (owner 2026-11-24: "betar quanto eu quiser"). */
function Stake({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {[5, 10, 25, 50, 100].map((v) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
          className={"min-h-8 rounded-full border px-2.5 text-xs font-semibold " + (value === v ? "border-primary/60 bg-primary/15" : "border-border text-muted-foreground")}>${v}</button>
      ))}
      <label className="flex h-8 flex-1 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs">
        <span className="text-muted-foreground">US$</span>
        <input type="number" inputMode="decimal" min={1} step={1} value={value || ""} onChange={(e) => onChange(Math.max(0, Number(e.target.value)))}
          aria-label="Valor da aposta em US$" className="w-full min-w-12 bg-transparent font-mono outline-none" />
      </label>
    </div>
  );
}

type Route = Extract<Awaited<ReturnType<typeof getBetRoute>>, { holder: true }>;

/** Owner's real account: the order is queued on the site and the Stockholm server sends it (key only there). */
function ServerTicket({ target, route }: { target: BetTarget; route: Route }) {
  const place = useServerFn(placeOrder);
  const readOrder = useServerFn(getRealOrder);
  const client = useQueryClient();
  const ask = useLiveAsk(target.tokenId, target.price);
  const [stake, setStake] = useState<number>(10);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const limit = ask === null ? null : Math.min(0.99, Math.round((ask + SLACK) * 100) / 100);
  // One short state in the button instead of warnings; the order itself still checks everything on the server.
  const block = !route.alive ? "Servidor desligado" : !route.keyOk ? "Servidor sem chave" : route.mode !== "real" ? "Servidor em modo teste"
    : !route.realTrading ? "Ordens reais desligadas" : route.geo.blocked !== false ? "País bloqueado" : ask === null ? "Sem oferta agora" : null;
  const bet = async () => {
    if (limit === null || !(stake >= 1)) return;
    setBusy(true); setMsg(null);
    try {
      const r: any = await place({ data: { tokenId: target.tokenId, conditionId: target.conditionId ?? null, outcome: target.outcome, side: "BUY", amountUsd: stake, limitPrice: limit, idempotencyKey: `${target.tokenId.slice(-12)}:${Date.now()}` } });
      const o = r?.order;
      if (!o || o.status === "discarded") { setMsg({ ok: false, text: o?.reason ?? "Não enviada." }); return; }
      setMsg({ ok: true, text: "Enviando…" });
      const t0 = Date.now();
      for (;;) {
        await new Promise((res) => setTimeout(res, 200));
        const cur: any = await readOrder({ data: { id: o.id } });
        if (cur && !["eligible", "submitted"].includes(cur.status)) {
          setMsg({ ok: cur.status === "filled" || cur.status === "partially_filled", text: `${STATUS[cur.status] ?? cur.status}${cur.avg_price ? ` a ${cents(Number(cur.avg_price))}` : ""}${cur.reason ? ": " + friendlyOrderReason(String(cur.reason)).text.slice(0, 160) : ""}` });
          break;
        }
        if (Date.now() - t0 > 20_000) { setMsg({ ok: false, text: "Sem resposta do servidor; veja em Operações." }); break; }
      }
      void client.invalidateQueries({ queryKey: ["bet-route"] });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Erro." }); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="border-b border-border/60 px-3 py-2">
        <p className="truncate text-[11px] uppercase tracking-wider text-muted-foreground">{target.market}</p>
        <p className="flex items-baseline justify-between gap-2"><b className="truncate">{target.outcome}</b><span className="font-mono text-lg font-black">{odd(ask)}</span></p>
        <p className="text-[11px] text-muted-foreground">{cents(ask)} por cota{route.balanceUsd != null ? ` · saldo US$ ${route.balanceUsd.toFixed(2).replace(".", ",")}` : ""}</p>
      </div>
      <div className="space-y-2 p-3">
        <Stake value={stake} onChange={setStake} />
        <p className="text-xs text-muted-foreground">Se ganhar recebe ≈ <b className="text-foreground">US$ {limit && stake ? (stake / limit).toFixed(2).replace(".", ",") : "—"}</b></p>
        <button type="button" disabled={busy || !!block || !(stake >= 1)} onClick={() => void bet()}
          className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-md bg-[#ff1f3d] text-sm font-black text-black hover:bg-[#ff4d63] disabled:opacity-50">
          <Zap className="size-4" aria-hidden="true" /> {busy ? "Enviando…" : block ?? `Apostar US$ ${stake || 0} em ${target.outcome}`}
        </button>
        {msg && <p className={"text-xs " + (msg.ok ? "text-emerald-300" : "text-red-300")}>{msg.text}</p>}
      </div>
    </div>
  );
}

function VaultTicket({ target, onDone }: { target: BetTarget; onDone: () => void }) {
  const read = useServerFn(getMyWallet);
  const reserve = useServerFn(reserveMyRealOrder);
  const finish = useServerFn(finishMyRealOrder);
  const client = useQueryClient();
  const w = useQuery({ queryKey: ["my-wallet"], queryFn: () => read(), staleTime: 15_000, meta: { persist: false } });
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [pw, setPw] = useState("");
  const [stake, setStake] = useState<number>(0);
  const [ask, setAsk] = useState<number | null>(target.price ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { void import("@/lib/browser-trading").then((bt) => setUnlocked(!!bt.currentSession())); }, []);
  useEffect(() => { if (!stake) setStake(10); }, [stake]);
  // Live best offer while the ticket is open.
  useEffect(() => {
    let alive = true;
    const tick = async () => { const bt = await import("@/lib/browser-trading"); const a = await bt.bestAsk(target.tokenId); if (alive && a !== null) setAsk(a); };
    void tick();
    const t = window.setInterval(() => void tick(), 2500);
    return () => { alive = false; window.clearInterval(t); };
  }, [target.tokenId]);

  if (w.isLoading) return <p className="p-3 text-sm text-muted-foreground">Carregando sua carteira…</p>;
  const vault = w.data?.vault;
  const head = (
    <div className="border-b border-border/60 px-3 py-2">
      <p className="truncate text-[11px] uppercase tracking-wider text-muted-foreground">{target.market}</p>
      <p className="flex items-baseline justify-between gap-2"><b className="truncate">{target.outcome}</b><span className="font-mono text-lg font-black">{odd(ask)}</span></p>
      <p className="text-[11px] text-muted-foreground">{cents(ask)} por cota</p>
    </div>
  );
  if (!vault) return (
    <div>{head}<div className="space-y-2 p-3 text-sm">
      <p>Para apostar daqui, guarde a sua chave da Polymarket no cofre (fica cifrada no seu navegador; o 7x nunca vê).</p>
      <Link to="/carteira" onClick={onDone} className="inline-flex min-h-9 items-center rounded-md bg-primary px-3 font-semibold text-primary-foreground">Configurar minha carteira</Link>
    </div></div>
  );
  if (!unlocked) return (
    <div>{head}
      <form className="space-y-2 p-3" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setMsg(null);
        try {
          const pk = await openKey(vault as never, pw);
          const bt = await import("@/lib/browser-trading");
          await bt.unlockSession(pk, vault.funder_address, vault.signature_type);
          setPw(""); setUnlocked(true);
        } catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : "Senha incorreta." }); } finally { setBusy(false); }
      }}>
        <p className="flex items-center gap-1.5 text-sm"><Lock className="size-4" aria-hidden="true" /> Carteira bloqueada. Digite a senha do cofre:</p>
        <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm" aria-label="Senha do cofre" />
        <button type="submit" disabled={busy || !pw} className="flex min-h-9 w-full items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? "Abrindo…" : "Desbloquear"}</button>
        <p className="text-[10px] text-muted-foreground">Fica desbloqueada só nesta aba, até você recarregar a página.</p>
        {msg && <p className="text-xs text-red-300">{msg.text}</p>}
      </form>
    </div>
  );
  const limit = ask === null ? null : Math.min(0.99, Math.round((ask + SLACK) * 100) / 100);
  const cents100 = Math.round(stake * 100);
  const bet = async () => {
    if (limit === null) return;
    setBusy(true); setMsg(null);
    try {
      const bt = await import("@/lib/browser-trading");
      const geo = await bt.myGeoblock();
      const r = await reserve({ data: { idempotencyKey: `manual:${target.tokenId}:${Date.now()}`, source: "manual", sourceRef: null, tokenId: target.tokenId, conditionId: target.conditionId ?? null, outcome: target.outcome, side: "BUY", limitPrice: limit, amountCents: cents100, geoblock: geo } as never });
      if (!r.ok) { setMsg({ ok: false, text: r.reason ?? "Não reservada." }); return; }
      // Polymarket's own country rule for this browser (never worked around).
      if (geo.blocked !== false) {
        await finish({ data: { id: r.id, status: "discarded", reason: geo.blocked ? `A Polymarket bloqueia ordens de onde você está (${geo.country ?? "?"}).` : "Não deu para confirmar o país pela Polymarket." } });
        setMsg({ ok: false, text: geo.blocked ? `A Polymarket bloqueia ordens de onde você está (${geo.country ?? "?"}).` : "Não deu para confirmar o país pela Polymarket; ordem não enviada." });
        return;
      }
      let res: any;
      try { res = await bt.buyFak(target.tokenId, stake, limit); } catch (e) { res = { error: e instanceof Error ? e.message : String(e) }; }
      const status = statusFromResponse(res);
      await finish({ data: { id: r.id, status, reason: res?.errorMsg || res?.error || null, clobOrderId: res?.orderID ?? null, response: res ? { status: res.status ?? null, orderID: res.orderID ?? null, makingAmount: res.makingAmount ?? null, takingAmount: res.takingAmount ?? null } : null } });
      setMsg({ ok: status === "filled" || status === "partially_filled", text: `${STATUS[status] ?? status}${res?.errorMsg || res?.error ? ": " + String(res.errorMsg || res.error).slice(0, 120) : ""}` });
      void client.invalidateQueries({ queryKey: ["my-wallet"] });
      bt.notifySession();
    } finally { setBusy(false); }
  };
  return (
    <div>{head}
      <div className="space-y-2 p-3">
        <Stake value={stake} onChange={setStake} />
        <p className="text-xs text-muted-foreground">Se ganhar recebe ≈ <b className="text-foreground">US$ {limit && stake ? (stake / limit).toFixed(2).replace(".", ",") : "—"}</b></p>
        <button type="button" disabled={busy || limit === null || !(stake >= 1)} onClick={() => void bet()}
          className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-md bg-[#ff1f3d] text-sm font-black text-black hover:bg-[#ff4d63] disabled:opacity-50">
          <Zap className="size-4" aria-hidden="true" /> {busy ? "Enviando…" : limit === null ? "Sem oferta agora" : `Apostar US$ ${stake || 0} em ${target.outcome}`}
        </button>
        {msg && <p className={"text-xs " + (msg.ok ? "text-emerald-300" : "text-red-300")}>{msg.text}</p>}
      </div>
    </div>
  );
}
