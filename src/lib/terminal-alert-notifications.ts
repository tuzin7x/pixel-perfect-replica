/** Notification gate for the existing wallet-movement algorithm (read-only policy).
 * No prediction, copytrade recommendation, or change to stored anomaly scores.
 */
export const TERMINAL_NOTICE_POLICY = "wallet-notice-v1";
export const TERMINAL_NOTICE_MIN_USD = 1_000;
export const TERMINAL_NOTICE_WINDOW_MS = 15 * 60_000;

export type StoredMovementAlert = {
  id: string;
  condition_id: string;
  wallet_id: string | null;
  score: number;
  detected_at: string;
  details: unknown;
};

export type QualifiedNotice = {
  id: string;
  conditionId: string;
  walletId: string;
  score: number;
  kind: "large-buy" | "large-sell" | "accumulated-entry" | "side-switch" | "burst";
  movementUsd: number;
  latestTradeAt: string;
  detail: string;
};

/** Conservative gates prevent a single small or partial observation from
 * producing a high-priority alert. Scores are NOT win probabilities. */
const minScore: Record<QualifiedNotice["kind"], number> = {
  "large-buy": 85,
  "large-sell": 85,
  "accumulated-entry": 75,
  "side-switch": 60,
  burst: 70,
};
const labels: Record<QualifiedNotice["kind"], string> = {
  "large-buy": "Compra grande",
  "large-sell": "Venda grande",
  "accumulated-entry": "Entrada acumulada",
  "side-switch": "Troca de lado",
  burst: "Rajada de operações",
};
const validDate = (value: unknown): number | null => {
  const date = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(date) ? date : null;
};

/** Deterministic decision based exclusively on already persisted, verifiable
 * event facts. Never infers wallet account age, intent, odds or profitability. */
export function qualifyTerminalNotice(
  alert: StoredMovementAlert,
  now: number,
): QualifiedNotice | null {
  if (!Number.isFinite(now) || now <= 0) return null;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(alert.id) ||
      !/^0x[0-9a-f]{64}$/i.test(alert.condition_id) || !alert.wallet_id ||
      !Number.isFinite(alert.score) || alert.score < 0 || alert.score > 100) return null;
  const details = alert.details;
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const d = details as Record<string, unknown>;
  const kind = d.movementKind;
  if (typeof kind !== "string" || !Object.prototype.hasOwnProperty.call(minScore, kind)) return null;
  const movementKind = kind as QualifiedNotice["kind"];
  const volume = d.movementUsd;
  const txCount = d.transactionCount;
  const tradeCount = d.tradeCount;
  if (d.scoreVersion !== "wallet-movement-v2" ||
      !Number.isFinite(volume) || (volume as number) < TERMINAL_NOTICE_MIN_USD ||
      !Number.isFinite(txCount) || (txCount as number) < 1 ||
      !Number.isFinite(tradeCount) || (tradeCount as number) < 1 ||
      d.providerPageTruncated !== false ||
      (d.evidenceScope !== "current_provider_window" &&
       d.evidenceScope !== "observed_persisted_five_minute_window") ||
      alert.score < minScore[movementKind]) return null;
  if (movementKind === "burst" && (txCount as number) < 3) return null;
  if (movementKind === "side-switch" && (txCount as number) < 2) return null;

  const detected = validDate(alert.detected_at);
  const lastTrade = validDate(d.lastTradeAt);
  // Event-time check: stale replay/backfill is not a fresh trading alert.
  if (detected === null || lastTrade === null ||
      detected > now + 60_000 || now - detected > TERMINAL_NOTICE_WINDOW_MS ||
      lastTrade > now + 60_000 || now - lastTrade > TERMINAL_NOTICE_WINDOW_MS) return null;
  const conditionId = alert.condition_id.toLowerCase();
  return {
    id: alert.id.toLowerCase(),
    conditionId,
    walletId: alert.wallet_id,
    score: alert.score,
    kind: movementKind,
    movementUsd: volume as number,
    latestTradeAt: new Date(lastTrade).toISOString(),
    detail: labels[movementKind],
  };
}

export function terminalWalletNotification(
  notice: QualifiedNotice,
  wallet: { address: string; alias: string | null },
  matchName: string,
) {
  const name = wallet.alias?.trim() || (
    /^0x[0-9a-f]{40}$/i.test(wallet.address)
      ? `${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)}`
      : "Carteira monitorada"
  );
  const money = new Intl.NumberFormat("pt-BR", {
    style: "currency", currency: "USD", maximumFractionDigits: 0,
  }).format(notice.movementUsd);
  return {
    kind: "system" as const,
    title: `Movimentação atípica · ${matchName}`.slice(0, 120),
    body: `${notice.detail}: ${money} observados. ${name}. Score ${notice.score}/100 (intensidade, não chance de vitória). Confira o recorte antes de agir.`.slice(0, 400),
    link: "/pro-terminal/anomaly",
    dedupe_key: `terminal:${TERMINAL_NOTICE_POLICY}:${notice.id}`,
  };
}
