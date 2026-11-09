import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Camera, Clock3, LogOut, Settings, ShieldCheck, Ticket, Trash2 } from "lucide-react";
import { FramedAvatar, OwnerRankEmblem, RankEmblem } from "@/components/arena-emblems";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RANKS, type AvatarId, type RankDef } from "@/lib/arena/rules";
import { computeArenaStats, pct } from "@/lib/arena/stats";
import { useArenaStatus } from "@/lib/use-arena-status";
import { useMyArenaPicks } from "@/lib/use-my-arena-picks";
import { avatarUrl, useProfileCard, useUploadAvatar } from "@/lib/use-social";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { OwnerFrame, StaffBadge } from "@/components/staff-badge";
import { OWNER_LEVEL_LABEL } from "@/lib/staff";

const rankDef = (id: string | undefined): RankDef | null => RANKS.find((r) => r.id === id) ?? null;

/** Photo (if uploaded) or preset icon, framed by the user's rank color. */
export function UserAvatar({ size = 40, avatarId, avatarPath, rank, className }: {
  size?: number; avatarId: string; avatarPath: string | null; rank: RankDef | null; className?: string;
}) {
  const url = avatarUrl(avatarPath);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || url === failedUrl) return <FramedAvatar avatarId={avatarId as AvatarId} rank={rank} size={size} />;
  const c = rank ? `var(--rank-${rank.id})` : "var(--border)";
  const t = rank?.tier ?? 0;
  return (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      onError={() => setFailedUrl(url)}
      className={cn("shrink-0 rounded-full object-cover", className)}
      style={{
        width: size, height: size,
        boxShadow: [`0 0 0 2px ${c}`, t >= 7 ? `0 0 0 4px var(--background), 0 0 0 5.5px ${c}` : "",
          t >= 9 ? `0 0 18px color-mix(in oklab, ${c} 55%, transparent)` : ""].filter(Boolean).join(", "),
      }}
    />
  );
}

/** Top-right profile chip (whoever is signed in) + popover with their own Arena numbers. */
export function ProfileMenu({ email, isAdmin, onSignOut }: { email: string | null; isAdmin: boolean; onSignOut: () => void }) {
  const card = useProfileCard().data;
  const st = useArenaStatus().data;
  const picks = useMyArenaPicks().data?.picks ?? [];
  const upload = useUploadAvatar();
  const file = useRef<HTMLInputElement>(null);
  const rank = st && st.rank.id !== "unranked" ? rankDef(st.rank.id) : null;
  const nick = card?.nickname ?? (email ? email.split("@")[0]! : "Jogador");
  const stats = computeArenaStats(picks);
  const recent = picks.slice(0, 4);
  // The owner (admin role) sits outside the XP ladder: level ∞ and the exclusive OWNER rank.
  const owner = isAdmin;
  const level = owner ? OWNER_LEVEL_LABEL : String(st?.level ?? 1);
  const rankLabel = owner ? null : rank ? rank.name : "Sem rank";
  const rankColor = owner ? "#ff3b3b" : rank ? `var(--rank-${rank.id})` : "var(--muted-foreground)";

  return (
    <Popover>
      <PopoverTrigger
        className="flex min-h-11 items-center gap-2.5 rounded-full py-1 pl-1 pr-2 outline-none transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* Name from content (no aria-label), so it always contains the visible level badge (axe, designer v1). */}
        <span className="sr-only">Abrir perfil de {nick}, nível </span>
        <span className="relative">
          <OwnerFrame owner={owner} size={38}>
            <UserAvatar size={38} avatarId={card?.avatarId ?? "mira"} avatarPath={card?.avatarPath ?? null} rank={rank} />
          </OwnerFrame>
          <span className={cn("absolute -bottom-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-background px-0.5 text-[8px] font-extrabold text-primary-foreground shadow-[0_0_8px_var(--primary)]",
            owner ? "owner-level text-[11px] text-white" : "bg-primary")}>
            {level}
          </span>
        </span>
        <span className="hidden min-w-0 flex-col text-left leading-tight md:flex">
          <span className="flex max-w-[11rem] items-center text-sm font-bold"><span className="truncate">{nick}</span>{owner && <StaffBadge owner />}</span>
          <span className="text-xs" style={{ color: rankColor }}>Nível {level}{rankLabel ? ` · ${rankLabel}` : ""}</span>
        </span>
        {owner ? <span className="hidden md:block"><OwnerRankEmblem size={34} /></span> : rank && <span className="hidden md:block"><RankEmblem rank={rank} size={32} /></span>}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] overflow-hidden border-primary/30 p-0 shadow-[0_0_40px_-10px_var(--primary)]">
        <div className="flex items-center gap-4 bg-gradient-to-br from-primary/25 via-surface to-surface p-5">
          <span className="relative">
            <OwnerFrame owner={owner} size={68}>
              <UserAvatar size={68} avatarId={card?.avatarId ?? "mira"} avatarPath={card?.avatarPath ?? null} rank={rank} />
            </OwnerFrame>
            <button
              type="button"
              onClick={() => file.current?.click()}
              disabled={upload.isPending || !card?.nickname || !card.photoReady}
              aria-label="Trocar foto de perfil"
              title={card?.photoReady === false ? "Foto de perfil ainda não ativada no servidor" : "Trocar foto de perfil"}
              className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border-2 border-popover bg-primary text-primary-foreground shadow-[0_0_10px_var(--primary)] disabled:opacity-50"
            >
              <Camera className="size-4" aria-hidden="true" />
            </button>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Escolher foto do computador ou celular"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && !upload.isPending) upload.mutate(f);
                e.target.value = "";
              }}
            />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex items-center font-display text-lg font-extrabold"><span className="truncate">{nick}</span>{owner && <StaffBadge owner />}</p>
            <p className="text-xs font-semibold" style={{ color: rankColor }}>Nível {level}{rankLabel ? ` · ${rankLabel}` : ""}</p>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Progresso de XP"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={owner ? 100 : Math.round((st?.progress ?? 0) * 100)}>
              <div className={cn("h-full rounded-full", owner ? "owner-level shadow-[0_0_10px_#ff0000]" : "bg-gradient-to-r from-primary to-primary-glow shadow-[0_0_8px_var(--primary)]")}
                style={{ width: owner ? "100%" : `${Math.round((st?.progress ?? 0) * 100)}%` }} />
            </div>
            <p className="text-[11px] text-muted-foreground">
              {owner ? "Nível infinito · rank exclusivo do dono" : st ? `${st.into} / ${st.need} XP para o nível ${st.level + 1}` : "Carregando XP…"}
            </p>
          </div>
          {owner ? (
            <span className="flex shrink-0 flex-col items-center gap-0.5">
              <OwnerRankEmblem size={62} />
            </span>
          ) : rank && (
            <span className="flex shrink-0 flex-col items-center gap-0.5">
              <RankEmblem rank={rank} size={58} />
              <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: `var(--rank-${rank.id})` }}>{rank.name}</span>
            </span>
          )}
        </div>
        {card?.avatarPath && (
          <button type="button" disabled={upload.isPending} onClick={() => upload.mutate(null)}
            className="mx-5 -mt-2 mb-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50">
            <Trash2 className="size-3" aria-hidden="true" /> Remover foto
          </button>
        )}
        <div className="grid grid-cols-3 gap-2 px-5 py-3">
          <div className="rounded-lg bg-surface-raised p-2.5 text-center">
            <p className="text-[11px] text-muted-foreground">WinRate</p>
            <p className="font-display text-lg font-extrabold text-success">{pct(stats.hitRate)}</p>
          </div>
          <div className="rounded-lg bg-surface-raised p-2.5 text-center">
            <p className="text-[11px] text-muted-foreground">V · D</p>
            <p className="font-display text-lg font-extrabold">{stats.won} · {stats.lost}</p>
          </div>
          <div className="rounded-lg bg-surface-raised p-2.5 text-center">
            <p className="text-[11px] text-muted-foreground">Coins</p>
            <p className="font-display text-lg font-extrabold text-warning">{st?.coins ?? "…"}</p>
          </div>
        </div>
        <div className="space-y-1.5 px-5 pb-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Últimos palpites</span>
            <Link to="/meus-palpites" className="text-primary hover:underline">Ver todos</Link>
          </div>
          {recent.length === 0 && <p className="py-2 text-xs text-muted-foreground">Você ainda não fez palpites na Arena.</p>}
          {recent.map((p) => {
            const tone = p.outcome === "won" ? "bg-success/15 text-success" : p.outcome === "lost" ? "bg-destructive/15 text-destructive"
              : "bg-primary/15 text-primary";
            const label = p.outcome === "won" ? "V" : p.outcome === "lost" ? "D" : p.outcome === "void" ? "A" : "…";
            return (
              <div key={p.id} className="flex items-center gap-2.5 rounded-lg bg-surface px-2.5 py-2">
                <span className={cn("flex size-6 items-center justify-center rounded-md text-[11px] font-extrabold", tone)}>{label}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold">
                    {(p.team1Name ?? "?") + " vs " + (p.team2Name ?? "?")} · {p.pickedName ?? "—"}
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    {formatDateTime(p.scheduledAt)}{p.odds ? ` · odd ${p.odds.toFixed(2).replace(".", ",")}` : ""}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        <nav aria-label="Atalhos do perfil" className="mt-1 border-t border-border/70 p-2 text-sm">
          <Link to="/meus-palpites" className="flex h-10 items-center gap-3 rounded-md px-3 hover:bg-surface"><Ticket className="size-4 text-primary" /> Meus palpites</Link>
          <Link to="/arena" className="flex h-10 items-center gap-3 rounded-md px-3 hover:bg-surface"><Clock3 className="size-4 text-primary" /> Perfil, nível e histórico</Link>
          <Link to="/configuracoes" className="flex h-10 items-center gap-3 rounded-md px-3 hover:bg-surface"><Settings className="size-4 text-primary" /> Configurações</Link>
          {isAdmin && <Link to="/admin" className="flex h-10 items-center gap-3 rounded-md px-3 hover:bg-surface"><ShieldCheck className="size-4 text-primary" /> Administração</Link>}
          <button type="button" onClick={onSignOut} className="flex h-10 w-full items-center gap-3 rounded-md px-3 text-destructive hover:bg-surface">
            <LogOut className="size-4" /> Sair
          </button>
        </nav>
      </PopoverContent>
    </Popover>
  );
}
