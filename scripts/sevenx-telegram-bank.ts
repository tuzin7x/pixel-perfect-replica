import { Database } from "bun:sqlite";
import type { Contract } from "../src/lib/engine/sevenx-markets.ts";

export const INITIAL_CENTS = 100_000;
export const STAKE_CENTS = 2_000;
export type SignalMode = "pre_match" | "live" | "fix";
export type CloseKind = "win" | "loss" | "sell" | "void";
export type Entry = {
  id: string; mode: SignalMode; fixture: string; market: string; pick: string;
  odds: number; link: string; evidence: string[]; recordedAt: number;
  entryPhase?: "pre_match" | "live";
  matchId?: string; conditionId?: string; teamSlot?: 1 | 2; quoteAt?: number;
  contract?: Contract; tokenId?: string;
};
export type Closure = { id: string; kind: CloseKind; netReturnCents: number; evidence: string[]; recordedAt: number; exitOdds?: number };
export type BankRow = {
  id: string; mode: SignalMode; fixture: string; market: string; pick: string;
  odds: number; link: string; entry_evidence: string; opened_at: number;
  state: "open" | CloseKind; returned_cents: number; closed_at: number | null; close_evidence: string | null;
  entry_phase: "pre_match" | "live" | null; match_id: string | null; condition_id: string | null;
  team_slot: 1 | 2 | null; quote_at: number | null; exit_odds: number | null;
  contract: string | null; token_id: string | null;
};
type Outbox = { id: string; bet_id: string; event: "entry" | CloseKind; cash_cents: number };
export const MODES = { pre_match: "PRÉ-MATCH", live: "AO VIVO", fix: "FIX" } as const;
const outcomeText = { open: "Aberta", win: "Vitória", loss: "Loss", sell: "Venda", void: "Anulada" } as const;

export const dollars = (cents: number) => new Intl.NumberFormat("pt-BR", {
  style: "currency", currency: "USD", currencyDisplay: "symbol",
}).format(cents / 100);
const time = (ms: number) => new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
}).format(ms);
const text = (value: unknown, max: number): value is string => typeof value === "string" && !!value.trim() && value.length <= max;
const stamp = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= Date.now();
const details = (value: unknown): value is string[] => Array.isArray(value) && value.length >= 1 &&
  value.length <= 12 && value.every(line => text(line, 240));
const validId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9_-]{1,36}$/i.test(value);
const condition = /^0x[0-9a-f]{64}$/i;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const validContract=(c:Contract|undefined)=>c!==undefined &&
  (c.kind==="series"||c.kind==="map"&&Number.isInteger(c.slot)&&c.slot>=1&&c.slot<=5||
    ["total","handicap"].includes(c.kind)&&"line" in c&&Number.isFinite(c.line)&&Math.abs(c.line)<=9.5&&Math.abs(c.line%1)===.5);
export function validEntry(row: Entry | null): row is Entry {
  return !!row && validId(row.id) && Object.hasOwn(MODES, row.mode) && text(row.fixture, 160) &&
    text(row.market, 80) && text(row.pick, 120) && typeof row.odds === "number" && row.odds > 1 && row.odds <= 1000 &&
    typeof row.link === "string" && /^https:\/\/polymarket\.com\/event\/[a-z0-9-]{1,180}$/i.test(row.link) &&
    details(row.evidence) && stamp(row.recordedAt) &&
    (row.entryPhase === undefined ? row.mode !== "fix" : (row.entryPhase === "pre_match" || row.entryPhase === "live") &&
      (row.mode === "fix" || row.mode === row.entryPhase)) &&
    (row.matchId === undefined && row.conditionId === undefined && row.teamSlot === undefined ||
      typeof row.matchId === "string" && uuid.test(row.matchId) && typeof row.conditionId === "string" &&
      condition.test(row.conditionId) && (row.teamSlot === 1 || row.teamSlot === 2)) &&
    (row.contract===undefined&&row.tokenId===undefined||
      typeof row.matchId==="string"&&validContract(row.contract)&&typeof row.tokenId==="string"&&/^\d{30,95}$/.test(row.tokenId)) &&
    (row.quoteAt === undefined || stamp(row.quoteAt) && row.quoteAt <= row.recordedAt);
}
export function validClosure(row: Closure | null): row is Closure {
  return !!row && validId(row.id) && ["win", "loss", "sell", "void"].includes(row.kind) &&
    Number.isSafeInteger(row.netReturnCents) && row.netReturnCents >= 0 && row.netReturnCents <= STAKE_CENTS * 1000 &&
    (row.kind !== "loss" || row.netReturnCents === 0) &&
    (row.kind !== "win" || row.netReturnCents >= STAKE_CENTS) && details(row.evidence) && stamp(row.recordedAt) &&
    (row.exitOdds === undefined || row.kind === "sell" && typeof row.exitOdds === "number" && row.exitOdds > 1 && row.exitOdds <= 1000);
}

export function openTelegramBank(path: string) {
  const db = new Database(path, { strict: true });
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS bets (
      id TEXT PRIMARY KEY,mode TEXT NOT NULL,fixture TEXT NOT NULL,market TEXT NOT NULL,pick TEXT NOT NULL,
      odds REAL NOT NULL,link TEXT NOT NULL,entry_evidence TEXT NOT NULL,opened_at INTEGER NOT NULL,
      state TEXT NOT NULL DEFAULT 'open',returned_cents INTEGER NOT NULL DEFAULT 0,closed_at INTEGER,close_evidence TEXT
    );
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY,bet_id TEXT NOT NULL REFERENCES bets(id),event TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',message_id INTEGER,cash_cents INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS daily_reports(day TEXT PRIMARY KEY,status TEXT NOT NULL,message_id INTEGER);
    CREATE TABLE IF NOT EXISTS sale_reviews(bet_id TEXT PRIMARY KEY REFERENCES bets(id),
      reviewed_at INTEGER NOT NULL, held_cents INTEGER NOT NULL, delta_cents INTEGER NOT NULL, evidence TEXT NOT NULL);`);
  const columns = new Set(db.query<{ name: string }, []>("PRAGMA table_info(bets)").all().map(row => row.name));
  for (const [name, type] of Object.entries({ entry_phase: "TEXT", match_id: "TEXT", condition_id: "TEXT",
    team_slot: "INTEGER", quote_at: "INTEGER", exit_odds: "REAL", contract:"TEXT",token_id:"TEXT" })) {
    if (!columns.has(name)) db.exec(`ALTER TABLE bets ADD COLUMN ${name} ${type}`);
  }
  db.exec("CREATE INDEX IF NOT EXISTS bets_match_exposure ON bets(match_id) WHERE match_id IS NOT NULL");
  const totals = db.query<{ open: number; closed: number; losses: number; wins: number; spent: number; returned: number }, []>(`
    SELECT count(*) FILTER(WHERE state='open') open,count(*) FILTER(WHERE state<>'open') closed,
      count(*) FILTER(WHERE state='loss' OR (state='sell' AND returned_cents<2000)) losses,
      count(*) FILTER(WHERE state='win' OR (state='sell' AND returned_cents>2000)) wins,
      count(*)*${STAKE_CENTS} spent,coalesce(sum(returned_cents),0) returned FROM bets`);
  const bet = db.query<BankRow, [string]>("SELECT * FROM bets WHERE id=?");
  const push = db.query("INSERT INTO outbox (id,bet_id,event,cash_cents) VALUES (?,?,?,?)");

  function balance() {
    const all = totals.get()!;
    return { ...all, cash: INITIAL_CENTS - all.spent + all.returned,
      tied: all.open * STAKE_CENTS, profit: all.returned - all.closed * STAKE_CENTS };
  }

  const add = db.transaction((row: Entry) => {
    if (bet.get(row.id)) return "duplicate";
    if (row.matchId&&db.query("SELECT 1 FROM bets WHERE match_id=? LIMIT 1").get(row.matchId)) return "fixture_exposed";
    if (balance().cash < STAKE_CENTS) return "insufficient_cash";
    db.query(`INSERT INTO bets (id,mode,fixture,market,pick,odds,link,entry_evidence,opened_at,entry_phase,match_id,condition_id,team_slot,quote_at,contract,token_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(row.id, row.mode, row.fixture, row.market, row.pick, row.odds,
        row.link, JSON.stringify(row.evidence), row.recordedAt, row.entryPhase ?? row.mode, row.matchId ?? null,
        row.conditionId ?? null, row.teamSlot ?? null, row.quoteAt ?? null, row.contract?JSON.stringify(row.contract):null,row.tokenId??null);
    push.run(`${row.id}:entry`, row.id, "entry", balance().cash);
    return "recorded";
  });
  const close = db.transaction((row: Closure) => {
    const open = bet.get(row.id);
    if (!open || open.state !== "open" || row.recordedAt < open.opened_at ||
        (row.kind === "win" && row.netReturnCents > Math.round(STAKE_CENTS * open.odds))) return "not_open";
    db.query("UPDATE bets SET state=?,returned_cents=?,closed_at=?,close_evidence=?,exit_odds=? WHERE id=? AND state='open'")
      .run(row.kind, row.netReturnCents, row.recordedAt, JSON.stringify(row.evidence), row.exitOdds ?? null, row.id);
    push.run(`${row.id}:${row.kind}`, row.id, row.kind, balance().cash);
    return "recorded";
  });

  function reviewSale(row: Closure) {
    const sold=bet.get(row.id);
    if(!sold||sold.state!=="sell"||row.kind==="sell"||row.recordedAt<(sold.closed_at??sold.opened_at))return false;
    return db.query("INSERT OR IGNORE INTO sale_reviews (bet_id,reviewed_at,held_cents,delta_cents,evidence) VALUES (?,?,?,?,?)")
      .run(row.id,row.recordedAt,row.netReturnCents,sold.returned_cents-row.netReturnCents,JSON.stringify(row.evidence)).changes===1;
  }

  function list(view: string) {
    const condition = view === "open" ? "state='open'" : view === "closed" ? "state<>'open'" :
      "(state='loss' OR (state='sell' AND returned_cents<2000))";
    return db.query<BankRow, []>(`SELECT * FROM bets WHERE ${condition} ORDER BY coalesce(closed_at,opened_at) DESC,id LIMIT 25`).all();
  }

  function evidence(id: string, view: string) {
    const row = bet.get(id);
    if (!row || (view === "close" && !row.close_evidence)) return null;
    const entries = JSON.parse(view === "close" ? row.close_evidence! : row.entry_evidence) as string[];
    return ["7x Intelligence · Evidências", `${row.fixture} · ${row.market} → ${row.pick}`,
      view === "close" ? outcomeText[row.state] : "Por que entrou", ...entries.map(line => `• ${line}`)].join("\n");
  }

  function marketKind(label: string) {
    const l = label.toLowerCase();
    if (/handicap/.test(l)) return "Handicap";
    if (/o\/u|over|under|total/.test(l)) return "Over/Under mapas";
    if (/map \d|mapa \d/.test(l)) return "Vencedor do mapa";
    return "ML";
  }
  function format(alert: Outbox) {
    const row = bet.get(alert.bet_id)!;
    const closed = alert.event !== "entry";
    const phase = row.entry_phase === "live" ? "AO VIVO" : row.entry_phase === "pre_match" ? "PRÉ-MATCH" : "FASE INDISPONÍVEL";
    const action = closed ? ({ win: "✅ WIN", loss: "❌ LOSS", sell: "↩️ SOLD", void: "⚪ ANULADA" } as const)[alert.event as CloseKind] : `✅ ENTRADA ${phase}`;
    const amount = closed ? `Retorno ${dollars(row.returned_cents)} · Resultado ${dollars(row.returned_cents - STAKE_CENTS)}` :
      `${dollars(STAKE_CENTS)} · odd ${row.odds.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    return { row, phase, text: [`⚡ 7x Intelligence · ${MODES[row.mode]}`, row.fixture, `🎯 ${marketKind(row.market)} · ${row.market} → ${row.pick}`,
      `💵 ${amount} · ${action}`, ...(closed ? [`Entrada ${phase} · odd ${row.odds.toFixed(2)}`] : []),
      `🕒 Caixa ${dollars(alert.cash_cents)} · ${time(closed ? row.closed_at! : row.opened_at)} BRT`, row.link].join("\n"),
      callback: `7x:e:${closed ? "close" : "entry"}:${row.id}` };
  }

  const claim = db.transaction(() => {
    const row = db.query<Outbox, []>("SELECT id,bet_id,event,cash_cents FROM outbox WHERE status='pending' ORDER BY rowid LIMIT 1").get();
    if (row) db.query("UPDATE outbox SET status='sending' WHERE id=?").run(row.id);
    return row;
  });
  function daily(from: number, through: number) {
    const claims = db.query<BankRow, [number]>("SELECT * FROM bets WHERE opened_at<? ORDER BY opened_at,id").all(through);
    const opened = claims.filter(r => r.opened_at>=from).length;
    const closed = claims.filter(r => r.closed_at!==null && r.closed_at>=from && r.closed_at<through);
    const result = closed.reduce((sum,row) => sum+row.returned_cents-STAKE_CENTS,0);
    const cashAt = (at: number) => claims.filter(r => r.opened_at<at).reduce((cash,r) =>
      cash-STAKE_CENTS+(r.closed_at!==null && r.closed_at<at ? r.returned_cents : 0),INITIAL_CENTS);
    const moves = [ ...claims.filter(r => r.opened_at>=from).map(r => ({ time:r.opened_at,cents:-STAKE_CENTS })),
      ...closed.map(r => ({time:r.closed_at!,cents:r.returned_cents})) ].sort((a,b)=>a.time-b.time);
    const start = cashAt(from), end = cashAt(through);
    const points = [{time:from,cents:start}];
    for (const move of moves) points.push({time:move.time,cents:points.at(-1)!.cents+move.cents});
    points.push({time:through,cents:end});
    const count = (s: CloseKind) => closed.filter(r=>r.state===s).length;
    return { start,end, opened,open:claims.filter(r=>r.closed_at===null || r.closed_at>=through).length,
      won:count("win"),lost:count("loss"),sold:count("sell"),voided:count("void"),result,
      roi:closed.length ? result/(STAKE_CENTS*closed.length) : null,points };
  }
  return { balance, add, close, list, evidence, format, claim, daily, reviewSale,
    dashboardRows() { return db.query<BankRow,[number]>("SELECT * FROM bets WHERE state='open' OR coalesce(closed_at,opened_at)>=? ORDER BY coalesce(closed_at,opened_at) DESC,id LIMIT 1000").all(Date.now()-35*86400000); },
    openPositions() { return db.query<BankRow, []>("SELECT * FROM bets WHERE state='open' AND match_id IS NOT NULL ORDER BY opened_at").all(); },
    exposedMatches() { return db.query<{match_id:string},[number]>("SELECT DISTINCT match_id FROM bets WHERE match_id IS NOT NULL AND opened_at>=?").all(Date.now()-7*86400_000).map(row=>row.match_id); },
    unreviewedSales() {
      return db.query<BankRow,[number]>("SELECT b.* FROM bets b LEFT JOIN sale_reviews r ON r.bet_id=b.id WHERE b.state='sell' AND b.match_id IS NOT NULL AND b.closed_at>=? AND r.bet_id IS NULL ORDER BY b.closed_at DESC LIMIT 25").all(Date.now()-7*86400_000);
    },
    claimDaily(day: string) { return db.query("INSERT OR IGNORE INTO daily_reports(day,status) VALUES (?,'sending')").run(day).changes===1; },
    finishDaily(day: string, messageId: number | null) { db.query("UPDATE daily_reports SET status=?,message_id=? WHERE day=?").run(messageId ? "sent" : "needs_check",messageId,day); },
    acknowledge(id: string, messageId: number) { db.query("UPDATE outbox SET status='sent',message_id=? WHERE id=?").run(messageId, id); },
    reject(id: string, retry: boolean) { db.query("UPDATE outbox SET status=? WHERE id=?").run(retry ? "pending" : "needs_check", id); },
  };
}
