import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { currentUserQuery } from "@/lib/queries";
import { markEliteWallet } from "@/lib/elite-wallets.functions";
import { ELITE_KEY, useEliteSet } from "@/lib/use-elite-wallets";
import { useServerFn } from "@tanstack/react-start";
import { Eye, ExternalLink, ScanSearch, ShieldAlert } from "lucide-react";
import { markSuspiciousWallet } from "@/lib/integrity-monitor.functions";
import { addWatchedTerminalWallet } from "@/lib/pro-terminal.functions";
import { polymarketProfileUrl } from "@/lib/polymarket-links";

/**
 * Wallet actions from ANY wallet on screen (2026-11-24, "o de trackear só aparece numa área, tem que seguir um caminho
 * específico"): follow it, mark it as suspicious, open its 7x analysis or its Polymarket profile. Staff only (the
 * server functions check the role); following only observes and simulates, never an order.
 */
export function WalletActionsMenu({ address }: { address: string }) {
  const a = address.toLowerCase();
  const client = useQueryClient();
  const follow = useServerFn(addWatchedTerminalWallet);
  const mark = useServerFn(markSuspiciousWallet);
  const [done, setDone] = useState<{ follow?: "ok" | "err"; mark?: "ok" | "err"; elite?: "ok" | "err" }>({});
  const [busy, setBusy] = useState<"follow" | "mark" | "elite" | null>(null);
  // Elite is the owner's hand-picked list (2026-11-25): only she sees this item.
  const { data: me } = useQuery(currentUserQuery);
  const isElite = useEliteSet().has(a);
  const setElite = useServerFn(markEliteWallet);
  const toggleElite = async () => {
    setBusy("elite");
    try { await setElite({ data: { address: a, on: !isElite } }); setDone((d) => ({ ...d, elite: "ok" })); await client.invalidateQueries({ queryKey: ELITE_KEY }); }
    catch { setDone((d) => ({ ...d, elite: "err" })); } finally { setBusy(null); }
  };
  const run = async (k: "follow" | "mark") => {
    setBusy(k);
    try {
      if (k === "follow") await follow({ data: { address: a } });
      else await mark({ data: { address: a, on: true, note: "marcada pelo menu da carteira" } });
      setDone((d) => ({ ...d, [k]: "ok" }));
      void client.invalidateQueries({ queryKey: ["integrity"] });
      void client.invalidateQueries({ queryKey: ["alerts"] });
    } catch { setDone((d) => ({ ...d, [k]: "err" })); } finally { setBusy(null); }
  };
  const item = "flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-muted disabled:opacity-60";
  const url = polymarketProfileUrl(a);
  return (
    <div className="w-56 p-1" role="menu" aria-label="Ações da carteira">
      <p className="px-2 pb-1 pt-0.5 font-mono text-[11px] text-muted-foreground">{a.slice(0, 6)}…{a.slice(-4)}</p>
      <button type="button" role="menuitem" className={item} disabled={busy !== null || done.follow === "ok"} onClick={() => void run("follow")}>
        <Eye className="size-4 text-primary" aria-hidden="true" />
        {done.follow === "ok" ? "Seguindo" : done.follow === "err" ? "Não deu, tente de novo" : busy === "follow" ? "Salvando…" : "Seguir carteira"}
      </button>
      <button type="button" role="menuitem" className={item} disabled={busy !== null || done.mark === "ok"} onClick={() => void run("mark")}>
        <ShieldAlert className="size-4 text-red-400" aria-hidden="true" />
        {done.mark === "ok" ? "Marcada como suspeita" : done.mark === "err" ? "Não deu, tente de novo" : busy === "mark" ? "Salvando…" : "Marcar como suspeita"}
      </button>
      {(me as { isOwner?: boolean } | null | undefined)?.isOwner && (
        <button type="button" role="menuitem" className={item} disabled={busy !== null} onClick={() => void toggleElite()}>
          <span aria-hidden="true" className="w-4 text-center">👑</span>
          {done.elite === "err" ? "Não deu, tente de novo" : busy === "elite" ? "Salvando…" : isElite ? "Tirar da elite" : "Marcar como elite"}
        </button>
      )}
      <Link to="/pro-terminal/wallets/$address" params={{ address: a }} role="menuitem" className={item}>
        <ScanSearch className="size-4" aria-hidden="true" /> Ver análise no 7x
      </Link>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" role="menuitem" className={item}><ExternalLink className="size-4" aria-hidden="true" /> Abrir na Polymarket</a>}
      <p className="px-2 pt-1 text-[10px] text-muted-foreground">Seguida ou marcada, ela gera aviso quando entrar ou sair de um jogo.</p>
    </div>
  );
}
