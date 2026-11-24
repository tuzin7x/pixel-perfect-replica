/**
 * Prediction Arena — versioned, pure rules (tested). No XP is awarded in this
 * version: every account starts at 0 XP / Bronze, and XP will only come from
 * pre-game picks settled with an official result in a future, separately
 * versioned ledger. Nothing here may be self-reported by the client.
 * The nickname lists mirror `guard_arena_profile()` (migration 0012); the DB
 * trigger is the enforcement point, these give instant feedback.
 */
export const ARENA_RULES_VERSION = "arena-ranks-v1";

export type RankId =
  | "bronze"
  | "prata"
  | "ouro"
  | "platina"
  | "diamante"
  | "esmeralda"
  | "mestre"
  | "grao-mestre"
  | "lendario"
  | "global-elite";

export type RankDef = { id: RankId; name: string; minXp: number; tier: number };

/** Provisional thresholds (v1). Will only be applied once XP exists. */
export const RANKS: readonly RankDef[] = [
  { id: "bronze", name: "Bronze", minXp: 0, tier: 1 },
  { id: "prata", name: "Prata", minXp: 100, tier: 2 },
  { id: "ouro", name: "Ouro", minXp: 250, tier: 3 },
  { id: "platina", name: "Platina", minXp: 500, tier: 4 },
  { id: "diamante", name: "Diamante", minXp: 900, tier: 5 },
  { id: "esmeralda", name: "Esmeralda", minXp: 1400, tier: 6 },
  { id: "mestre", name: "Mestre", minXp: 2100, tier: 7 },
  { id: "grao-mestre", name: "Grão-Mestre", minXp: 3000, tier: 8 },
  { id: "lendario", name: "Lendário", minXp: 4200, tier: 9 },
  { id: "global-elite", name: "Global Elite", minXp: 6000, tier: 10 },
];

/** XP policy (arena-xp-v1, see progression.ts). */
export const XP_POLICY = {
  active: true,
  source:
    "XP só de palpites pré-jogo liquidados pelo placar oficial: acerto vale 20 × odd (odd maior, mais XP), erro vale 5 XP. Jogo sem odd na Polymarket não aceita palpite; com o jogo ao vivo vale a odd do momento do registro.",
  voidsAndPending: "Anulados e pendentes valem 0 XP. Sem rank até o primeiro palpite liquidado.",
  antiAbuse:
    "Um palpite por partida, sem edição, até 5 min antes do início; máximo de 60 por dia; odd gravada pelo servidor.",
} as const;

/** Rank for an XP total. Invalid / negative XP falls back to Bronze (0). */
export function rankForXp(xp: number): { rank: RankDef; next: RankDef | null; progress: number } {
  const v = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let i = 0;
  for (let k = 0; k < RANKS.length; k++) if (v >= RANKS[k]!.minXp) i = k;
  const rank = RANKS[i]!;
  const next = RANKS[i + 1] ?? null;
  const progress = next ? (v - rank.minXp) / (next.minXp - rank.minXp) : 1;
  return { rank, next, progress: Math.max(0, Math.min(1, progress)) };
}

/** Starting state of every profile in v1 — transparent, never fictitious. */
export const STARTING_XP = 0;

export const AVATARS = [
  "mira",
  "alvo",
  "escudo",
  "chama",
  "raio",
  "coroa",
  "caveira",
  "bomba",
  "olho",
  "estrela",
  "gema",
  "foguete",
] as const;
export type AvatarId = (typeof AVATARS)[number];
export const AVATAR_LABEL: Record<AvatarId, string> = {
  mira: "Mira",
  alvo: "Alvo",
  escudo: "Escudo",
  chama: "Chama",
  raio: "Raio",
  coroa: "Coroa",
  caveira: "Caveira",
  bomba: "Bomba",
  olho: "Olho",
  estrela: "Estrela",
  gema: "Gema",
  foguete: "Foguete",
};

export const RESERVED_NICKNAMES = [
  "admin",
  "administrador",
  "moderador",
  "moderator",
  "mod",
  "suporte",
  "support",
  "staff",
  "oficial",
  "official",
  "cs2intel",
  "cs2intelligence",
  "lovable",
  "sistema",
  "system",
  "root",
  "bot",
  "puta",
  "fdp",
] as const;
export const OFFENSIVE_FRAGMENTS = [
  "caralho",
  "porra",
  "merda",
  "buceta",
  "viado",
  "nazi",
  "hitler",
  "nigger",
  "retard",
] as const;
/** Owner 2026-11-24: names change at any time (migration 0202 removed the database wait). */
export const NICKNAME_COOLDOWN_DAYS = 0;

export type NicknameCheck = { ok: true; value: string } | { ok: false; reason: string };

export function validateNickname(raw: string): NicknameCheck {
  const value = raw.trim();
  if (value.length < 3) return { ok: false, reason: "Use pelo menos 3 caracteres." };
  if (value.length > 20) return { ok: false, reason: "Use no máximo 20 caracteres." };
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,19}$/.test(value))
    return {
      ok: false,
      reason: "Use letras sem acento, números, _ . ou -, começando por letra ou número.",
    };
  const bare = value.toLowerCase().replace(/[_.-]/g, "");
  if (
    (RESERVED_NICKNAMES as readonly string[]).includes(bare) ||
    bare.startsWith("admin") ||
    bare.startsWith("cs2intel")
  )
    return { ok: false, reason: "Este apelido é reservado." };
  if (OFFENSIVE_FRAGMENTS.some((w) => bare.includes(w)))
    return { ok: false, reason: "Este apelido não é permitido." };
  return { ok: true, value };
}

/** Maps DB errors from the guard trigger / unique index to pt-BR messages. */
export function arenaErrorMessage(
  e: { code?: string | null; message?: string | null } | null | undefined,
): string {
  const m = e?.message ?? "";
  if (e?.code === "23505") return "Este apelido já está em uso.";
  if (m.includes("arena_nickname_cooldown"))
    return "O apelido não pôde ser trocado agora; tente de novo.";
  if (m.includes("arena_nickname_blocked")) return "Este apelido não é permitido.";
  if (m.includes("arena_nickname_format")) return "Formato de apelido inválido.";
  if (m.includes("arena_avatar_known")) return "Avatar desconhecido.";
  return "Não foi possível salvar o perfil.";
}
