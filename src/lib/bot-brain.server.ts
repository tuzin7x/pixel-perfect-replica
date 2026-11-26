/**
 * Runs the bot's live reasoning (bot-brain-v1, owner 2026-11-25) every minute from the collection job: for each linked
 * match that is live, starts within 3 h or has a pick still open, reads what the 7x already stores (latest fix index,
 * fills, the bot's pick and moves, its day) plus the Polymarket live score and price, writes the new chat messages
 * (`bot_chat`, append-only, one per key) and, at most, one reinforcement and one sale (`bot_moves`). The calls go to
 * Telegram too. Paper only: never a real order.
 */
type Db = any;
type Side = "A" | "B";

export async function runBotBrain(db: Db, now = Date.now()): Promise<{ matches: number; messages: number; moves: number }> {
  const { BRAIN, think, decideMove, stateLabel, moveText } = await import("./engine/bot-brain");
  const { FIX_BOT, moneyBetween, seriesPriceAt, switchCounts, botProfit } = await import("./engine/fix-bot");
  const { fixFeeUsd } = await import("./engine/fix-paper");
  const { FIX_MODEL_VERSION } = await import("./engine/fix-score");
  const { listIntegrityMatches, loadIntegrityInput } = await import("./integrity-monitor.server");
  const { marketInfo, liveState, tgSendText, priceOf } = await import("./chart-jobs.server");
  const { readBotPicks } = await import("./daily-report.server");
  const out = { matches: 0, messages: 0, moves: 0 };
  // Matches with an open pick that already finished (last 12 h) still get their closing message ("ACABOU…").
  const { data: openPicks } = await db.from("fix_paper_entries").select("match_id").eq("version", FIX_BOT.version).gte("entered_at", new Date(now - 12 * 3_600_000).toISOString()).limit(50);
  const pickIds = new Set((openPicks ?? []).map((x: any) => x.match_id as string));
  const { data: closedRows } = pickIds.size ? await db.from("bot_chat").select("match_id").eq("version", BRAIN.version).eq("key", "fim").in("match_id", [...pickIds]) : { data: [] };
  const closed = new Set((closedRows ?? []).map((x: any) => x.match_id as string));
  // Finished matches with a pick still without its closing message (they are not in the live list).
  const pending = [...pickIds].filter((id) => !closed.has(id));
  if (pending.length) {
    // Closing line of a finished pick, straight from the pick and the official result (no heavy match read).
    const { data: fin } = await db.from("matches")
      .select("id,team1_id,team2_id,winner_team_id,team1_score,team2_score,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)")
      .in("id", pending).eq("status", "finished");
    for (const m of fin ?? []) {
      try { if (await closeFinished(m)) out.messages++; } catch (e) { console.warn(`bot brain close ${m.id}: ${e instanceof Error ? e.message : String(e)}`); }
    }
  }
  const all = await listIntegrityMatches(db, now);
  const rows: { matchId: string; status: string; kickoffMs: number }[] = all
    .filter((r) => r.status === "live" || (r.status !== "finished" && r.kickoffMs > now && r.kickoffMs - now <= 3 * 3_600_000))
    .sort((a, b) => Number(b.status === "live") - Number(a.status === "live") || a.kickoffMs - b.kickoffMs).slice(0, 8);
  if (!rows.length) return out;
  const BRT = 3 * 3_600_000;
  const dayStart = Math.floor((now - BRT) / 86_400_000) * 86_400_000 + BRT;
  const day = await readBotPicks(db, dayStart, now).then((r) => r.day).catch(() => ({ profit: 0 }));
  async function closeFinished(m: any): Promise<boolean> {
    const winner: Side | null = m.winner_team_id ? (m.winner_team_id === m.team1_id ? "A" : m.winner_team_id === m.team2_id ? "B" : null) : null;
    if (!winner) return false;
    const [{ data: pk }, { data: mv }] = await Promise.all([
      db.from("fix_paper_entries").select("side,team,price,stake_usd,fee_usd").eq("match_id", m.id).eq("version", FIX_BOT.version).maybeSingle(),
      db.from("bot_moves").select("kind,usd,price,shares,fee_usd,at").eq("match_id", m.id).eq("version", BRAIN.version),
    ]);
    if (!pk || (pk.side !== "A" && pk.side !== "B")) return false;
    const moves: { kind: string; usd: number; price: number; shares: number; feeUsd: number; at: number }[] = (mv ?? []).map((x: any) => ({ kind: String(x.kind), usd: Number(x.usd), price: Number(x.price), shares: Number(x.shares), feeUsd: Number(x.fee_usd) || 0, at: Date.parse(x.at) }));
    if (moves.some((x) => x.kind === "venda")) return false;
    const add = moves.find((x) => x.kind === "reforco");
    const shares = Number(pk.stake_usd) / Number(pk.price) + (add ? add.shares : 0);
    const cost = Number(pk.stake_usd) + (add ? add.usd : 0);
    const won = winner === pk.side;
    const name = winner === "A" ? m.team1?.name ?? "Time 1" : m.team2?.name ?? "Time 2";
    const sc = m.team1_score != null && m.team2_score != null ? ` ${m.team1_score}–${m.team2_score}` : "";
    const money = (x: number) => "US$ " + x.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // Same numbers as the Resultados card (fees included).
    const profit = botProfit({ side: pk.side, price: Number(pk.price), stakeUsd: Number(pk.stake_usd), feeUsd: Number(pk.fee_usd) || 0, winner, finished: true, moves: moves as any }) ?? (won ? shares - cost : -cost);
    const text = `ACABOU: ${name} venceu a série${sc}. Fechei a posição: ${won ? `recebi ${money(cost + profit)} pelos ${money(cost)} apostados, lucro de +${money(profit)}.` : `perdi os ${money(cost)} apostados.`}`;
    const { error, data } = await db.from("bot_chat").upsert([{ match_id: m.id, version: BRAIN.version, key: "fim", kind: "call", action: won ? "segurar" : "passar",
      text: text.slice(0, 700), state: `Encerrado${sc ? " ·" + sc : ""}`, price: null, at: new Date(now).toISOString() }], { onConflict: "match_id,version,key", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(error.message);
    return (data?.length ?? 0) > 0;
  }

  for (const row of rows) {
    // One match failing never stops the others.
    try { await brainOne(row); } catch (e) { console.warn(`bot brain ${row.matchId}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return out;

  async function brainOne(row: { matchId: string; status: string; kickoffMs: number }) {
    const loaded = await loadIntegrityInput(db, row.matchId, now).catch(() => null);
    if (!loaded) return;
    out.matches++;
    const input = loaded.input;
    const [snap, picks, movesRes, chatRes] = await Promise.all([
      db.from("fix_snapshots").select("score,level,side,reasons").eq("match_id", row.matchId).eq("model_version", FIX_MODEL_VERSION).order("as_of", { ascending: false }).limit(1),
      db.from("fix_paper_entries").select("version,side,team,price,stake_usd,fee_usd,entered_at,analysis").eq("match_id", row.matchId).in("version", [FIX_BOT.version, `${FIX_BOT.version}-observado`]).limit(2),
      db.from("bot_moves").select("kind,usd,price,shares,fee_usd,at").eq("match_id", row.matchId).eq("version", BRAIN.version),
      db.from("bot_chat").select("key").eq("match_id", row.matchId).eq("version", BRAIN.version),
    ]);
    const s = snap.data?.[0];
    const pk = (picks.data ?? []).find((x: any) => x.version === FIX_BOT.version) ?? (picks.data ?? [])[0] ?? null;
    const reasonText = (r: unknown) => (Array.isArray(r) ? r : []).map((x: any) => (typeof x === "string" ? x : String(x?.text ?? ""))).filter(Boolean);
    const series = input.markets.find((m) => m.kind === "series");
    const info = series ? await marketInfo(series.conditionId) : null;
    let live = await liveState(info?.eventId ?? null, input.teamA, input.teamB).catch(() => null);
    if (row.status === "finished" && !live?.finished) {
      // Official end without the GRID one: close from the official score.
      const { data: fm } = await db.from("matches").select("team1_score,team2_score").eq("id", row.matchId).maybeSingle();
      live = { started: true, finished: true, map: null, series: [Number(fm?.team1_score) || 0, Number(fm?.team2_score) || 0], maps: [] };
    }
    const moves = (movesRes.data ?? []).map((m: any) => ({ kind: m.kind, price: Number(m.price), usd: Number(m.usd), shares: Number(m.shares), feeUsd: Number(m.fee_usd) || 0, at: Date.parse(m.at) }));
    const pick = pk && (pk.side === "A" || pk.side === "B") ? {
      side: pk.side as Side, team: String(pk.team), price: Number(pk.price), stakeUsd: Number(pk.stake_usd), at: Date.parse(pk.entered_at),
      observed: pk.version !== FIX_BOT.version, blockedBy: (pk.analysis?.blockedBy ?? []) as string[], reasons: (pk.analysis?.reasons ?? []) as string[],
    } : null;
    const brain = {
      now, teamA: input.teamA, teamB: input.teamB, kickoffMs: input.kickoffMs, live,
      fix: s ? { score: Number(s.score), level: s.level, side: s.side === "A" || s.side === "B" ? s.side : null, reasons: reasonText(s.reasons) } : null,
      // Current Polymarket price of the series (Gamma, ~30 s), not the last fill, which can be stale.
      priceA: priceOf(info, input.teamA) ?? (() => { const b = priceOf(info, input.teamB); return b === null ? seriesPriceAt(input, "A", now) : 1 - b; })(),
      money: { pre: (() => { const w = moneyBetween(input, input.kickoffMs - 6 * 3_600_000, Math.min(now, input.kickoffMs)); return { A: w.A, B: w.B }; })(),
        live: (() => { const w = moneyBetween(input, input.kickoffMs, now + 1); return now > input.kickoffMs ? { A: w.A, B: w.B } : { A: 0, B: 0 }; })() },
      switchers: switchCounts(input, now),
      pick, moves, day: { profit: day.profit },
    };
    const state = stateLabel(brain);
    const done = new Set((chatRes.data ?? []).map((c: any) => c.key as string));
    // A move first (so its message is in the same run).
    const move = decideMove(brain);
    const fresh: { key: string; kind: string; action?: string | undefined; text: string; price?: number | null | undefined }[] = think(brain).filter((t) => !done.has(t.key));
    if (move && pick) {
      const shares = move.kind === "reforco" ? FIX_BOT.addUsd / move.price
        : pick.stakeUsd / pick.price + moves.filter((m: any) => m.kind === "reforco").reduce((a: number, m: any) => a + m.shares, 0);
      const usd = move.kind === "reforco" ? FIX_BOT.addUsd : shares * move.price;
      const fee = Math.round(fixFeeUsd(usd, move.price) * 10_000) / 10_000;
      const { error } = await db.from("bot_moves").insert({ match_id: row.matchId, version: BRAIN.version, kind: move.kind, side: pick.side, usd: Math.round(usd * 100) / 100,
        price: move.price, shares: Math.round(shares * 10_000) / 10_000, fee_usd: fee, reason: move.reason, at: new Date(now).toISOString() });
      if (!error) {
        out.moves++;
        const allMoves = [...moves, { kind: move.kind, usd, price: move.price, shares, feeUsd: fee, at: now }];
        const result = move.kind === "venda" ? botProfit({ side: pick.side, price: pick.price, stakeUsd: pick.stakeUsd, feeUsd: Number(pk.fee_usd) || 0, winner: null, finished: false, moves: allMoves as any }) : null;
        const text = moveText(move, pick.team, usd, result);
        fresh.push({ key: `acao:${move.kind}`, kind: "call", action: move.kind === "venda" ? "vender" : "reforcar", text, price: move.price });
        // The call goes to Telegram too (same filter as the bot picks).
        const token = process.env["TELEGRAM_BOT_TOKEN"]?.trim();
        if (token) {
          const { telegramChats } = await import("./telegram-bot.server");
          const markup = info ? JSON.stringify({ inline_keyboard: [[{ text: move.kind === "venda" ? `Vender ${pick.team}` : `🎯 Comprar ${pick.team}`, url: info.url }]] }) : null;
          for (const chat of await telegramChats(db)) await tgSendText(token, chat, `${move.kind === "venda" ? "🔻" : "➕"} ${input.teamA} x ${input.teamB} · ${state}\n${text}`, markup).catch(() => null);
        }
      }
    }
    if (!fresh.length) return;
    const sidePrice = brain.priceA === null ? null : pick ? (pick.side === "A" ? brain.priceA : 1 - brain.priceA) : brain.priceA;
    const { error, data } = await db.from("bot_chat").upsert(fresh.map((t, k) => ({
      match_id: row.matchId, version: BRAIN.version, key: t.key, kind: t.kind, action: t.action ?? null, text: t.text.slice(0, 700), state,
      price: t.price ?? (sidePrice && sidePrice > 0 && sidePrice < 1 ? Math.round(sidePrice * 1000) / 1000 : null), at: new Date(now + k).toISOString(),
    })), { onConflict: "match_id,version,key", ignoreDuplicates: true }).select("id");
    if (error) throw new Error(`bot_chat ${row.matchId}: ${error.message}`);
    out.messages += data?.length ?? 0;
  }
}

/** The chat of one match for the page (oldest first) and the bot's position. */
export async function readBotChat(db: Db, matchId: string) {
  const { BRAIN } = await import("./engine/bot-brain");
  const { FIX_BOT } = await import("./engine/fix-bot");
  const [chat, pick, moves, m] = await Promise.all([
    db.from("bot_chat").select("key,kind,action,text,state,price,at").eq("match_id", matchId).eq("version", BRAIN.version).order("at", { ascending: true }).limit(300),
    db.from("fix_paper_entries").select("version,side,team,price,stake_usd,fee_usd,entered_at").eq("match_id", matchId).in("version", [FIX_BOT.version, `${FIX_BOT.version}-observado`]).limit(2),
    db.from("bot_moves").select("kind,usd,price,shares,fee_usd,at").eq("match_id", matchId).eq("version", BRAIN.version),
    db.from("matches").select("status,team1:teams!matches_team1_id_fkey(name),team2:teams!matches_team2_id_fkey(name)").eq("id", matchId).maybeSingle(),
  ]);
  if (chat.error) throw new Error("bot_chat: " + chat.error.message);
  const p = (pick.data ?? []).find((x: any) => x.version === FIX_BOT.version) ?? null;
  return {
    match: m.data ? `${m.data.team1?.name ?? "?"} x ${m.data.team2?.name ?? "?"}` : "Partida", status: m.data?.status ?? null,
    messages: (await import("./engine/bot-brain")).finishedChat<{ key: string; kind: string; action: string | null; text: string; state: string | null; price: number | null; at: number }>((chat.data ?? []).map((c: any) => ({ key: c.key as string, kind: c.kind, action: c.action, text: c.text as string, state: c.state, price: c.price == null ? null : Number(c.price), at: Date.parse(c.at) })), m.data?.status === "finished"),
    position: p ? { side: p.side, team: p.team, price: Number(p.price), stakeUsd: Number(p.stake_usd),
      moves: (moves.data ?? []).map((x: any) => ({ kind: x.kind, usd: Number(x.usd), price: Number(x.price) })) } : null,
  };
}
