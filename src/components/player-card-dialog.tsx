import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OwnerRankEmblem, RankEmblem } from "@/components/arena-emblems";
import { StaffBadge } from "@/components/staff-badge";
import { getPlayerHistory } from "@/lib/leaderboard.functions";
import { RANKS } from "@/lib/arena/rules";
import { OWNER_LEVEL_LABEL } from "@/lib/staff";
import { isOnline, lastSeenLabel } from "@/lib/social/presence";
import { DEFAULT_TZ, formatDateTime } from "@/lib/format";
import type { LbEntry } from "@/lib/social/leaderboard";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import { friendlyErrorMessage } from "@/lib/friendly-error";

const pct = (v: number | null) => (v === null ? "—" : (v * 100).toFixed(1).replace(".", ",") + "%");
const OUT: Record<string, [string, string]> = {
  won: ["V", "bg-success/15 text-success"], lost: ["D", "bg-destructive/15 text-destructive"],
  void: ["A", "bg-muted text-muted-foreground"], pending: ["…", "bg-primary/15 text-primary"],
};

/** Leaderboard player card: status (online / last seen), patente, numbers and recent bets. */
export function PlayerCardDialog({ e, avatar, onClose, tz = DEFAULT_TZ }: { e: LbEntry | null; avatar: ReactNode; onClose: () => void; tz?: string }) {
  const fetch = useServerFn(getPlayerHistory);
  const q = useQuery({ queryKey: ["player_history", e?.id], queryFn: () => fetch({ data: { userId: e!.id } }), enabled: !!e, staleTime: 30_000 });
  const online = e ? e.isBot || e.isMe || isOnline(e.lastSeenAt) : false;
  const seen = e ? lastSeenLabel(e.lastSeenAt) : null;
  const r = e && e.rank.id !== "unranked" ? RANKS.find((x) => x.id === e.rank.id) ?? null : null;
  return (
    <Dialog open={!!e} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[88vh] max-w-lg overflow-y-auto border-primary/30 p-0">
        {e && <>
          <div className={cn("relative p-5", e.isOwner ? "bg-gradient-to-br from-red-950/70 via-black to-surface" : "bg-gradient-to-br from-primary/25 via-surface to-surface")}>
            <DialogHeader>
              <div className="flex items-center gap-4">
                <span className="relative">
                  {avatar}
                  <span className={cn("absolute bottom-0 right-0 size-4 rounded-full border-2 border-popover", online ? "bg-success shadow-[0_0_8px_var(--success)]" : "bg-muted-foreground/60")}
                    aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="flex items-center font-display text-xl"><span className="truncate">{e.nickname}</span><StaffBadge owner={e.isOwner} bot={e.isBot} title={e.title} /></DialogTitle>
                  <DialogDescription asChild>
                    <p className={cn("mt-1 text-xs font-semibold", online ? "text-success" : "text-muted-foreground")}>
                      {e.isBot ? "● Sempre ativo" : online ? "● Online agora" : seen ? `Offline · visto por último ${seen}` : "Offline · ainda não registrado"}
                    </p>
                  </DialogDescription>
                  {!online && e.lastSeenAt && <p className="text-[11px] text-muted-foreground">{formatDateTime(e.lastSeenAt, tz)}</p>}
                </div>
                <span className="flex shrink-0 flex-col items-center gap-0.5">
                  {e.isOwner ? <OwnerRankEmblem size={64} /> : r ? <RankEmblem rank={r} size={52} /> : null}
                  {!e.isOwner && <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">{r?.name ?? "Sem rank"}</span>}
                </span>
              </div>
            </DialogHeader>
          </div>
          <div className="grid grid-cols-4 gap-2 px-5 pt-4 text-center">
            {[["Nível", e.isOwner ? OWNER_LEVEL_LABEL : String(e.level), e.isOwner ? "text-red-400" : ""], ["V · D", `${e.wins} · ${e.losses}`, ""],
              ["WinRate", pct(e.winRate), "text-success"], ["Lucro", `${e.units > 0 ? "+" : ""}${e.units}u`, e.units >= 0 ? "text-success" : "text-destructive"]]
              .map(([l, v, c]) => <div key={l} className="rounded-lg bg-surface-raised p-2"><p className="text-[11px] text-muted-foreground">{l}</p><p className={cn("font-display text-lg font-extrabold", c)}>{v}</p></div>)}
          </div>
          <div className="space-y-1.5 p-5">
            <h3 className="text-sm font-bold">{e.isBot ? "Últimos palpites do 7x" : "Histórico de apostas"}</h3>
            {q.isPending && <p className="text-xs text-muted-foreground">Carregando…</p>}
            {q.isError && <p className="text-xs text-destructive">Não foi possível carregar o histórico. {friendlyErrorMessage(q.error)}</p>}
            {q.data?.bets.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma aposta de jogo já iniciado.</p>}
            {q.data?.bets.map((b) => {
              const [label, tone] = OUT[b.outcome] ?? OUT.pending!;
              return (
                <div key={b.id} className="flex items-center gap-2.5 rounded-lg bg-surface px-2.5 py-2">
                  <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold", tone)}>{label}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold">{b.match} · <b>{b.picked}</b></span>
                    <span className="block text-[10px] text-muted-foreground">{formatDateTime(b.at, tz)}</span>
                  </span>
                  <span className="shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                    {b.stake !== null && <span className="block font-semibold text-warning">{b.stake.toLocaleString("pt-BR")} coins</span>}
                    {b.odds ? `@${b.odds.toFixed(2).replace(".", ",")}` : ""}
                  </span>
                </div>
              );
            })}
            {!!q.data?.hiddenUpcoming && (
              <p className="pt-1 text-[11px] text-muted-foreground">+ {q.data.hiddenUpcoming} aposta(s) em jogos que ainda não começaram (ocultas até o início).</p>
            )}
          </div>
        </>}
      </DialogContent>
    </Dialog>
  );
}
