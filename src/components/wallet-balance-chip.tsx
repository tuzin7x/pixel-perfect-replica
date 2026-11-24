import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock, Wallet } from "lucide-react";
import { getMyWallet } from "@/lib/my-wallet.functions";
import { getBetRoute } from "@/lib/trading.functions";

const SESSION_EVENT = "7x-wallet-session";
const fmt = (x: number) => "US$ " + x.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Balance of the signed-in user's OWN Polymarket wallet in the header (owner 2026-11-24: "o saldo lá em cima, cada
 * usuário com a sua carteira"). Read from the user's unlocked browser vault (R58); locked = a lock chip that opens
 * Minha carteira. Nothing about one user's wallet is ever shown to another.
 */
export function WalletBalanceChip() {
  const read = useServerFn(getMyWallet);
  const w = useQuery({ queryKey: ["my-wallet"], queryFn: () => read(), staleTime: 60_000, meta: { persist: false } });
  const readRoute = useServerFn(getBetRoute);
  const route = useQuery({ queryKey: ["bet-route"], queryFn: () => readRoute(), staleTime: 15_000, refetchInterval: 30_000, refetchIntervalInBackground: false, meta: { persist: false } });
  const [unlocked, setUnlocked] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const bt = await import("@/lib/browser-trading");
      const on = !!bt.currentSession();
      if (!alive) return;
      setUnlocked(on);
      if (on) { const b = await bt.myBalanceUsd(); if (alive) setBalance(b); } else setBalance(null);
    };
    void refresh();
    const onEvt = () => void refresh();
    window.addEventListener(SESSION_EVENT, onEvt);
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 20_000);
    return () => { alive = false; window.removeEventListener(SESSION_EVENT, onEvt); window.clearInterval(t); };
  }, []);
  const base0 = "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold";
  // The real-account holder: balance of the account the Stockholm server trades with.
  if (route.data?.holder && route.data.executor === "vps") {
    const r = route.data;
    return (
      <Link to="/operacoes" className={base0 + (r.alive ? " border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/10" : " border-amber-500/40 text-amber-200")}
        title={r.alive ? `Saldo da conta real (servidor de Estocolmo, ${r.mode === "real" ? "modo real" : "modo teste"})` : "Servidor de Estocolmo desligado"}>
        <Wallet className="size-3.5" aria-hidden="true" />
        <span className="font-mono tabular-nums">{r.alive && r.balanceUsd != null ? fmt(r.balanceUsd) : r.alive ? "…" : "servidor off"}</span>
      </Link>
    );
  }
  if (!w.data) return null;
  const base = "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold";
  if (!w.data.vault) return (
    <Link to="/carteira" className={base + " border-border/70 text-muted-foreground hover:text-foreground"} title="Guardar a sua chave da Polymarket para apostar pelo site">
      <Wallet className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">Conectar carteira</span>
    </Link>
  );
  if (!unlocked) return (
    <Link to="/carteira" className={base + " border-amber-500/40 text-amber-200 hover:bg-amber-500/10"} title="Carteira bloqueada: digite a senha do cofre para ver o saldo e apostar">
      <Lock className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">Desbloquear</span>
    </Link>
  );
  return (
    <Link to="/carteira" className={base + " border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/10"} title="Saldo disponível na sua carteira da Polymarket">
      <Wallet className="size-3.5" aria-hidden="true" /><span className="font-mono tabular-nums">{balance === null ? "…" : fmt(balance)}</span>
    </Link>
  );
}
