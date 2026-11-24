import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getBetRoute, getRealOrder, placeOrder } from "@/lib/trading.functions";
import { finishMyRealOrder, getMyWallet, reserveMyRealOrder } from "@/lib/my-wallet.functions";
import { statusFromResponse } from "@/lib/engine/trading-guards";

const STATUS: Record<string, string> = {
  filled: "Executada", partially_filled: "Executada em parte", submitted: "Enviada", rejected: "Recusada",
  cancelled: "Nada executado (sem oferta no preço)", failed: "Falhou", discarded: "Não enviada",
};
const SLACK = 0.02;
export interface OneClickTarget { tokenId: string; outcome: string; conditionId?: string | null }
export interface OneClickResult { ok: boolean; text: string; needUnlock?: boolean }

/**
 * One click = one real bet (owner 2026-11-24: "aparece a carteira suspeita, botão bet e a odd, seleciono o valor e já
 * manda"). Same routes and checks as the ticket: the real-account holder through the Stockholm server, everyone
 * else from their own unlocked browser vault; the price is the best offer now + 2¢, never above the user's maximum.
 */
export function useOneClickBet() {
  const readRoute = useServerFn(getBetRoute);
  const readWallet = useServerFn(getMyWallet);
  const route = useQuery({ queryKey: ["bet-route"], queryFn: () => readRoute(), staleTime: 15_000, meta: { persist: false } });
  const wallet = useQuery({ queryKey: ["my-wallet"], queryFn: () => readWallet(), staleTime: 60_000, meta: { persist: false } });
  const place = useServerFn(placeOrder);
  const readOrder = useServerFn(getRealOrder);
  const reserve = useServerFn(reserveMyRealOrder);
  const finish = useServerFn(finishMyRealOrder);
  const client = useQueryClient();
  const server = !!(route.data?.holder && route.data.executor === "vps");
  const maxOrderUsd = server ? Math.floor(Number((route.data as any).maxOrderCents) / 100) : Math.floor(Number(wallet.data?.copy?.max_order_cents ?? 0) / 100);
  const maxPrice = server ? Number((route.data as any).maxPrice) : Number(wallet.data?.copy?.max_price ?? 0.9);
  const hasVault = !!wallet.data?.vault;

  const bet = useCallback(async (t: OneClickTarget, amountUsd: number): Promise<OneClickResult> => {
    const bt = await import("@/lib/browser-trading");
    const ask = await bt.bestAsk(t.tokenId);
    if (ask === null) return { ok: false, text: "Sem oferta neste lado agora." };
    const limit = Math.min(maxPrice, Math.round((ask + SLACK) * 100) / 100);
    if (ask > maxPrice) return { ok: false, text: `Preço ${Math.round(ask * 100)}¢ acima do seu máximo.` };
    if (server) {
      const r: any = await place({ data: { tokenId: t.tokenId, conditionId: t.conditionId ?? null, outcome: t.outcome, side: "BUY", amountUsd, limitPrice: limit, idempotencyKey: `1c:${t.tokenId.slice(-12)}:${Date.now()}` } });
      const o = r?.order;
      if (!o || o.status === "discarded") return { ok: false, text: o?.reason ?? "Não enviada." };
      const t0 = Date.now();
      for (;;) {
        await new Promise((res) => setTimeout(res, 600));
        const cur: any = await readOrder({ data: { id: o.id } });
        if (cur && !["eligible", "submitted"].includes(cur.status)) {
          void client.invalidateQueries({ queryKey: ["bet-route"] });
          return { ok: cur.status === "filled" || cur.status === "partially_filled", text: `${STATUS[cur.status] ?? cur.status}${cur.avg_price ? ` a ${Math.round(Number(cur.avg_price) * 100)}¢` : ""}${cur.reason ? ": " + String(cur.reason).slice(0, 100) : ""}` };
        }
        if (Date.now() - t0 > 20_000) return { ok: false, text: "O servidor ainda não respondeu." };
      }
    }
    if (!hasVault) return { ok: false, text: "Guarde sua chave em Operações › Minha carteira.", needUnlock: true };
    if (!bt.currentSession()) return { ok: false, text: "Carteira bloqueada.", needUnlock: true };
    const geo = await bt.myGeoblock();
    const r = await reserve({ data: { idempotencyKey: `1c:${t.tokenId}:${Date.now()}`, source: "manual", sourceRef: null, tokenId: t.tokenId, conditionId: t.conditionId ?? null, outcome: t.outcome, side: "BUY", limitPrice: limit, amountCents: Math.round(amountUsd * 100), geoblock: geo } as never });
    if (!r.ok) return { ok: false, text: r.reason ?? "Não reservada." };
    if (geo.blocked !== false) {
      const why = geo.blocked ? `A Polymarket bloqueia ordens de onde você está (${geo.country ?? "?"}).` : "País não confirmado pela Polymarket.";
      await finish({ data: { id: r.id, status: "discarded", reason: why } });
      return { ok: false, text: why };
    }
    let res: any;
    try { res = await bt.buyFak(t.tokenId, amountUsd, limit); } catch (e) { res = { error: e instanceof Error ? e.message : String(e) }; }
    const status = statusFromResponse(res);
    await finish({ data: { id: r.id, status, reason: res?.errorMsg || res?.error || null, clobOrderId: res?.orderID ?? null, response: res ? { status: res.status ?? null, orderID: res.orderID ?? null, makingAmount: res.makingAmount ?? null, takingAmount: res.takingAmount ?? null } : null } });
    bt.notifySession();
    return { ok: status === "filled" || status === "partially_filled", text: `${STATUS[status] ?? status}${res?.errorMsg || res?.error ? ": " + String(res.errorMsg || res.error).slice(0, 100) : ""}` };
  }, [server, maxPrice, hasVault, place, readOrder, reserve, finish, client]);

  return { bet, ready: route.isSuccess && wallet.isSuccess, server, maxOrderUsd, hasVault };
}
