import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Eye, Fingerprint, Radio, ScanSearch, ShieldAlert, Siren, Users, Wallet } from "lucide-react";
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

/**
 * Tilted monitor preview (owner 2026-11-26, approved image): only real numbers and real fixtures from the public stats
 * (R10: nothing simulated), shown as a glass terminal in perspective with two floating cards.
 */
function MonitorPreview({ s }: { s: PublicMonitorStats | undefined }) {
  const rows = (s?.ticker ?? []).slice(0, 5);
  return (
    <div className="relative mx-auto max-w-[620px] [perspective:1800px] lg:mx-0">
      <div className="origin-left rounded-2xl border border-white/10 bg-[#0d0d10]/85 shadow-[0_60px_120px_-40px_rgba(0,0,0,0.9),0_0_90px_-30px_rgba(229,23,63,0.6)] backdrop-blur-xl lg:[transform:rotateY(-14deg)_rotateX(6deg)]">
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
          <span className="flex size-6 items-center justify-center rounded-md bg-gradient-to-br from-[#e5173f] to-[#ff4d6d] font-mono text-[10px] font-black text-white">7x</span>
          <span className="text-sm font-bold">Ao vivo</span>
          <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-400"><span className="size-1.5 rounded-full bg-emerald-400" />tempo real</span>
        </div>
        <div className="grid grid-cols-3 gap-px bg-white/5">
          {([["Operações 24 h", s ? n(s.trades24h) : "—"], ["Volume 24 h", s?.usd24h != null ? usdShort(s.usd24h) : "—"], ["Carteiras", s ? n(s.wallets) : "—"]] as const).map(([l, v]) => (
            <div key={l} className="bg-[#0d0d10] px-4 py-3"><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">{l}</p><p className="mt-1 font-mono text-lg font-bold tabular-nums">{v}</p></div>
          ))}
        </div>
        <ul className="divide-y divide-white/5">
          {rows.length ? rows.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3 text-sm">
              {m.status === "live"
                ? <span className="inline-flex w-14 items-center gap-1 font-mono text-[11px] font-bold text-[#ff4d6d]"><span className="size-1.5 rounded-full bg-[#ff4d6d]" />AO VIVO</span>
                : <span className="w-14 font-mono text-[11px] text-zinc-500">{hhmm(m.at)}</span>}
              <span className="min-w-0 flex-1 truncate font-semibold">{m.teamA} <span className="font-normal text-zinc-500">x</span> {m.teamB}</span>
              <span className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-[#3b82f6]/80 sm:block"><span className="block h-full w-1/2 bg-[#f97316]" /></span>
            </li>
          )) : <li className="px-4 py-6 text-sm text-zinc-500">Conectando ao monitor…</li>}
        </ul>
      </div>
      {s && (
        <div className="absolute -bottom-6 left-2 w-64 rounded-xl border border-white/10 bg-[#141417]/90 p-3.5 shadow-2xl backdrop-blur-xl sm:left-6">
          <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#ff4d6d]"><span className="size-1.5 rounded-full bg-[#ff4d6d]" />Índice de suspeita alto</p>
          <p className="mt-1 text-sm font-bold">{s.flagged7d} partida(s) nos últimos 7 dias</p>
          <p className="mt-0.5 text-xs text-zinc-400">Cada uma com as evidências: quem apostou, quando e quanto.</p>
        </div>
      )}
      {s && (
        <div className="absolute -top-5 right-2 hidden w-56 rounded-xl border border-yellow-400/30 bg-[#141417]/90 p-3.5 shadow-2xl backdrop-blur-xl sm:block">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-yellow-300">♛ Carteiras rastreadas</p>
          <p className="mt-1 text-sm font-bold">{n(s.wallets)} carteiras</p>
          <p className="mt-0.5 text-xs text-zinc-400">{s.monitored14d} partidas vigiadas em 14 dias</p>
        </div>
      )}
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
        <div className="absolute right-[-10%] top-[-20%] size-[900px] rounded-full bg-[#e5173f]/[0.13] blur-[160px]" />
        <div className="absolute -left-40 top-10 size-[520px] rounded-full bg-[#ff1f3d]/10 blur-[140px]" />
        <div className="hx-vignette absolute inset-0" />
      </div>

      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5" aria-label="7x Intelligence">
          <span className="relative flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#e5173f] to-[#ff4d6d] text-sm font-black text-white shadow-[0_10px_30px_-10px_rgba(229,23,63,0.9)]">7x</span>
          <span className="leading-tight"><span className="block text-[15px] font-extrabold">7x Intelligence</span><span className="block font-mono text-[9.5px] tracking-[0.3em] text-zinc-500">MARKET INTELLIGENCE</span></span>
        </Link>
        <nav className="flex items-center gap-2 whitespace-nowrap">
          {!signedIn && <Link to="/auth" className="inline-flex min-h-11 items-center px-3 font-mono text-sm text-zinc-400 transition hover:text-white">login</Link>}
          <Link to={cta.to} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-br from-[#e5173f] to-[#ff4d6d] px-4 text-sm font-bold text-white transition hover:brightness-110">
            {signedIn ? "Entrar no terminal" : "Acessar"} <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </nav>
      </header>

      <section className="relative z-10 mx-auto grid max-w-7xl items-center gap-10 px-4 pb-12 pt-6 sm:px-6 lg:grid-cols-[1.08fr_1fr] lg:pt-14">
        <div className="min-w-0">
          <p className="lp-up inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] py-1 pl-1 pr-3 text-[13px] text-zinc-400 backdrop-blur" >
            <span className="rounded-full bg-[#e5173f]/20 px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-[0.12em] text-[#ff4d6d]">AO VIVO</span> CS2 · Polymarket · monitor de manipulação
          </p>
          <h1 className="lp-up mt-6 text-[2.8rem] font-black leading-[0.98] tracking-[-0.045em] sm:text-6xl lg:text-7xl" style={{ animationDelay: "0.1s" }}>
            O dinheiro sabe antes.<br />
            <span className="bg-gradient-to-r from-[#e5173f] to-[#ff6b86] bg-clip-text text-transparent">Nós vemos o dinheiro.</span>
          </h1>
          <p className="lp-up mt-6 max-w-xl text-lg leading-relaxed text-zinc-400" style={{ animationDelay: "0.3s" }}>
            Cada operação nos mercados de CS2 da Polymarket é capturada, ligada à partida e à carteira que a fez. Entrada concentrada,
            conta nova apostando alto, troca de lado no meio do jogo: o 7x mostra na hora e explica por quê.
          </p>
          <div className="lp-up mt-8 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "0.4s" }}>
            <Link to={cta.to} className="group inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-[#e5173f] to-[#ff4d6d] px-6 py-3.5 text-base font-bold text-white shadow-[0_14px_40px_-14px_rgba(229,23,63,0.9)] transition hover:brightness-110">
              {cta.label} <ArrowRight className="size-5 transition group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            {!signedIn && (
              <Link to="/auth" search={{ mode: "signup" }} className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/5 px-6 py-3.5 text-base font-semibold backdrop-blur transition hover:border-white/30">
                Criar acesso
              </Link>
            )}
          </div>
          <dl className="lp-up mt-10 grid max-w-xl grid-cols-2 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] backdrop-blur sm:grid-cols-4" style={{ animationDelay: "0.5s" }}>
            {([
              ["Ao vivo", s?.live ?? null, true],
              ["Próximas 24 h", s?.upcoming24h ?? null, false],
              ["Operações 24 h", s?.trades24h ?? null, false],
              ["Carteiras", s?.wallets ?? null, false],
            ] as const).map(([l, v, hot]) => (
              <div key={l} className="border-white/10 p-4 [&:not(:last-child)]:border-r">
                <dd><CountUp value={v} format={(x) => n(x)} className={"block font-mono text-2xl font-black tabular-nums " + (hot ? "text-[#ff4d63]" : "")} /></dd>
                <dt className="text-xs text-zinc-500">{l}</dt>
              </div>
            ))}
          </dl>
        </div>
        <div className="lp-up min-w-0" style={{ animationDelay: "0.25s" }}>
          <MonitorPreview s={s} />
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
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-5 backdrop-blur transition hover:border-[#e5173f]/50 hover:shadow-[0_0_40px_-14px_rgba(229,23,63,0.8)]">
                            <span className="flex size-10 items-center justify-center rounded-xl bg-[#e5173f]/15"><Icon className="size-5 text-[#ff4d6d]" aria-hidden="true" /></span>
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
