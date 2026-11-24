import { lazy, Suspense, useState, type ReactNode } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const QuickBetTicket = lazy(() => import("./quick-bet-ticket").then((m) => ({ default: m.QuickBetTicket })));

export interface BetTarget { tokenId: string; outcome: string; market: string; conditionId?: string | null; price?: number | null }

/**
 * Click any price to bet (owner 2026-11-24: "as odds clicáveis, betar em qualquer mercado do jogo, instantâneo").
 * The order leaves the viewer's OWN browser with the key of their own vault (Operações › Minha carteira, R58): the
 * server never sees the key and re-checks the viewer's limits before the order is sent.
 */
export function QuickBet({ target, children, className, label }: { target: BetTarget; children: ReactNode; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  if (!/^\d{10,90}$/.test(target.tokenId)) return <>{children}</>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={className} aria-label={label ?? `Apostar em ${target.outcome}`} title="Clique para apostar com a sua carteira">
        {children}
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 p-0">
        {open && (
          <Suspense fallback={<p className="p-3 text-xs text-muted-foreground">Abrindo…</p>}>
            <QuickBetTicket target={target} onDone={() => setOpen(false)} />
          </Suspense>
        )}
      </PopoverContent>
    </Popover>
  );
}
