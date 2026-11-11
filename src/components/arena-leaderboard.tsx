import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Crown, Flame, Trophy } from "lucide-react";
import { getArenaLeaderboard } from "@/lib/leaderboard.functions";
import { RANKS } from "@/lib/arena/rules";
import { OwnerRankEmblem, RankEmblem } from "@/components/arena-emblems";
import { Monogram } from "@/components/brand";
import { UserAvatar } from "@/components/user-avatar";
import { LB_MIN_WINRATE_PICKS, type LbEntry, type LbSort } from "@/lib/social/leaderboard";
import { cn } from "@/lib/utils";
import { QueryErrorNotice } from "@/components/query-error";
import { OwnerFrame, StaffBadge } from "@/components/staff-badge";
import { OWNER_LEVEL_LABEL } from "@/lib/staff";
import { PlayerCardDialog } from "@/components/player-card-dialog";
import { isOnline } from "@/lib/social/presence";

const rankOf = (id: string) => RANKS.find((r) => r.id === id) ?? null;
const pct = (v: number | null) => (v === null ? "—" : (v * 100).toFixed(1).replace(".", ",") + "%");
const SORTS: [LbSort, string][] = [["rank", "Patente"], ["winrate", "WinRate"]];
const PERIODS: ["all" | "30d" | "7d", string][] = [["all", "Geral"], ["30d", "30 dias"], ["7d", "7 dias"]];

function Avatar({ e, size }: { e: LbEntry; size: number }) {
  if (e.isBot) return (
    <span className="flex shrink-0 items-center justify-center rounded-full bg-[#120b22] ring-2 ring-violet-500/70 shadow-[0_0_18px_-2px_#8b5cf6]" style={{ width: size, height: size }}>
      <Monogram className="h-[74%] w-[74%] drop-shadow-[0_0_6px_#8b5cf6]" />
    </span>
  );
  const r = e.rank.id === "unranked" ? null : rankOf(e.rank.id);
  return <OwnerFrame owner={!!e.isOwner} size={size}><UserAvatar size={size} avatarId={e.avatarId} avatarPath={e.avatarPath} rank={r} /></OwnerFrame>;
}

/** Green dot when online (heartbeat in the last 3 min); the bot is always active. */
function Dot({ e }: { e: LbEntry }) {
  const on = e.isBot || e.isMe || isOnline(e.lastSeenAt);
  return <span className={cn("absolute bottom-0 right-0 size-3 rounded-full border-2 border-card", on ? "bg-success shadow-[0_0_6px_var(--success)]" : "bg-muted-foreground/50")}
    title={on ? "Online" : "Offline"} aria-label={on ? "Online" : "Offline"} />;
}

function Form({ f }: { f: ("W" | "L")[] }) {
  return <span className="flex gap-0.5" aria-label={"Últimos: " + f.join(" ")}>{f.map((x, i) =>
    <span key={i} className={cn("size-2 rounded-full", x === "W" ? "bg-success shadow-[0_0_6px_var(--success)]" : "bg-destructive/80")} />)}</span>;
}

/** Arena leaderboard: users and the 7x Bot on the same scoring rules. */
export function ArenaLeaderboard() {
  const [sort, setSort] = useState<LbSort>("rank");
  const [period, setPeriod] = useState<"all" | "30d" | "7d">("all");
  const [open, setOpen] = useState<LbEntry | null>(null);
  const fetch = useServerFn(getArenaLeaderboard);
  const q = useQuery({ queryKey: ["arena_lb_v2", sort, period], queryFn: () => fetch({ data: { sort, period } }), staleTime: 30_000, refetchInterval: 120_000 });
  const rows = q.data?.rows ?? [];
  const podium = rows.slice(0, 3);
  const order = [1, 0, 2];
  return (
    <section aria-label="Ranking da Arena" className="mb-8">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-border bg-card/60 p-0.5" role="tablist" aria-label="Ordenar por">
          {SORTS.map(([id, l]) => <button key={id} type="button" role="tab" aria-selected={sort === id} onClick={() => setSort(id)}
            className={cn("min-h-11 rounded-md px-3 py-1.5 text-xs font-bold sm:min-h-0", sort === id ? "bg-primary text-primary-foreground shadow-[0_0_14px_-4px_var(--primary)]" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}
        </div>
        <div className="inline-flex rounded-lg border border-border bg-card/60 p-0.5" aria-label="Período">
          {PERIODS.map(([id, l]) => <button key={id} type="button" aria-pressed={period === id} onClick={() => setPeriod(id)}
            className={cn("min-h-11 min-w-11 rounded-md px-3 py-1.5 text-xs font-semibold sm:min-h-0 sm:min-w-0", period === id ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}
        </div>
        <span className="ml-auto text-[11px] text-muted-foreground">Ordem por patente ou por WinRate (exige {LB_MIN_WINRATE_PICKS}+ palpites). Patente sobe com XP: acerto = 20 × odd, erro = 5.</span>
      </div>

      {q.isPending && <div className="h-64 animate-pulse rounded-2xl bg-card/60" />}
      {q.isError && <QueryErrorNotice what="a classificação da Arena" error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />}
      {q.isSuccess && podium.length > 0 && (
        <div className="relative mb-4 grid grid-cols-3 items-end gap-3 overflow-hidden rounded-2xl border border-primary/30 bg-[radial-gradient(ellipse_at_top,rgba(168,85,247,0.25),transparent_70%)] p-4 pt-6 md:p-6">
          {order.map((idx) => {
            const e = podium[idx];
            if (!e) return <div key={idx} />;
            const place = idx + 1;
            const h = place === 1 ? "md:h-44 h-36" : place === 2 ? "md:h-36 h-28" : "md:h-32 h-24";
            const tone = place === 1 ? "from-amber-400/30 border-amber-300/60 text-amber-200" : place === 2 ? "from-slate-300/20 border-slate-300/50 text-slate-200" : "from-orange-700/25 border-orange-500/50 text-orange-300";
            return (
              <button type="button" key={e.id} onClick={() => setOpen(e)} aria-label={`Ver perfil de ${e.nickname}`}
                className="group flex flex-col items-center text-center outline-none transition-transform hover:-translate-y-1 focus-visible:ring-2 focus-visible:ring-ring rounded-xl">
                {place === 1 && <Crown className="mb-1 size-6 text-amber-300 drop-shadow-[0_0_8px_#fcd34d]" aria-hidden="true" />}
                <span className="relative"><Avatar e={e} size={place === 1 ? 64 : 52} /><Dot e={e} /></span>
                <p className={cn("mt-1.5 max-w-full truncate text-sm font-extrabold", e.isMe && "text-primary-glow")}>{e.nickname}<StaffBadge owner={e.isOwner} bot={e.isBot} title={e.title} /></p>
                <p className="text-[11px] text-muted-foreground">Nível {e.isOwner ? OWNER_LEVEL_LABEL : e.level} · {pct(e.winRate)}</p>
                <div className={cn("mt-2 flex w-full flex-col items-center justify-start rounded-t-xl border-x border-t bg-gradient-to-b to-transparent pt-2", h, tone)}>
                  <span className="font-display text-3xl font-black">{place}</span>
                  <span className="text-xs font-bold">{sort === "winrate" ? pct(e.winRate) : e.isOwner ? "∞" : e.rank.name}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {q.isSuccess && (
        <div tabIndex={0} role="region" aria-label="Tabela de classificação" className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring rounded-2xl border border-border/70 bg-card/85 backdrop-blur">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-border/60 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-2.5">#</th><th>Jogador</th><th>Patente</th><th>V · D</th><th>WinRate</th><th>Lucro</th><th>Últimos 10</th></tr></thead>
            <tbody>
              {rows.map((e, i) => {
                const r = e.rank.id === "unranked" ? null : rankOf(e.rank.id);
                return (
                  <tr key={e.id} onClick={() => setOpen(e)} tabIndex={0} aria-label={`Ver perfil de ${e.nickname}`}
                    onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); setOpen(e); } }}
                    className={cn("cursor-pointer border-b border-border/40 outline-none transition-colors hover:bg-primary/[0.08] focus-visible:bg-primary/[0.08]",
                    e.isMe && "bg-primary/10 shadow-[inset_3px_0_0_var(--primary)]", e.isBot && "bg-fuchsia-500/[0.06] shadow-[inset_3px_0_0_#e879f9]")}>
                    <td className={cn("px-4 py-2.5 font-display text-lg font-black tabular-nums", i < 3 ? "text-amber-300" : "text-muted-foreground")}>{i + 1}</td>
                    <td><span className="flex items-center gap-2.5"><span className="relative"><Avatar e={e} size={34} /><Dot e={e} /></span>
                      <span className="min-w-0"><span className="block truncate font-bold">{e.nickname}
                        <StaffBadge owner={e.isOwner} bot={e.isBot} title={e.title} />
                        {e.isMe && <span className="ml-1.5 rounded bg-primary/25 px-1.5 py-0.5 text-[9px] font-bold text-primary-glow">VOCÊ</span>}</span>
                        <span className="block text-[11px] text-muted-foreground">Nível {e.isOwner ? <span className="font-black text-red-400">{OWNER_LEVEL_LABEL}</span> : e.level}{e.streak >= 2 && <span className="ml-1.5 text-orange-300"><Flame className="inline size-3" aria-hidden="true" /> {e.streak} seguidas</span>}</span></span></span></td>
                    <td>{e.isOwner ? <span className="flex items-center gap-1.5"><OwnerRankEmblem size={30} /></span> : r ? <span className="flex items-center gap-1.5"><RankEmblem rank={r} size={26} /><span className="text-xs">{r.name}</span></span> : <span className="text-xs text-muted-foreground">Sem rank</span>}</td>
                    <td className="tabular-nums"><span className="text-success">{e.wins}</span> · <span className="text-destructive">{e.losses}</span></td>
                    <td><span className="flex items-center gap-2"><span className="w-12 font-semibold tabular-nums">{pct(e.winRate)}</span>
                      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${(e.winRate ?? 0) * 100}%` }} /></span></span></td>
                    <td className={cn("font-mono tabular-nums", e.units > 0 ? "text-success" : e.units < 0 ? "text-destructive" : "text-muted-foreground")}>{e.units > 0 ? "+" : ""}{e.units}u</td>
                    <td className="pr-4"><Form f={e.form} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="flex items-center gap-1.5 border-t border-border/60 px-4 py-2.5 text-[11px] text-muted-foreground">
            <Trophy className="size-3.5 text-amber-300" aria-hidden="true" /> O 7x Bot entra só com os palpites registrados antes do jogo com odd real da Polymarket; palpite sem odd não conta. Lucro em unidades, só com odd gravada (nenhuma odd é presumida): acerto = odd − 1, erro = −1. Perfis privados não aparecem. Clique em um jogador para ver o perfil e o histórico.
          </p>
        </div>
      )}
      <PlayerCardDialog e={open} onClose={() => setOpen(null)} avatar={open ? <Avatar e={open} size={64} /> : null} />
    </section>
  );
}
