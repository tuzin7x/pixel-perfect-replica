import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Eye, Fingerprint, Radio, ScanSearch, ShieldAlert, Siren, Skull, Users, Wallet } from "lucide-react";
import operatorImg from "@/assets/hero-operator.jpg";
import { getPublicMonitorStats, type PublicMonitorStats } from "@/lib/public-monitor.functions";
import { useHasLocalSession } from "@/lib/use-local-session";
import { CountUp } from "./showcase";

const RED = "#ff1f3d";
const n = (x: number) => Math.round(x).toLocaleString("pt-BR");
const usdShort = (x: number) => (x >= 1_000_000 ? `US$ ${(x / 1_000_000).toFixed(1).replace(".", ",")} mi` : x >= 1000 ? `US$ ${Math.round(x / 1000)} mil` : `US$ ${n(x)}`);
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

export function usePublicMonitorStats(initial?: PublicMonitorStats | null) {
  const read = useServerFn(getPublicMonitorStats);
  // `initial` = the numbers the server put in the page itself (owner 2026-11-25: no wait after the page shows).
  return useQuery({ queryKey: ["public_monitor_stats_v1"], queryFn: () => read(), staleTime: 60_000, refetchInterval: 90_000, retry: 1,
    ...(initial ? { initialData: initial, initialDataUpdatedAt: Date.parse(initial.updatedAt) || Date.now() } : {}) });
}

/** Terminal lines built only from real numbers (R10: nothing simulated). */
function terminalLines(s: PublicMonitorStats | undefined): { t: string; tone?: "red" | "green" | "dim" }[] {
  if (!s) return [{ t: "> conectando ao monitor…", tone: "dim" }];
  const ago = s.lastTradeAt ? Math.max(0, Math.round((Date.now() - Date.parse(s.lastTradeAt)) / 60_000)) : null;
  return [
    { t: "> 7x.intel --watch cs2 --source polymarket", tone: "dim" },
    { t: `[ok] ${s.monitored14d} partidas com mercado vigiadas nos últimos 14 dias`, tone: "green" },
    { t: `[ok] ${n(s.wallets)} carteiras rastreadas`, tone: "green" },
    { t: `[feed] ${n(s.trades24h)} operações lidas nas últimas 24 h${s.usd24h != null ? ` · ${usdShort(s.usd24h)}` : ""}` },
    ...(ago != null ? [{ t: `[feed] última operação capturada há ${ago} min` }] : []),
    ...s.ticker.filter((m) => m.status === "live").slice(0, 3).map((m) => ({ t: `[live] ${m.teamA} x ${m.teamB} · fluxo ao vivo`, tone: "red" as const })),
    { t: `[!] ${s.flagged7d} partida(s) com índice de suspeita alto em 7 dias`, tone: "red" },
    { t: "> aguardando a próxima entrada de dinheiro", tone: "dim" },
  ];
}

function Terminal({ s }: { s: PublicMonitorStats | undefined }) {
  const lines = terminalLines(s);
  const [shown, setShown] = useState(1);
  useEffect(() => {
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setShown(lines.length); return; }
    setShown(1);
    const id = window.setInterval(() => setShown((k) => (k >= lines.length ? k : k + 1)), 90); // owner 2026-11-25: no visible wait
    return () => window.clearInterval(id);
  }, [lines.length]);
  return (
    <div className="relative overflow-hidden rounded-xl border border-[#ff1f3d]/30 bg-black/80 shadow-[0_0_80px_-20px_rgba(255,31,61,0.55)]">
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-[#ff1f3d]" /><span className="size-2.5 rounded-full bg-zinc-600" /><span className="size-2.5 rounded-full bg-zinc-700" />
        <span className="ml-2 font-mono text-[11px] uppercase tracking-[0.25em] text-zinc-500">7x://monitor/live</span>
        <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-[#ff1f3d]"><span className="hx-pulse size-2 rounded-full bg-[#ff1f3d]" />REC</span>
      </div>
      <div className="relative min-h-[17rem] px-4 py-4 font-mono text-[12.5px] leading-6 sm:text-[13px]">
        <div className="hx-sweep pointer-events-none" aria-hidden="true" />
        {lines.slice(0, shown).map((l, i) => (
          <p key={i} className={"hx-line break-words " + (l.tone === "red" ? "text-[#ff4d63]" : l.tone === "green" ? "text-[#39ff88]" : l.tone === "dim" ? "text-zinc-500" : "text-zinc-200") + (i === shown - 1 ? " hx-caret" : "")}>{l.t}</p>
        ))}
      </div>
    </div>
  );
}

const FEATURES = [
  { icon: Radio, title: "Jogos ao vivo", text: "Cada partida com mercado na Polymarket: quanto entrou, para qual lado, em 1, 5 e 15 minutos." },
  { icon: Users, title: "Quem está apostando", text: "Toda carteira do jogo: lado, valor, quando entrou, quando saiu, se trocou de lado no meio." },
  { icon: Siren, title: "Alerta de carteira suspeita", text: "Marcou uma carteira? Quando ela entrar ou sair de um jogo, o aviso chega na tela e no Telegram." },
  { icon: ScanSearch, title: "Relatório passo a passo", text: "Antes, perto do início e durante o jogo: o que aconteceu, por que chamou atenção e quanto pesou no índice." },
  { icon: Fingerprint, title: "Rede de carteiras", text: "Contas que sempre operam juntas, no mesmo lado e no mesmo minuto. Padrão de dono único ou de cópia." },
  { icon: Wallet, title: "Copytrade com limites", text: "Siga uma carteira e copie dentro dos seus limites. Sua chave fica cifrada no seu navegador, nunca no servidor." },
];

export function IntelLanding({ initialStats = null }: { initialStats?: PublicMonitorStats | null } = {}) {
  const q = usePublicMonitorStats(initialStats);
  const s = q.data;
  const signedIn = useHasLocalSession();
  const cta = signedIn
    ? { to: "/inicio" as const, label: "Entrar no terminal" }
    : { to: "/auth" as const, label: "Acessar o terminal" };
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#050506] text-zinc-100">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0">
        <div className="hx-grid absolute inset-0 opacity-60" style={{ maskImage: "radial-gradient(ellipse 80% 60% at 50% 10%, #000 20%, transparent 75%)", WebkitMaskImage: "radial-gradient(ellipse 80% 60% at 50% 10%, #000 20%, transparent 75%)" }} />
        <img src={operatorImg} alt="" className="absolute right-0 top-0 hidden h-[860px] w-[62%] object-cover opacity-[0.28] grayscale contrast-125 lg:block"
          style={{ maskImage: "radial-gradient(ellipse 70% 70% at 70% 35%, #000 20%, transparent 72%)", WebkitMaskImage: "radial-gradient(ellipse 70% 70% at 70% 35%, #000 20%, transparent 72%)" }} />
        <div className="absolute right-0 top-0 hidden h-[860px] w-[62%] bg-[#ff1f3d] opacity-[0.10] mix-blend-color lg:block" style={{ maskImage: "radial-gradient(ellipse 70% 70% at 70% 35%, #000 20%, transparent 72%)", WebkitMaskImage: "radial-gradient(ellipse 70% 70% at 70% 35%, #000 20%, transparent 72%)" }} />
        <div className="absolute -left-40 top-10 size-[520px] rounded-full bg-[#ff1f3d]/10 blur-[140px]" />
        <div className="hx-scan absolute inset-0" />
        <div className="hx-vignette absolute inset-0" />
      </div>

      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5" aria-label="7x Intelligence">
          <span className="relative flex size-9 items-center justify-center rounded-md border border-[#ff1f3d]/60 bg-black font-mono text-sm font-black text-[#ff1f3d] shadow-[0_0_20px_-4px_rgba(255,31,61,0.7)]">7x</span>
          <span className="font-mono text-sm font-bold uppercase tracking-[0.28em]">Intelligence</span>
        </Link>
        <nav className="flex items-center gap-2 whitespace-nowrap">
          {!signedIn && <Link to="/auth" className="inline-flex min-h-11 items-center px-3 font-mono text-sm text-zinc-400 transition hover:text-white">login</Link>}
          <Link to={cta.to} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#ff1f3d] bg-[#ff1f3d] px-4 font-mono text-sm font-bold uppercase tracking-wider text-black transition hover:bg-[#ff4d63]">
            {signedIn ? "terminal" : "acessar"} <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </nav>
      </header>

      <section className="relative z-10 mx-auto grid max-w-7xl items-center gap-10 px-4 pb-12 pt-6 sm:px-6 lg:grid-cols-[1.08fr_1fr] lg:pt-14">
        <div className="min-w-0">
          <p className="lp-up inline-flex items-center gap-2 rounded border border-[#ff1f3d]/40 bg-[#ff1f3d]/10 px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[#ff4d63]">
            <Skull className="size-3.5" aria-hidden="true" /> CS2 · Polymarket · match-fixing monitor
          </p>
          <h1 className="lp-up mt-6 font-mono text-[2.6rem] font-black uppercase leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl" style={{ animationDelay: "0.1s" }}>
            <span className="hx-glitch" data-text="7x">7x</span>{" "}
            <span className="hx-glitch text-[#ff1f3d]" data-text="Intelligence">Intelligence</span>
          </h1>
          <p className="lp-up mt-6 max-w-xl text-xl font-semibold leading-snug text-zinc-100 sm:text-2xl" style={{ animationDelay: "0.2s" }}>
            O dinheiro sabe antes. <span className="text-[#ff4d63]">Nós vemos o dinheiro.</span>
          </p>
          <p className="lp-up mt-4 max-w-xl text-base text-zinc-400" style={{ animationDelay: "0.3s" }}>
            Cada operação nos mercados de CS2 da Polymarket é capturada, ligada à partida e à carteira que a fez. Entrada concentrada,
            conta nova apostando alto, troca de lado no meio do jogo: o 7x mostra na hora e explica por quê.
          </p>
          <div className="lp-up mt-8 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "0.4s" }}>
            <Link to={cta.to} className="group inline-flex items-center justify-center gap-2 rounded-md bg-[#ff1f3d] px-6 py-3.5 font-mono text-base font-black uppercase tracking-wider text-black shadow-[0_0_50px_-10px_rgba(255,31,61,0.9)] transition hover:bg-[#ff4d63]">
              {cta.label} <ArrowRight className="size-5 transition group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            {!signedIn && (
              <Link to="/auth" search={{ mode: "signup" }} className="inline-flex items-center justify-center rounded-md border border-white/15 bg-white/5 px-6 py-3.5 font-mono text-base font-semibold uppercase tracking-wider transition hover:border-white/30">
                Criar acesso
              </Link>
            )}
          </div>
          <dl className="lp-up mt-10 grid max-w-xl grid-cols-2 gap-2 sm:grid-cols-4" style={{ animationDelay: "0.5s" }}>
            {([
              ["Ao vivo", s?.live ?? null, true],
              ["Próximas 24 h", s?.upcoming24h ?? null, false],
              ["Operações 24 h", s?.trades24h ?? null, false],
              ["Carteiras", s?.wallets ?? null, false],
            ] as const).map(([l, v, hot]) => (
              <div key={l} className={"rounded-md border bg-black/60 p-3 " + (hot ? "border-[#ff1f3d]/50" : "border-white/10")}>
                <dd><CountUp value={v} format={(x) => n(x)} className={"block font-mono text-2xl font-black tabular-nums " + (hot ? "text-[#ff4d63]" : "")} /></dd>
                <dt className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">{l}</dt>
              </div>
            ))}
          </dl>
        </div>
        <div className="lp-up min-w-0" style={{ animationDelay: "0.25s" }}>
          <Terminal s={s} />
          {q.isError && !s && <p className="mt-2 font-mono text-xs text-zinc-500">[erro] números ao vivo indisponíveis agora.</p>}
        </div>
      </section>

      {s && s.ticker.length > 0 && (
        <div className="relative z-10 border-y border-[#ff1f3d]/20 bg-black/70">
          <div className="lp-marquee flex w-max gap-8 whitespace-nowrap px-4 py-3 font-mono text-sm">
            {[...s.ticker, ...s.ticker].map((m, i) => (
              <span key={m.id + i} className="inline-flex items-center gap-2">
                {m.status === "live"
                  ? <span className="inline-flex items-center gap-1 font-bold text-[#ff4d63]"><span className="size-1.5 rounded-full bg-[#ff1f3d]" />LIVE</span>
                  : <span className="text-zinc-500">{hhmm(m.at)}</span>}
                <span className="font-semibold">{m.teamA}</span><span className="text-zinc-600">x</span><span className="font-semibold">{m.teamB}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <section className="relative z-10 mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.3em] text-[#ff4d63]">// o que você vê lá dentro</p>
        <h2 className="mt-2 max-w-2xl text-3xl font-black tracking-tight sm:text-4xl">Nenhuma aposta grande passa despercebida.</h2>
        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, text }, i) => (
            <div key={title} className="group relative overflow-hidden rounded-lg border border-white/10 bg-black/60 p-5 transition hover:border-[#ff1f3d]/50 hover:shadow-[0_0_40px_-14px_rgba(255,31,61,0.8)]">
              <span className="absolute right-4 top-3 font-mono text-xs text-zinc-700">0{i + 1}</span>
              <Icon className="size-6 text-[#ff1f3d]" aria-hidden="true" />
              <h3 className="mt-3 font-bold">{title}</h3>
              <p className="mt-1.5 text-sm text-zinc-400">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="relative z-10 mx-auto grid max-w-7xl gap-3 px-4 pb-20 sm:px-6 lg:grid-cols-3">
        {[
          [Eye, "Observado, não inventado", "Só mostramos operações que capturamos. Dado que falta aparece como falta; nada é estimado para parecer completo."],
          [ShieldAlert, "Índice não é acusação", "Um índice alto quer dizer padrão fora do comum no dinheiro. Não prova manipulação, e o relatório diz o que pesa contra."],
          [Fingerprint, "Tudo registrado", "Cada leitura fica gravada com data e hora antes do resultado. Quem quiser pode conferir depois."],
        ].map(([Icon, t, d]) => {
          const I = Icon as typeof Eye;
          return (
            <div key={String(t)} className="rounded-lg border border-white/10 bg-gradient-to-b from-[#ff1f3d]/[0.06] to-transparent p-5">
              <I className="size-5 text-zinc-300" aria-hidden="true" />
              <h3 className="mt-2 font-mono text-sm font-bold uppercase tracking-wider">{String(t)}</h3>
              <p className="mt-1 text-sm text-zinc-400">{String(d)}</p>
            </div>
          );
        })}
      </section>

      <section className="relative z-10 mx-auto max-w-4xl px-4 pb-20 text-center sm:px-6">
        <div className="rounded-xl border border-[#ff1f3d]/40 bg-black/80 px-6 py-12 shadow-[0_0_90px_-30px_rgba(255,31,61,0.9)]">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-zinc-500">{s ? `${s.flagged7d} casos com índice alto nos últimos 7 dias` : "monitor ativo"}</p>
          <h2 className="mt-4 text-3xl font-black tracking-tight sm:text-4xl">Veja quem está apostando <span className="text-[#ff4d63]">antes do jogo virar.</span></h2>
          <Link to={cta.to} className="mt-8 inline-flex items-center gap-2 rounded-md bg-[#ff1f3d] px-7 py-3.5 font-mono font-black uppercase tracking-wider text-black transition hover:bg-[#ff4d63]">
            {cta.label} <ArrowRight className="size-5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/10 px-4 py-8 text-center font-mono text-[11px] text-zinc-500">
        <p>7x Intelligence · acesso restrito. Índices e alertas são observações de mercado com dados que podem estar incompletos; não são prova de manipulação nem recomendação de aposta.</p>
        <p className="mt-1">Dados: Polymarket (mercados e operações públicas), PandaScore e Liquipedia (CC BY-SA 3.0).</p>
        <p className="mt-2"><a href="/auditoria" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-zinc-300">Auditoria pública dos registros</a></p>
      </footer>
    </div>
  );
}
