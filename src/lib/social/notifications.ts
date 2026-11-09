/**
 * In-app notifications: pure builders (server code writes rows with the
 * service role; the owner can only read them and mark them read).
 */
export type NotificationKind = "arena_won" | "arena_lost" | "arena_void" | "rank_up" | "community" | "system";
export type NotificationDraft = {
  user_id: string; kind: NotificationKind; title: string; body: string; link: string | null; dedupe_key: string;
};
export type NotificationRow = {
  id: string; kind: NotificationKind; title: string; body: string; link: string | null;
  createdAt: string; readAt: string | null;
};

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** One notification per settled Arena pick (dedupe by pick id). */
export function arenaSettledNotification(p: {
  pickId: string; userId: string; outcome: "won" | "lost" | "void";
  pickedName: string | null; opponentName: string | null;
}): NotificationDraft {
  const team = p.pickedName ?? "seu time";
  const vs = p.opponentName ? ` contra ${p.opponentName}` : "";
  const map = {
    won: { kind: "arena_won" as const, title: "Seu palpite acertou!", body: `${team} venceu${vs}. Seus Coins e XP já foram creditados.` },
    lost: { kind: "arena_lost" as const, title: "Palpite não deu certo", body: `${team} perdeu${vs}. Você ainda ganhou XP de participação.` },
    void: { kind: "arena_void" as const, title: "Palpite anulado", body: `A partida de ${team}${vs} foi cancelada ou alterada. Seus Coins foram devolvidos.` },
  }[p.outcome];
  return { user_id: p.userId, kind: map.kind, title: map.title, body: clip(map.body, 400), link: "/meus-palpites",
    dedupe_key: "arena:" + p.pickId };
}

/** A missing table (migration not applied yet) must never break settlement. */
export const missingRelation = (e: unknown) => {
  const x = e as { code?: string; message?: string } | null;
  return !!x && (x.code === "42P01" || x.code === "PGRST205" || /does not exist|could not find the table/i.test(String(x.message ?? "")));
};

export function unreadCount(rows: readonly Pick<NotificationRow, "readAt">[]): number {
  return rows.filter((r) => r.readAt === null).length;
}

/** The ONE unread label shown by the bell and the side menu (designer v1: they showed "9+" and
 * "14" for the same count). Exact up to 99, then "99+". */
export function unreadBadgeLabel(n: number): string {
  return n > 99 ? "99+" : String(Math.max(0, Math.floor(n)));
}
