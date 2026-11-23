import { Link } from "@tanstack/react-router";
import { ExternalLink, ScanSearch } from "lucide-react";
import { polymarketProfileUrl } from "@/lib/polymarket-links";
import { cn } from "@/lib/utils";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * Every wallet on screen is clickable (owner 2026-11-23): the name opens the wallet's public Polymarket profile,
 * where its bets are; the small magnifier opens the 7x profile (history, edge, network).
 */
export function WalletChip({ address, label, className, internal = true }: { address: string; label?: string | null; className?: string; internal?: boolean }) {
  const url = polymarketProfileUrl(address);
  const name = label?.trim() || short(address);
  if (!url) return <span className={cn("font-mono", className)}>{name}</span>;
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 align-middle", className)}>
      <a href={url} target="_blank" rel="noopener noreferrer" title="Abrir o perfil desta carteira na Polymarket (apostas e posições)"
        className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-semibold text-sky-300 underline-offset-2 hover:underline">
        <span className="truncate">{name}</span><ExternalLink className="size-3 shrink-0" aria-hidden="true" />
      </a>
      {internal && (
        <Link to="/pro-terminal/wallets/$address" params={{ address: address.toLowerCase() }} title="Ver análise desta carteira no 7x"
          className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground">
          <ScanSearch className="size-3.5" aria-hidden="true" /><span className="sr-only">Análise no 7x</span>
        </Link>
      )}
    </span>
  );
}
