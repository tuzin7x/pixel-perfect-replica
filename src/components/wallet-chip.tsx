import { lazy, Suspense } from "react";
import { ExternalLink, MoreHorizontal } from "lucide-react";
import { polymarketProfileUrl } from "@/lib/polymarket-links";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useEliteSet } from "@/lib/use-elite-wallets";

const WalletActionsMenu = lazy(() => import("./wallet-actions-menu").then((m) => ({ default: m.WalletActionsMenu })));
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * Every wallet on screen is clickable (owner 2026-11-23): the name opens the wallet's public Polymarket profile,
 * where its bets are. The small "⋯" (2026-11-24) opens the actions from anywhere: follow, mark as suspicious,
 * 7x analysis, Polymarket profile, so tracking a wallet never needs a specific path. `internal={false}` hides it.
 */
export function WalletChip({ address, label, className, internal = true }: { address: string; label?: string | null; className?: string; internal?: boolean }) {
  const url = polymarketProfileUrl(address);
  const name = label?.trim() || short(address);
  // Owner 2026-11-25: a crown wherever a wallet she marked as elite appears.
  const elite = useEliteSet().has(address.toLowerCase());
  const crown = elite ? <span role="img" aria-label="Carteira elite" title="Carteira elite (escolhida pela dona)" className="shrink-0">👑</span> : null;
  if (!url) return <span className={cn("font-mono", className)}>{crown}{name}</span>;
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 align-middle", className)}>
      {crown}
      <a href={url} target="_blank" rel="noopener noreferrer" title="Abrir o perfil desta carteira na Polymarket (apostas e posições)"
        className="inline-flex min-w-0 items-center gap-1 truncate font-mono font-semibold text-sky-300 underline-offset-2 hover:underline">
        <span className="truncate">{name}</span><ExternalLink className="size-3 shrink-0" aria-hidden="true" />
      </a>
      {internal && (
        <Popover>
          <PopoverTrigger title="Seguir, marcar ou analisar esta carteira"
            className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground">
            <MoreHorizontal className="size-4" aria-hidden="true" /><span className="sr-only">Ações da carteira</span>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Suspense fallback={<p className="p-3 text-xs text-muted-foreground">Carregando…</p>}>
              <WalletActionsMenu address={address} />
            </Suspense>
          </PopoverContent>
        </Popover>
      )}
    </span>
  );
}
