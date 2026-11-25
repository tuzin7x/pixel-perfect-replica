/**
 * Telegram bot menu (owner 2026-11-24: "/start aparece um menu daora, qual alerta ele quer receber"). Pure: which
 * alert categories reach Telegram, how important they must be, and a pause. The bot answers only the owner's chat.
 */
export type TgCategory = "fix" | "palpites" | "relatorio" | "carteiras" | "entradas" | "ordens" | "sistema" | "contas";
export type TgLevel = 1 | 2 | 3;
export interface TgPrefs { cats: Record<TgCategory, boolean>; level: TgLevel; muteUntil: number }

export const TG_CATEGORIES: { key: TgCategory; label: string }[] = [
  { key: "fix", label: "🚨 Suspeita de fix" },
  { key: "palpites", label: "🎯 Palpites do bot" },
  { key: "relatorio", label: "📋 Relatório final" },
  { key: "carteiras", label: "💰 Carteiras suspeitas/elite" },
  { key: "entradas", label: "🧪 Entradas simuladas" },
  { key: "ordens", label: "🧾 Minhas ordens reais" },
  { key: "sistema", label: "⚙️ Coletor e sistema" },
  { key: "contas", label: "👤 Contas novas" },
];
export const TG_LEVEL_LABEL: Record<TgLevel, string> = { 1: "Só urgentes", 2: "Urgentes + importantes", 3: "Tudo" };

export const DEFAULT_TG_PREFS: TgPrefs = {
  cats: { fix: true, palpites: true, relatorio: true, carteiras: true, entradas: false, ordens: true, sistema: true, contas: true },
  level: 2, muteUntil: 0,
};

export function sanitizePrefs(raw: unknown): TgPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<TgPrefs>;
  const cats = { ...DEFAULT_TG_PREFS.cats };
  for (const c of TG_CATEGORIES) if (typeof (r.cats as any)?.[c.key] === "boolean") cats[c.key] = (r.cats as any)[c.key];
  const level = r.level === 1 || r.level === 2 || r.level === 3 ? r.level : DEFAULT_TG_PREFS.level;
  const muteUntil = typeof r.muteUntil === "number" && Number.isFinite(r.muteUntil) ? r.muteUntil : 0;
  return { cats, level, muteUntil };
}

/** Category of one site alert (kind + key prefix of `alerts.server.ts`). */
export function categoryOf(a: { kind: string; key: string }): TgCategory {
  if (a.key.startsWith("aprovacao:")) return "contas";
  if (a.key.startsWith("palpite:")) return "palpites";
  switch (a.kind) {
    case "suspeita": return "fix";
    case "relatorio": return "relatorio";
    case "carteira": return "carteiras";
    case "entrada": return "entradas";
    case "copytrade": return "ordens";
    default: return "sistema";
  }
}

export function wants(p: TgPrefs, a: { kind: string; key: string; priority: number }, now: number): boolean {
  return now >= p.muteUntil && a.priority <= p.level && p.cats[categoryOf(a)];
}

const fmtUntil = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export function menuText(p: TgPrefs, now: number): string {
  const on = TG_CATEGORIES.filter((c) => p.cats[c.key]).length;
  return [
    "⚡ *7x Intelligence* — central de avisos",
    "",
    `Recebendo: *${on} de ${TG_CATEGORIES.length}* tipos · nível *${TG_LEVEL_LABEL[p.level]}*`,
    p.muteUntil > now ? `🔕 Pausado até ${fmtUntil(p.muteUntil)} (horário de Brasília)` : "🔔 Avisos ligados",
    "",
    "Toque para ligar ou desligar cada tipo:",
  ].join("\n");
}

export type InlineButton = { text: string; callback_data: string };
export function menuKeyboard(p: TgPrefs, now: number): InlineButton[][] {
  const rows: InlineButton[][] = [];
  for (let i = 0; i < TG_CATEGORIES.length; i += 2) {
    rows.push(TG_CATEGORIES.slice(i, i + 2).map((c) => ({ text: `${p.cats[c.key] ? "✅" : "⬜"} ${c.label}`, callback_data: `t:${c.key}` })));
  }
  rows.push(([1, 2, 3] as TgLevel[]).map((l) => ({ text: `${p.level === l ? "● " : ""}${TG_LEVEL_LABEL[l]}`, callback_data: `l:${l}` })));
  rows.push(p.muteUntil > now
    ? [{ text: "🔔 Voltar a receber agora", callback_data: "m:0" }]
    : [{ text: "🔕 Pausar 1 h", callback_data: "m:60" }, { text: "🔕 Pausar 8 h", callback_data: "m:480" }]);
  rows.push([{ text: "📊 Status agora", callback_data: "s" }, { text: "🔄 Atualizar", callback_data: "r" }]);
  return rows;
}

/** One button press -> new preferences (null = not a preference button). */
export function applyCallback(p: TgPrefs, data: string, now: number): TgPrefs | null {
  const [k, v] = data.split(":");
  if (k === "t" && TG_CATEGORIES.some((c) => c.key === v)) return { ...p, cats: { ...p.cats, [v as TgCategory]: !p.cats[v as TgCategory] } };
  if (k === "l" && (v === "1" || v === "2" || v === "3")) return { ...p, level: Number(v) as TgLevel };
  if (k === "m" && /^\d{1,4}$/.test(v ?? "")) { const min = Number(v); return { ...p, muteUntil: min > 0 ? now + min * 60_000 : 0 }; }
  return null;
}
