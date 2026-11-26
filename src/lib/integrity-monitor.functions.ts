import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/approved-auth";
import { validateTerminalMatch } from "./pro-terminal-contracts";

/** Monitor de integridade (p14): leitura do quadro de partidas. Admin only, like the rest of the Pro Terminal. */
export const getIntegrityBoard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readIntegrityBoardCached } = await import("./integrity-monitor.server");
    return readIntegrityBoardCached(supabaseAdmin);
  });

/** Relatório passo a passo de uma partida, recalculado só com o que era conhecido em cada verificação. */
export const getIntegrityReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readIntegrityReport } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`integrity-report-v1:${data}`, { ttlMs: 20000, staleMs: 300000 }, () => readIntegrityReport(supabaseAdmin, data));
  });

/** Fluxo do dinheiro de uma partida: para qual lado e mapa foi, o que mudou em 1/5/15 min e quem acompanhou. */
export const getMoneyFlow = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readMoneyFlow } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`integrity-flow-v1:${data}`, { ttlMs: 4000, staleMs: 30000 }, () => readMoneyFlow(supabaseAdmin, data));
  });

/** Validação do monitor: resultados oficiais por faixa de suspeita e placar das entradas simuladas. */
export const getMonitorValidation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readMonitorValidation } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached("integrity-validation-v1", { ttlMs: 5 * 60_000, staleMs: 60 * 60_000 }, () => readMonitorValidation(supabaseAdmin));
  });

/** Quem está apostando numa partida. */
export const getMatchBettors = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readMatchBettors } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`integrity-bettors-v1:${data}`, { ttlMs: 5000, staleMs: 60_000 }, () => readMatchBettors(supabaseAdmin, data));
  });

/** Mercados do jogo: dinheiro e % de carteiras por lado e maiores holders, em cada mercado (dona 2026-11-23). */
export const getMatchMarkets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readMatchMarkets } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`integrity-markets-v2:${data}`, { ttlMs: 4000, staleMs: 60_000 }, () => readMatchMarkets(supabaseAdmin, data));
  });

/** Validação do índice de fix: nível máximo de cada partida encerrada x resultado oficial (dona 2026-11-23). */
export const getFixValidation = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readFixValidation } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached("fix-validation-v1", { ttlMs: 10 * 60_000, staleMs: 60 * 60_000 }, () => readFixValidation(supabaseAdmin));
  });

/** Carteiras para seguir: carteiras elite vistas em CS2 e suas entradas (dona 2026-11-23). */
export const getEliteWallets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readEliteWallets } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached("elite-ranking-v2", { ttlMs: 15_000, staleMs: 120_000 }, () => readEliteWallets(supabaseAdmin));
  });

/** Simulação "seguir o índice de fix" (dona 2026-11-23). */
export const getFixPaper = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readFixPaper } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached("fix-paper-v1", { ttlMs: 60_000, staleMs: 600_000 }, () => readFixPaper(supabaseAdmin));
  });

/** Histórico de suspeita de uma carteira: cada partida em que foi suspeita (dona 2026-11-24). */
export const getWalletSuspicionHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { address: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(i?.address ?? "")) throw new Error("Carteira inválida.");
    return { address: i.address.toLowerCase() };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readWalletSuspicionHistory } = await import("./integrity-monitor.server");
    return readWalletSuspicionHistory(supabaseAdmin, data.address);
  });

/** Feed ao vivo de operações de US$ 20+ (um jogo ou todos os jogos ao vivo/próximos), dona 2026-11-23. */
// Speed (owner 2026-11-25): bettors, markets and the trades feed are kept in the shared cache across servers and served
// at once (stale-while-revalidate, recomputed in the background); new fills still reach the screen by Realtime.
export const getLiveTrades = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { matchId?: string | null; full?: boolean }) => {
    const id = i?.matchId ?? null;
    if (id !== null && !/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Partida inválida.");
    return { matchId: id, full: i?.full === true };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readLiveTrades } = await import("./live-trades.server");
    const { sharedCached } = await import("./shared-cache.server");
    // Memory only, 1,5 s: absorbs a burst of viewers refreshing on the same insert without delaying the feed.
    return sharedCached(`live-trades-v4:${data.matchId ?? "all"}${data.full ? ":full" : ""}`, { ttlMs: 1500, staleMs: 60_000 }, () => readLiveTrades(supabaseAdmin, data.matchId, Date.now(), data.full));
  });

/** Marcar ou desmarcar uma carteira como suspeita (gera avisos quando ela entrar ou sair de um jogo). */
export const markSuspiciousWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((i: { address: string; on: boolean; note?: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(i?.address ?? "") || typeof i.on !== "boolean") throw new Error("Pedido inválido.");
    return { address: i.address.toLowerCase(), on: i.on, note: String(i.note ?? "").slice(0, 300) };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { setSuspiciousWallet } = await import("./integrity-monitor.server");
    return setSuspiciousWallet(supabaseAdmin, context.userId, data.address, data.on, data.note);
  });

/** Is this wallet marked as suspicious? */
export const getSuspiciousWallet = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { address: string }) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(i?.address ?? "")) throw new Error("Endereço inválido.");
    return i.address.toLowerCase();
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await (supabaseAdmin as any).from("suspicious_wallets").select("address,note,created_at").eq("address", data).maybeSingle();
    return { marked: !!row, note: row?.note ?? null };
  });

/** Fixers decision card for one match. */
export const getMatchDecision = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readMatchDecision } = await import("./integrity-monitor.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`integrity-decision-v1:${data}`, { ttlMs: 5000, staleMs: 60000 }, () => readMatchDecision(supabaseAdmin, data));
  });

/** Relatório final de uma partida encerrada (dona 2026-11-24); null enquanto o jogo não acabou. */
export const getFinalReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readFinalReports } = await import("./final-report.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`final-report-v1:${data}`, { ttlMs: 30_000, staleMs: 120_000, memoryOnly: true }, async () => {
      const [r] = await readFinalReports(supabaseAdmin, Date.now(), { matchIds: [data] });
      return r ? { ...r.report, at: r.at } : null;
    });
  });

/** Player form from FACEIT (owner 2026-11-24, in test): each player's normal and the map lines against it. */
export const getPlayerForm = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(validateTerminalMatch)
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readPlayerForm } = await import("./player-form.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`player-form-v1:${data}`, { ttlMs: 90_000, staleMs: 10 * 60_000 }, () => readPlayerForm(supabaseAdmin, data));
  });

/**
 * Relatório do dia (dona 2026-11-25): jogos encerrados de um dia local, com o que o 7x viu antes do resultado.
 * O navegador manda o começo e o fim do dia no fuso do perfil; dias passados ficam 1 h em cache, o dia de hoje 2 min.
 */
export const getDailyReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { fromMs: number; toMs: number }) => {
    const fromMs = Number(i?.fromMs), toMs = Number(i?.toMs);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs || toMs - fromMs > 26 * 3_600_000) throw new Error("Dia inválido.");
    return { fromMs, toMs };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readDailyReport } = await import("./daily-report.server");
    const { sharedCached } = await import("./shared-cache.server");
    const past = data.toMs < Date.now() - 6 * 3_600_000;
    return sharedCached(`daily-report-v5:${data.fromMs}:${data.toMs}`, { ttlMs: past ? 3_600_000 : 120_000, staleMs: past ? 24 * 3_600_000 : 600_000 },
      () => readDailyReport(supabaseAdmin, data.fromMs, data.toMs));
  });

/** GRID live score of the series via Polymarket (owner 2026-11-25): null when this event has no GRID coverage. */
export const getGridLive = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { eventId: string }) => {
    const id = String(i?.eventId ?? "");
    if (!/^\d{1,12}$/.test(id)) throw new Error("Evento inválido.");
    return { eventId: id };
  })
  .handler(async ({ data }) => {
    const { gridSeriesIdOf, gridSeriesState } = await import("./grid-live.server");
    const seriesId = await gridSeriesIdOf(data.eventId);
    if (!seriesId) return { seriesId: null, state: null, at: Date.now() };
    return { seriesId, state: await gridSeriesState(seriesId), at: Date.now() };
  });

/**
 * Money by phase and the odds line of one match (owner 2026-11-25, Resultados): 6 h before the alert, alert → start,
 * live; the alert is the bot pick (fix-bot-v1) or the first "Suspeita alta", otherwise the start is the anchor.
 */
export const getMatchPhases = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { matchId: string }) => {
    const id = String(i?.matchId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Partida inválida.");
    return { matchId: id };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`match-phases-v2:${data.matchId}`, { ttlMs: 5 * 60_000, staleMs: 3_600_000 }, async () => {
      const { FIX_BOT, matchPhases, oddsLine, seriesPriceAt } = await import("./engine/fix-bot");
      const { FIX_MODEL_VERSION } = await import("./engine/fix-score");
      const { loadIntegrityInput } = await import("./integrity-monitor.server");
      const now = Date.now();
      const [bot, alta, match] = await Promise.all([
        db.from("fix_paper_entries").select("entered_at,side,price").eq("match_id", data.matchId).eq("version", FIX_BOT.version).limit(1),
        db.from("fix_snapshots").select("as_of").eq("match_id", data.matchId).eq("model_version", FIX_MODEL_VERSION).eq("level", "alta").order("as_of", { ascending: true }).limit(1),
        db.from("matches").select("status,updated_at").eq("id", data.matchId).maybeSingle(),
      ]);
      const alertMs = bot.data?.[0] ? Date.parse(bot.data[0].entered_at) : alta.data?.[0] ? Date.parse(alta.data[0].as_of) : null;
      const loaded = await loadIntegrityInput(db, data.matchId, now);
      if (!loaded) return null;
      const endMs = match.data?.status === "finished" ? Math.min(now, Date.parse(match.data.updated_at)) : now;
      const input = loaded.input;
      return {
        teamA: input.teamA, teamB: input.teamB, kickoffMs: input.kickoffMs, alertMs, endMs,
        phases: matchPhases(input, alertMs, endMs), line: oddsLine(input, endMs, Math.min(alertMs ?? input.kickoffMs, input.kickoffMs) - 8 * 3_600_000),
        priceA: { before: alertMs ? seriesPriceAt(input, "A", alertMs - 6 * 3_600_000) : null, alert: alertMs ? seriesPriceAt(input, "A", alertMs) : null, start: seriesPriceAt(input, "A", input.kickoffMs) },
      };
    });
  });

/** Price candles of team A and money-by-hour heat map of one match (owner 2026-11-26), Fixers only. Cached 60 s. */
export const getMatchChart = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { matchId: string }) => {
    const id = String(i?.matchId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Partida inválida.");
    return { matchId: id };
  })
  .handler(async ({ context, data }) => {
    const { assertTerminalAdmin } = await import("./pro-terminal-admin.server");
    await assertTerminalAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sharedCached } = await import("./shared-cache.server");
    return sharedCached(`match-chart-v1:${data.matchId}`, { ttlMs: 60_000, staleMs: 10 * 60_000 }, async () => {
      const { loadIntegrityInput } = await import("./integrity-monitor.server");
      const { candlesFrom, moneyHeat } = await import("./engine/market-candles");
      const now = Date.now();
      const loaded = await loadIntegrityInput(supabaseAdmin as any, data.matchId, now);
      if (!loaded) return null;
      const input = loaded.input;
      const series = input.markets.find((m) => m.kind === "series" && m.outcomeSide.includes("A"));
      if (!series) return { candles: [], bucketMin: 0, heat: moneyHeat([], now) };
      const fills = input.trades.filter((t) => t.conditionId === series.conditionId).map((t) => ({
        ts: t.ts, price: series.outcomeSide[t.outcomeIndex === 1 ? 1 : 0] === "A" ? t.price : 1 - t.price, usd: t.size * t.price,
      }));
      const all = input.trades.map((t) => ({ ts: t.ts, price: t.price, usd: t.size * t.price }));
      return { ...candlesFrom(fills, 48), heat: moneyHeat(all, now, -180, 6) };
    });
  });

/** Live chat of the bot on one match (owner 2026-11-25), for every approved account. */
export const getBotChat = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((i: { matchId: string }) => {
    const id = String(i?.matchId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Partida inválida.");
    return { matchId: id };
  })
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { readBotChat } = await import("./bot-brain.server");
    return readBotChat(supabaseAdmin as any, data.matchId);
  });
