import { Bomb, Crosshair, Crown, Eye, Flame, Gem, Rocket, Shield, Skull, Star, Target, Zap, type LucideIcon } from "lucide-react";
import type { AvatarId, RankDef } from "@/lib/arena/rules";

/**
 * Original Prediction Arena visuals (v1): a faceted hex badge whose ornaments
 * grow with the tier — chevrons (1–3), then a star crest, wings and a crown.
 * Colors come only from the --rank-* tokens.
 */
const color = (r: RankDef) => `var(--rank-${r.id})`;

export function RankEmblem({ rank, size = 64, title }: { rank: RankDef; size?: number; title?: string }) {
  const c = color(rank);
  const t = rank.tier;
  const chevrons = t <= 6 ? ((t - 1) % 3) + 1 : 0;
  const gid = "rk-" + rank.id;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title ?? "Patente " + rank.name} className="shrink-0">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c} stopOpacity="0.95" />
          <stop offset="100%" stopColor={c} stopOpacity="0.45" />
        </linearGradient>
      </defs>
      {t >= 8 && <path d="M8 30 L2 22 L10 24 Z M56 30 L62 22 L54 24 Z" fill={c} opacity="0.85" />}
      {t >= 9 && <path d="M6 40 L0 34 L9 35 Z M58 40 L64 34 L55 35 Z" fill={c} opacity="0.6" />}
      <path d="M32 4 L54 16 L54 42 L32 58 L10 42 L10 16 Z" fill="var(--background)" stroke={c} strokeWidth="2.5" />
      <path d="M32 10 L49 19.5 L49 39.5 L32 52 L15 39.5 L15 19.5 Z" fill={`url(#${gid})`} opacity={t >= 4 ? 0.5 : 0.32} />
      {t >= 4 && <path d="M32 10 L32 52 M15 19.5 L49 39.5 M49 19.5 L15 39.5" stroke="var(--background)" strokeOpacity="0.35" strokeWidth="1" />}
      {Array.from({ length: chevrons }, (_, i) => (
        <path key={i} d={`M21 ${38 - i * 7} L32 ${31 - i * 7} L43 ${38 - i * 7}`} fill="none" stroke="var(--foreground)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.92" />
      ))}
      {t >= 7 && <path d="M32 18 L35.5 26 L44 26.5 L37.5 32 L39.8 40.5 L32 35.8 L24.2 40.5 L26.5 32 L20 26.5 L28.5 26 Z" fill="var(--foreground)" opacity="0.92" />}
      {t >= 10 && <path d="M22 6 L26 1 L32 5 L38 1 L42 6 L40 9 L24 9 Z" fill={c} stroke="var(--background)" strokeWidth="0.8" />}
    </svg>
  );
}

const AVATAR_ICON: Record<AvatarId, LucideIcon> = {
  mira: Crosshair, alvo: Target, escudo: Shield, chama: Flame, raio: Zap, coroa: Crown,
  caveira: Skull, bomba: Bomb, olho: Eye, estrela: Star, gema: Gem, foguete: Rocket,
};

/** Preset avatar inside a rank frame: single ring → double ring (Mestre+) → glow (Lendário+). */
export function FramedAvatar({ avatarId, rank, size = 88 }: { avatarId: AvatarId; rank: RankDef | null; size?: number }) {
  const Icon = AVATAR_ICON[avatarId] ?? Crosshair;
  const c = rank ? color(rank) : "var(--muted-foreground)";
  const t = rank?.tier ?? 0;
  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: size, height: size,
        boxShadow: [`0 0 0 3px ${c}`, t >= 7 ? `0 0 0 6px var(--background), 0 0 0 8px ${c}` : "", t >= 9 ? `0 0 28px 2px color-mix(in oklab, ${c} 55%, transparent)` : ""]
          .filter(Boolean).join(", "),
        background: `radial-gradient(circle at 30% 25%, color-mix(in oklab, ${c} 30%, var(--surface-raised)), var(--surface))`,
      }}>
      <Icon style={{ width: size * 0.45, height: size * 0.45, color: c }} />
    </span>
  );
}

export function AvatarGlyph({ avatarId, className }: { avatarId: AvatarId; className?: string }) {
  const Icon = AVATAR_ICON[avatarId] ?? Crosshair;
  return <Icon className={className} aria-hidden="true" />;
}
