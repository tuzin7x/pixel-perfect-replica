import { useEffect, useRef, useState } from "react";
import { usePageMatch } from "@/lib/bot-chat-target";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Minus, Pin, PinOff, X } from "lucide-react";
import { getBotChat } from "@/lib/integrity-monitor.functions";

/**
 * Live chat of the bot (owner 2026-11-25: "um chat em algum canto da tela, o bot fala ao vivo ao decorrer da partida,
 * dá para minimizar ou fixar e ir para outra aba"). Floating at the bottom-right of every page: it opens on the match
 * page of a live / upcoming match; pinned, it follows you to any other page. Display only (paper calls of the bot).
 */
const PIN_KEY = "7x-bot-chat-pin-v1";
type Pinned = { matchId: string; minimized: boolean } | null;

function readPin(): Pinned {
  try { const v = JSON.parse(localStorage.getItem(PIN_KEY) ?? "null"); return v && typeof v.matchId === "string" ? v : null; } catch { return null; }
}
function writePin(p: Pinned) { try { if (p) localStorage.setItem(PIN_KEY, JSON.stringify(p)); else localStorage.removeItem(PIN_KEY); } catch { /* private mode */ } }

const TONE: Record<string, string> = {
  entrar: "border-violet-500/60 bg-violet-500/15", reforcar: "border-emerald-500/60 bg-emerald-500/15", vender: "border-red-500/60 bg-red-500/15",
  observar: "border-border bg-muted/30", passar: "border-amber-500/60 bg-amber-500/10", segurar: "border-sky-500/40 bg-sky-500/10",
};
const hhmm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const odd = (p: number) => (1 / p).toFixed(2).replace(".", ",");

export function BotChatDock() {
  const page = usePageMatch();
  // Fixers only (owner 2026-11-25: "deixe o chat somente na aba Fixers"), pinned or not.
  const inFixers = useRouterState({ select: (st) => st.location.pathname.startsWith("/pro-terminal") });
  const [pin, setPin] = useState<Pinned>(null);
  const [minimized, setMinimized] = useState(false);
  const [closed, setClosed] = useState<string | null>(null);
  useEffect(() => { const p = readPin(); setPin(p); if (p) setMinimized(p.minimized); }, []);
  const matchId = inFixers ? pin?.matchId ?? (page && page !== closed ? page : null) : null;
  const read = useServerFn(getBotChat);
  const q = useQuery({
    queryKey: ["bot-chat", matchId], enabled: !!matchId, queryFn: () => read({ data: { matchId: matchId! } }),
    refetchInterval: (s) => (s.state.data?.status === "live" ? 5000 : 30_000), staleTime: 3000, meta: { persist: false },
  });
  const list = useRef<HTMLDivElement>(null);
  const n = q.data?.messages.length ?? 0;
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [n, minimized]);
  if (!matchId) return null;
  const pinned = pin?.matchId === matchId;
  const togglePin = () => { const next = pinned ? null : { matchId, minimized }; writePin(next); setPin(next); };
  const toggleMin = () => { const m = !minimized; setMinimized(m); if (pinned) { const next = { matchId, minimized: m }; writePin(next); setPin(next); } };
  const close = () => { writePin(null); setPin(null); setClosed(matchId); };
  const d = q.data;
  const pos = d?.position;
  if (minimized) {
    return (
      <button type="button" onClick={toggleMin} className="fixed bottom-20 right-4 z-40 flex items-center gap-2 rounded-full border border-primary/50 bg-card px-4 py-2.5 text-sm font-bold shadow-xl md:bottom-4"
        aria-label="Abrir o chat do bot">
        <Bot className="size-4 text-primary" aria-hidden="true" />Bot ao vivo{n ? <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground">{n}</span> : null}
      </button>
    );
  }
  return (
    <section className="fixed bottom-20 right-4 z-40 flex h-[min(520px,70vh)] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl md:bottom-4"
      aria-label="Chat ao vivo do bot">
      <header className="flex items-center gap-2 border-b bg-muted/20 px-3 py-2">
        <Bot className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{d?.match ?? "Bot ao vivo"}</p>
          <p className="text-[11px] text-muted-foreground">{d?.status === "live" ? "🔴 ao vivo" : "bot 7x"} · banca de US$ 100</p>
        </div>
        <button type="button" onClick={togglePin} className="rounded-md p-1.5 hover:bg-muted" aria-pressed={pinned} title={pinned ? "Desafixar" : "Fixar: continua aberto em outras abas"}>
          {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
        </button>
        <button type="button" onClick={toggleMin} className="rounded-md p-1.5 hover:bg-muted" title="Minimizar"><Minus className="size-4" /></button>
        <button type="button" onClick={close} className="rounded-md p-1.5 hover:bg-muted" title="Fechar"><X className="size-4" /></button>
      </header>
      {pos && (
        <div className="border-b px-3 py-1.5 text-xs">
          Posição: <b>{pos.team}</b> · US$ {pos.stakeUsd} a {odd(pos.price)}
          {pos.moves.map((m: any) => <span key={m.kind} className={m.kind === "venda" ? " text-red-300" : " text-emerald-300"}> · {m.kind === "venda" ? `vendeu a ${odd(m.price)}` : `+US$ ${Math.round(m.usd)} a ${odd(m.price)}`}</span>)}
        </div>
      )}
      <div ref={list} className="flex-1 space-y-2 overflow-y-auto px-3 py-2" role="log" aria-live="polite">
        {q.isLoading && <p className="text-xs text-muted-foreground">Carregando…</p>}
        {!q.isLoading && !n && <p className="text-xs text-muted-foreground">O bot começa a comentar até 3 h antes do jogo.</p>}
        {d?.messages.map((m: any) => (
          <div key={m.key} className={"rounded-xl border px-2.5 py-1.5 " + (m.action ? TONE[m.action] ?? "border-border" : m.kind === "risco" ? TONE.passar : "border-border/60 bg-muted/10")}>
            <p className="flex justify-between gap-2 text-[10px] text-muted-foreground"><span>{m.state ?? ""}</span><time>{hhmm(m.at)}</time></p>
            <p className={"text-[13px] leading-snug " + (m.kind === "call" ? "font-semibold" : "")}>{m.text}</p>
          </div>
        ))}
      </div>
      {pinned && <Link to="/pro-terminal/integridade/$matchId" params={{ matchId }} className="border-t px-3 py-1.5 text-center text-xs font-semibold text-primary hover:underline">Abrir a partida</Link>}
    </section>
  );
}
