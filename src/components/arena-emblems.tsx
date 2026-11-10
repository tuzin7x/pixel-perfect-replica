import { Bomb, Crosshair, Crown, Eye, Flame, Gem, Rocket, Shield, Skull, Star, Target, Zap, type LucideIcon } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useId, useState } from "react";
import type React from "react";
import type { AvatarId, RankDef } from "@/lib/arena/rules";
import { cn } from "@/lib/utils";

/**
 * Prediction Arena rank emblems (v2). Each tier adds detail on top of the last:
 * Bronze/Prata/Ouro = metal shields with chevrons (Ouro gets laurels);
 * Platina/Diamante/Esmeralda = faceted gems with side blades and an aura;
 * Mestre/Grão-Mestre/Lendário = star crests with growing wings, ring and rays;
 * Global Elite = crowned, winged crest with rotating rays, pulsing aura,
 * twinkling sparks and a light sweep (animations off with reduced motion).
 * Original artwork; colors from a per-rank metal palette.
 */
const color = (r: RankDef) => `var(--rank-${r.id})`;

type Metal = { hi: string; mid: string; lo: string; glow: string };
const METAL: Record<string, Metal> = {
  bronze: { hi: "#f4c08b", mid: "#b26a33", lo: "#5a2e12", glow: "#d9894a" },
  prata: { hi: "#ffffff", mid: "#aab4c3", lo: "#4b5566", glow: "#cfd8e6" },
  ouro: { hi: "#fff3b0", mid: "#f2b81f", lo: "#7a4b00", glow: "#ffd34d" },
  platina: { hi: "#f2fffd", mid: "#8fd3d0", lo: "#2c5f66", glow: "#a8f0ea" },
  diamante: { hi: "#e6f6ff", mid: "#38b6ff", lo: "#0b3d91", glow: "#5cc8ff" },
  esmeralda: { hi: "#d8ffe9", mid: "#1fd17a", lo: "#06502b", glow: "#3cf59a" },
  mestre: { hi: "#f1dcff", mid: "#a855f7", lo: "#3b0a78", glow: "#c084fc" },
  "grao-mestre": { hi: "#ffd6d6", mid: "#ef3b3b", lo: "#5f0711", glow: "#ff5b5b" },
  lendario: { hi: "#fff0c2", mid: "#ff9416", lo: "#7a2600", glow: "#ffb547" },
  "global-elite": { hi: "#ffffff", mid: "#b388ff", lo: "#2a0f5e", glow: "#f0abfc" },
};

const SHIELD = "M50 14 L76 22 Q78 50 70 64 Q62 78 50 86 Q38 78 30 64 Q22 50 24 22 Z";
const HEX = "M50 12 L78 28 L78 64 L50 86 L22 64 L22 28 Z";
const STAR = (cx: number, cy: number, R: number, r: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2, rad = i % 2 ? r : R;
    return `${i ? "L" : "M"}${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
  }).join(" ") + " Z";

function Chevrons({ n, y0, fill }: { n: number; y0: number; fill: string }) {
  return <>{Array.from({ length: n }, (_, i) => {
    const y = y0 - i * 10;
    return <path key={i} d={`M34 ${y} L50 ${y - 9} L66 ${y} L66 ${y + 6} L50 ${y - 3} L34 ${y + 6} Z`} fill={fill} stroke="#0008" strokeWidth="0.8" />;
  })}</>;
}

function Wings({ layers, fill, stroke }: { layers: number; fill: string; stroke: string }) {
  return <>{Array.from({ length: layers }, (_, i) => {
    const dx = i * 6, dy = i * 9;
    const left = `M30 ${44 + dy} Q${14 - dx} ${38 + dy} ${4 - dx} ${24 + dy} Q${12 - dx} ${46 + dy} ${30} ${56 + dy} Z`;
    return <g key={i} opacity={1 - i * 0.22}>
      <path d={left} fill={fill} stroke={stroke} strokeWidth="0.8" />
      <path d={left} transform="translate(100 0) scale(-1 1)" fill={fill} stroke={stroke} strokeWidth="0.8" />
    </g>;
  })}</>;
}

function Laurels({ fill }: { fill: string }) {
  const leaf = (x: number, y: number, rot: number, k: number) =>
    <ellipse key={k} cx={x} cy={y} rx="2.6" ry="5.2" transform={`rotate(${rot} ${x} ${y})`} fill={fill} stroke="#0007" strokeWidth="0.5" />;
  const pts = [[30, 80, -50], [25, 72, -35], [22, 63, -18], [21, 54, -5]];
  return <g>{pts.map(([x, y, r], i) => leaf(x!, y!, r!, i))}{pts.map(([x, y, r], i) => leaf(100 - x!, y!, -r!, 10 + i))}</g>;
}

export function RankEmblem({ rank, size = 64, title }: { rank: RankDef; size?: number; title?: string }) {
  const raw = useId();
  const id = "rk" + rank.id.replace(/[^a-z]/g, "") + raw.replace(/[^a-zA-Z0-9]/g, "");
  const m = METAL[rank.id] ?? METAL.bronze!;
  const t = rank.tier;
  const body = `url(#${id}b)`, rim = `url(#${id}r)`, gem = `url(#${id}g)`;
  const shape = t <= 3 ? SHIELD : HEX;
  const elite = t >= 10;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title ?? "Patente " + rank.name}
      className={cn("shrink-0 overflow-visible", elite && "rank-elite")}>
      <defs>
        {elite ? (
          <linearGradient id={id + "b"} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#a5f3fc" /><stop offset="0.3" stopColor="#818cf8" /><stop offset="0.55" stopColor="#c026d3" />
            <stop offset="0.8" stopColor="#f472b6" /><stop offset="1" stopColor="#4c1d95" />
            <animateTransform attributeName="gradientTransform" type="rotate" values="0 0.5 0.5;360 0.5 0.5" dur="6s" repeatCount="indefinite" />
          </linearGradient>
        ) : (
          <linearGradient id={id + "b"} x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stopColor={m.hi} /><stop offset="0.45" stopColor={m.mid} /><stop offset="1" stopColor={m.lo} />
          </linearGradient>
        )}
        <linearGradient id={id + "r"} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m.hi} /><stop offset="0.5" stopColor={m.lo} /><stop offset="1" stopColor={m.hi} />
        </linearGradient>
        <radialGradient id={id + "g"} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fff" /><stop offset="0.25" stopColor={m.hi} /><stop offset="0.7" stopColor={m.mid} /><stop offset="1" stopColor={m.lo} />
        </radialGradient>
        <radialGradient id={id + "a"} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={m.glow} stopOpacity="0.75" /><stop offset="1" stopColor={m.glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + "s"} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset="0.5" stopColor="#fff" stopOpacity="0.85" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={id + "c"}><path d={shape} /></clipPath>
      </defs>

      {/* Aura: from Esmeralda up, stronger each tier; pulses on Global Elite. */}
      {t >= 6 && <circle cx="50" cy="50" r={t >= 10 ? 50 : 36 + t} fill={`url(#${id}a)`} className={elite ? "rank-pulse" : undefined} opacity={t >= 9 ? 1 : 0.7} />}
      {/* Rays: Lendário static, Global Elite rotating. */}
      {t >= 9 && (
        <g className={elite ? "rank-spin" : undefined} opacity={elite ? 0.9 : 0.55}>
          {Array.from({ length: elite ? 16 : 12 }, (_, i) => (
            <path key={i} d="M50 50 L48 2 L52 2 Z" fill={elite ? (i % 4 === 0 ? "#67e8f9" : i % 4 === 2 ? "#f472b6" : "#c4b5fd") : m.glow} transform={`rotate(${(360 / (elite ? 16 : 12)) * i} 50 50)`} opacity={i % 2 ? 0.5 : 1} />
          ))}
        </g>
      )}
      {t >= 8 && <circle cx="50" cy="49" r="40" fill="none" stroke={rim} strokeWidth="1.6" strokeDasharray={t >= 10 ? "0" : "3 3"} opacity="0.85" />}
      {/* Side blades (gems) or wings (crests). */}
      {t >= 5 && t <= 6 && <g fill={body} stroke={m.lo} strokeWidth="0.8">
        <path d="M22 40 L6 46 L22 52 Z" /><path d="M78 40 L94 46 L78 52 Z" />
        {t === 6 && <><path d="M24 56 L10 66 L26 62 Z" /><path d="M76 56 L90 66 L74 62 Z" /></>}
      </g>}
      {t >= 7 && <Wings layers={t - 6} fill={body} stroke={m.lo} />}
      {(t === 3 || t >= 9) && <Laurels fill={t >= 9 ? m.hi : m.mid} />}

      {/* Body */}
      <path d={shape} fill={body} stroke={rim} strokeWidth={t >= 4 ? 3 : 2.5} strokeLinejoin="round" />
      <path d={shape} fill="none" stroke="#000" strokeOpacity="0.35" strokeWidth="1" transform="translate(50 50) scale(0.86) translate(-50 -50)" />
      {/* Bevel highlight (Prata+) */}
      {t >= 2 && <g clipPath={`url(#${id}c)`}><path d="M0 0 L100 0 L100 30 Q50 50 0 44 Z" fill="#fff" opacity={0.1 + t * 0.012} /></g>}
      {/* Gem facets (Platina+) */}
      {t >= 4 && <g clipPath={`url(#${id}c)`} stroke="#fff" strokeOpacity="0.28" strokeWidth="0.8" fill="none">
        <path d="M50 12 L50 86 M22 28 L78 64 M78 28 L22 64" />
      </g>}

      {/* Center insignia */}
      {t <= 3 && <Chevrons n={t} y0={62} fill={t === 1 ? m.hi : "#fff"} />}
      {t >= 4 && t <= 6 && <>
        <path d={t === 5 ? "M50 28 L64 44 L50 70 L36 44 Z" : t === 6 ? "M42 28 L58 28 L66 40 L66 58 L58 70 L42 70 L34 58 L34 40 Z" : "M50 32 L62 48 L50 64 L38 48 Z"}
          fill={gem} stroke="#fff" strokeOpacity="0.8" strokeWidth="1.2" />
        <path d={t === 5 ? "M36 44 L64 44 M50 28 L44 44 L50 70 L56 44 Z" : t === 6 ? "M34 40 L66 40 M34 58 L66 58 M42 28 L42 70 M58 28 L58 70" : "M38 48 L62 48 M50 32 L50 64"}
          fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="0.8" />
        {t === 6 && <Chevrons n={1} y0={54} fill="#ffffffd0" />}
      </>}
      {t >= 7 && <>
        <path d={STAR(50, 50, t >= 9 ? 19 : 17, t >= 9 ? 8 : 7.2)} fill={gem} stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" />
        <circle cx="50" cy="50" r="3.2" fill="#fff" opacity="0.9" />
      </>}

      {/* Crown (Global Elite) */}
      {elite && <g>
        <path d="M33 16 L37 3 L44 11 L50 0 L56 11 L63 3 L67 16 Z" fill={body} stroke={m.lo} strokeWidth="1" strokeLinejoin="round" />
        <rect x="33" y="14" width="34" height="5" rx="1.5" fill={rim} />
        {[37, 50, 63].map((x) => <circle key={x} cx={x} cy={x === 50 ? 2 : 5} r="2" fill="#fff" />)}
      </g>}
      {/* Light sweep + sparks (Global Elite) */}
      {elite && <g clipPath={`url(#${id}c)`}><rect className="rank-sweep" x="-40" y="0" width="30" height="100" fill={`url(#${id}s)`} transform="skewX(-20)" /></g>}
      {elite && [[16, 20, 0], [86, 26, 0.6], [12, 70, 1.2], [88, 74, 1.8], [50, 96, 0.9]].map(([x, y, d], i) => (
        <path key={i} className="rank-twinkle" style={{ animationDelay: `${d}s` }}
          d={`M${x} ${y! - 4} L${x! + 1} ${y! - 1} L${x! + 4} ${y} L${x! + 1} ${y! + 1} L${x} ${y! + 4} L${x! - 1} ${y! + 1} L${x! - 4} ${y} L${x! - 1} ${y! - 1} Z`} fill="#fff" />
      ))}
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

/**
 * Exclusive OWNER rank (not part of the XP ladder), built in real CSS 3D:
 * stacked SVG layers at different depths (aura + rune rings at the back, an
 * extruded obsidian crest with a red neon rim, then crown, ∞ core and embers
 * in front) inside a perspective stage. Intro: a double flip that lands with
 * a flash and a shockwave; then it sways in 3D while the rings spin.
 * Original artwork; animations in styles.css.
 */
const CREST = "M50 6 L60 18 L80 12 L74 34 L88 50 L74 64 L78 86 L58 80 L50 96 L42 80 L22 86 L26 64 L12 50 L26 34 L20 12 L40 18 Z";

/** Pure: is there a hardware-accelerated WebGL context? `failIfMajorPerformanceCaveat` makes the
 * browser refuse a software renderer, where the 3D emblem blocked the main thread for seconds
 * (/arena, performance v1, 2026-11-10); without one the CSS emblem is shown. */
export function hasFastWebgl(createCanvas: () => { getContext: (id: string, attrs?: Record<string, unknown>) => unknown }): boolean {
  try {
    const c = createCanvas(), strict = { failIfMajorPerformanceCaveat: true };
    return Boolean(c.getContext("webgl2", strict) || c.getContext("webgl", strict));
  } catch { return false; }
}

/** OWNER rank: real WebGL 3D model at larger sizes (client-only, lazy); layered CSS 3D for small ones or as fallback. */
const OwnerRank3D = lazy(() => import("@/components/owner-rank-3d"));
export function OwnerRankEmblem({ size = 64, title }: { size?: number; title?: string }) {
  const [webgl, setWebgl] = useState(false);
  const fail = useCallback(() => setWebgl(false), []);
  useEffect(() => {
    if (size < 56) return;
    if (hasFastWebgl(() => document.createElement("canvas"))) setWebgl(true);
  }, [size]);
  const css = <OwnerRankEmblemCss size={size} title={title} />;
  if (!webgl) return css;
  return (
    <span role="img" aria-label={title ?? "Patente exclusiva OWNER"} className="inline-block shrink-0" style={{ width: size, height: size }}>
      <Suspense fallback={css}><OwnerRank3D size={size} onFail={fail} /></Suspense>
    </span>
  );
}

function OwnerRankEmblemCss({ size = 64, title }: { size?: number; title?: string | undefined }) {
  const id = "own" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = size / 100;
  const layer = (z: number): React.CSSProperties => ({ position: "absolute", inset: 0, transform: `translateZ(${(z * u).toFixed(2)}px)` });
  const depth = Array.from({ length: 7 }, (_, i) => i + 1);
  return (
    <span role="img" aria-label={title ?? "Patente exclusiva OWNER"} className="owner3d inline-block shrink-0"
      style={{ width: size, height: size, perspective: `${Math.max(240, size * 5)}px` }}>
      <span className="owner3d-stage" style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d" }}>
        {/* Back: aura + rune rings + lightning */}
        <svg viewBox="0 0 100 100" aria-hidden="true" className="owner-rank overflow-visible" style={layer(-18)}>
          <defs>
            <radialGradient id={id + "a"} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#ff0000" stopOpacity="0.75" /><stop offset="0.6" stopColor="#7f0000" stopOpacity="0.35" /><stop offset="1" stopColor="#000" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle className="owner-rank-aura" cx="50" cy="50" r="54" fill={`url(#${id}a)`} />
          <g className="owner-rank-in-ring"><g className="owner-rank-spin">
            <circle cx="50" cy="50" r="47" fill="none" stroke="#ff2a2a" strokeWidth="1.5" strokeDasharray="10 4 2 4" />
            {Array.from({ length: 8 }, (_, i) => <path key={i} d="M50 0 L53.5 5.5 L50 9 L46.5 5.5 Z" fill="#ff3030" transform={`rotate(${i * 45} 50 50)`} />)}
          </g></g>
          <g className="owner-rank-bolt" stroke="#ff6b6b" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20 L21 29 L16 33 L27 43" /><path d="M88 20 L79 29 L84 33 L73 43" />
          </g>
        </svg>
        <svg viewBox="0 0 100 100" aria-hidden="true" className="owner-rank overflow-visible" style={layer(-10)}>
          <g className="owner-rank-in-ring"><g className="owner-rank-spin-rev">
            <circle cx="50" cy="50" r="41" fill="none" stroke="#b30000" strokeWidth="1" strokeDasharray="1 3" />
            {Array.from({ length: 12 }, (_, i) => <rect key={i} x="49" y="7.5" width="2" height="4" fill="#ff1f1f" transform={`rotate(${i * 30} 50 50)`} />)}
          </g></g>
        </svg>
        {/* Extrusion: dark red slices give the crest real thickness */}
        {depth.map((d) => (
          <svg key={d} viewBox="0 0 100 100" aria-hidden="true" style={layer(-d * 1.4)}>
            <path d={CREST} fill={d === depth.length ? "#200000" : `rgb(${150 - d * 15},0,0)`} />
          </svg>
        ))}
        {/* Front face */}
        <svg viewBox="0 0 100 100" aria-hidden="true" className="owner-rank overflow-visible" style={layer(0)}>
          <defs>
            <radialGradient id={id + "o"} cx="0.35" cy="0.25" r="0.85">
              <stop offset="0" stopColor="#4a4a4a" /><stop offset="0.4" stopColor="#141414" /><stop offset="1" stopColor="#000" />
            </radialGradient>
            <linearGradient id={id + "r"} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ff5c5c" /><stop offset="0.5" stopColor="#8b0000" /><stop offset="1" stopColor="#ff1a1a" />
            </linearGradient>
            <linearGradient id={id + "s"} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset="0.5" stopColor="#fff" stopOpacity="0.35" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <clipPath id={id + "k"}><path d={CREST} /></clipPath>
          </defs>
          <path d={CREST} fill={`url(#${id}o)`} stroke={`url(#${id}r)`} strokeWidth="2.6" strokeLinejoin="miter" />
          <path d={CREST} fill="none" stroke="#ff4040" strokeWidth="1.3" strokeDasharray="14 120" className="owner-rank-trace" />
          <path d="M50 18 L50 82 M24 50 L76 50 M30 30 L70 70 M70 30 L30 70" stroke="#ff2020" strokeOpacity="0.18" strokeWidth="0.8" />
          <g clipPath={`url(#${id}k)`}><rect className="rank-sweep" x="-40" y="0" width="30" height="100" fill={`url(#${id}s)`} /></g>
        </svg>
        {/* Crown floats in front of the crest */}
        <svg viewBox="0 0 100 100" aria-hidden="true" className="owner-rank overflow-visible" style={layer(9)}>
          <g className="owner-rank-in-crown">
            <path d="M36 26 L32 12 L42 22 L50 8 L58 22 L68 12 L64 26 Z" fill="#0a0a0a" stroke="#ff2a2a" strokeWidth="1.4" strokeLinejoin="miter" />
            <circle cx="50" cy="14" r="1.9" fill="#ff3b3b" className="owner-rank-blink" />
          </g>
        </svg>
        {/* ∞ core, furthest forward */}
        <svg viewBox="0 0 100 100" aria-hidden="true" className="owner-rank overflow-visible" style={layer(16)}>
          <defs>
            <radialGradient id={id + "c"} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#fff" /><stop offset="0.25" stopColor="#ff3b3b" /><stop offset="1" stopColor="#7f0000" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle className="owner-rank-core" cx="50" cy="54" r="17" fill={`url(#${id}c)`} />
          <path d="M50 54 C46 48 38 48 38 54 C38 60 46 60 50 54 C54 48 62 48 62 54 C62 60 54 60 50 54 Z"
            fill="none" stroke="#fff" strokeWidth="2.8" strokeLinejoin="round" pathLength={100} className="owner-rank-inf" />
          <circle className="owner-rank-flash" cx="50" cy="54" r="30" fill={`url(#${id}c)`} />
        </svg>
        {/* Embers + shockwave in front */}
        <svg viewBox="0 0 100 100" aria-hidden="true" className="owner-rank overflow-visible" style={layer(24)}>
          {[[30, 0], [44, 0.7], [58, 1.3], [70, 0.4], [38, 1.8], [64, 2.2]].map(([x, d], i) => (
            <circle key={i} cx={x} cy="92" r={i % 2 ? 1.1 : 1.5} fill={i % 3 ? "#ff5a1f" : "#ff2020"} className="owner-rank-ember" style={{ animationDelay: `${d}s` }} />
          ))}
          <circle className="owner-rank-shock" cx="50" cy="50" r="30" fill="none" stroke="#ff2a2a" strokeWidth="3" />
        </svg>
      </span>
    </span>
  );
}
