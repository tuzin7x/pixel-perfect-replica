import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Brain, Crosshair, Lock, Radar, ShieldCheck, Trophy } from "lucide-react";
import operatorImg from "@/assets/hero-operator.jpg";
import { Brand } from "@/components/brand";
import { BankrollsPanel } from "@/components/bankrolls-panel";
import { CountUp, HeroLogo, LiveScoreCard, ResultsTicker, pct, usePublicBotStats } from "@/components/landing/showcase";

/** True when this browser holds a Supabase session (CTA only; every page and
 * server call still verifies the token). Read after mount: SSR shows the
 * signed-out CTAs, and no Supabase code is loaded on the landing. */
function useHasLocalSession(): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) ?? "";
        if (/^sb-.+-auth-token$/.test(k) && (localStorage.getItem(k) ?? "").includes("access_token")) { setHas(true); return; }
      }
    } catch { /* storage blocked: keep the signed-out CTAs */ }
  }, []);
  return has;
}

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "7x Intelligence — O bot de CS2 com resultado real" },
      { name: "description", content: "Palpites de Counter-Strike 2 gravados antes de cada jogo e conferidos pelo placar oficial. WinRate real, ao vivo." },
      { property: "og:title", content: "7x Intelligence — O bot de CS2 com resultado real" },
      { property: "og:description", content: "Cada palpite gravado antes do jogo, conferido pelo placar oficial. Veja o WinRate real ao vivo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const STEPS = [
  { icon: Radar, title: "Monitora o cenário", text: "Acompanha as partidas de CS2 de todos os níveis, com histórico de séries, mapas e elencos." },
  { icon: Brain, title: "Analisa e escolhe", text: "Modelos estatísticos calculam a chance de cada time. Com evidência fraca, o bot se abstém. Acertar não é o mesmo que lucrar: compare sempre com a odd." },
  { icon: Lock, title: "Grava antes do jogo", text: "O palpite é registrado antes do início e não pode ser editado. Nada de palpite depois do resultado." },
  { icon: ShieldCheck, title: "Confere pelo placar oficial", text: "Vitória ou derrota só com o resultado oficial. O WinRate que você vê é o real." },
];

function Landing() {
  const q = usePublicBotStats();
  const s = q.data;
  const signedIn = useHasLocalSession();
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#07050d] text-foreground">
      {/* backdrop */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "linear-gradient(rgba(167,139,250,.8) 1px,transparent 1px),linear-gradient(90deg,rgba(167,139,250,.8) 1px,transparent 1px)", backgroundSize: "44px 44px", maskImage: "radial-gradient(ellipse 80% 60% at 50% 20%, #000 30%, transparent 75%)" }} />
        <div className="lp-glow absolute -left-40 top-20 size-[520px] rounded-full bg-violet-700/25 blur-[120px]" />
        <div className="lp-glow absolute -right-40 top-60 size-[480px] rounded-full bg-fuchsia-600/20 blur-[120px]" style={{ animationDelay: "1.5s" }} />
        <img src={operatorImg} alt="" className="absolute right-0 top-0 hidden h-[900px] w-[60%] object-cover opacity-[0.22] lg:block"
          style={{ maskImage: "radial-gradient(ellipse 70% 70% at 70% 40%, #000 25%, transparent 72%)", WebkitMaskImage: "radial-gradient(ellipse 70% 70% at 70% 40%, #000 25%, transparent 72%)" }} />
      </div>

      <header className="relative z-10 mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Brand className="hidden sm:flex" />
        <span className="font-display text-lg font-black sm:hidden">7x</span>
        <nav className="flex items-center gap-2 whitespace-nowrap">
          {signedIn ? (
            <Link to="/painel" className="rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2 text-sm font-bold text-white shadow-[0_0_24px_-6px_#a855f7] transition hover:brightness-110">Abrir Painel</Link>
          ) : (<>
            <Link to="/auth" className="rounded-xl px-4 py-2 text-sm font-semibold text-muted-foreground transition hover:text-foreground">Entrar</Link>
            <Link to="/auth" search={{ mode: "signup" }} className="rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-4 py-2 text-sm font-bold text-white shadow-[0_0_24px_-6px_#a855f7] transition hover:brightness-110">Criar conta</Link>
          </>)}
        </nav>
      </header>

      {/* hero */}
      <section className="relative z-10 mx-auto grid max-w-7xl items-center gap-10 px-4 pb-14 pt-6 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-12">
        <div>
          <div className="lp-up flex items-center gap-4">
            <HeroLogo size={92} />
            <div>
              <p className="font-display text-2xl font-black tracking-tight sm:text-3xl"><span className="bg-gradient-to-r from-violet-300 to-fuchsia-400 bg-clip-text text-transparent">7x</span> Intelligence</p>
              <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-muted-foreground">Pro Terminal · CS2</p>
            </div>
          </div>
          <p className="lp-up mt-8 inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300" style={{ animationDelay: "0.1s" }}>
            <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex size-2 rounded-full bg-emerald-400" /></span>
            Bot rodando 24/7 · {s ? `${s.live} jogo${s.live === 1 ? "" : "s"} ao vivo agora` : "conectando…"}
          </p>
          <h1 className="lp-up mt-5 max-w-2xl font-display text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl" style={{ animationDelay: "0.2s" }}>
            O bot de CS2 que grava cada palpite{" "}
            <span className="bg-gradient-to-r from-violet-300 via-fuchsia-300 to-cyan-300 bg-clip-text text-transparent">antes do jogo</span>.
          </h1>
          <p className="lp-up mt-5 max-w-xl text-base text-muted-foreground sm:text-lg" style={{ animationDelay: "0.3s" }}>
            Sem palpite depois do resultado, sem número inventado. Cada acerto e cada erro é conferido pelo <b className="text-foreground">placar oficial</b>, e o WinRate ao lado é o <b className="text-foreground">real</b>, atualizado ao vivo.
          </p>
          <div className="lp-up mt-8 flex flex-wrap gap-3" style={{ animationDelay: "0.4s" }}>
            {signedIn ? (
              <Link to="/painel" className="group inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-violet-600 bg-[length:200%_100%] px-6 py-3.5 text-base font-bold text-white shadow-[0_0_40px_-8px_#a855f7] transition-[background-position] duration-500 hover:bg-right">
                Abrir Painel <ArrowRight className="size-5 transition group-hover:translate-x-1" aria-hidden="true" />
              </Link>
            ) : (<>
            <Link to="/auth" search={{ mode: "signup" }} className="group inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-violet-600 bg-[length:200%_100%] px-6 py-3.5 text-base font-bold text-white shadow-[0_0_40px_-8px_#a855f7] transition-[background-position] duration-500 hover:bg-right">
              Começar agora <ArrowRight className="size-5 transition group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <Link to="/auth" className="inline-flex items-center rounded-2xl border border-white/15 bg-white/5 px-6 py-3.5 text-base font-semibold backdrop-blur transition hover:bg-white/10">Já tenho conta</Link>
            </>)}
          </div>
          <dl className="lp-up mt-10 grid max-w-xl grid-cols-3 gap-3" style={{ animationDelay: "0.5s" }}>
            {[
              ["Palpites registrados", s?.picks ?? null, Crosshair],
              ["Partidas no histórico", s?.finishedMatches ?? null, Trophy],
              ["Times monitorados", s?.teams ?? null, Radar],
            ].map(([l, v, Icon]) => {
              const I = Icon as typeof Radar;
              return (
                <div key={String(l)} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 backdrop-blur">
                  <I className="size-4 text-violet-300" aria-hidden="true" />
                  <dd><CountUp value={v as number | null} format={(n) => Math.round(n).toLocaleString("pt-BR")} className="mt-1 block font-display text-2xl font-black tabular-nums" /></dd>
                  <dt className="text-[11px] text-muted-foreground">{String(l)}</dt>
                </div>
              );
            })}
          </dl>
        </div>
        <div className="lp-up" style={{ animationDelay: "0.25s" }}>
          <LiveScoreCard s={s} />
        </div>
      </section>

      {s && <div className="relative z-10"><ResultsTicker items={s.recent} /></div>}

      {/* how it works */}
      <section className="relative z-10 mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <p className="text-center text-[11px] font-bold uppercase tracking-[0.3em] text-violet-300">Como o 7x funciona</p>
        <h2 className="mt-2 text-center font-display text-3xl font-black tracking-tight sm:text-4xl">Transparente do começo ao fim</h2>
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ icon: Icon, title, text }, i) => (
            <div key={title} className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] p-6 backdrop-blur transition hover:-translate-y-1 hover:border-violet-400/50 hover:shadow-[0_0_40px_-12px_#8b5cf6]">
              <span className="absolute right-4 top-3 font-display text-5xl font-black text-white/[0.04] transition group-hover:text-violet-400/10">0{i + 1}</span>
              <span className="flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600/40 to-fuchsia-600/20 ring-1 ring-violet-400/30">
                <Icon className="size-5 text-violet-200" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-bold">{title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="relative z-10 mx-auto max-w-7xl px-4 pb-12 sm:px-6"><BankrollsPanel /></div>

      {/* tiers + format */}
      <section className="relative z-10 mx-auto grid max-w-7xl gap-4 px-4 pb-20 sm:px-6 lg:grid-cols-2">
        <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-cyan-500/10 to-transparent p-7">
          <h3 className="font-display text-2xl font-black">Onde o bot rende mais</h3>
          <p className="mt-2 text-sm text-muted-foreground">
            A maioria dos jogos do dia é de campeonatos <b className="text-amber-300">Tier D</b>, com menos dados sobre os times.
            O acerto por tier ainda tem amostra pequena; dá para filtrar por tier dentro da plataforma e comparar com a odd antes de decidir.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-bold">
            {[["Tier S", "bg-cyan-400/20 text-cyan-200 ring-cyan-300/40"], ["Tier 1", "bg-cyan-400/10 text-cyan-300 ring-cyan-300/30"], ["Tier 2", "bg-white/5 text-foreground ring-white/15"], ["Tier 3", "bg-white/5 text-muted-foreground ring-white/10"], ["Tier D", "bg-amber-400/10 text-amber-300 ring-amber-300/30"]].map(([t, c]) => (
              <span key={t} className={`rounded-full px-3 py-1 ring-1 ${c}`}>{t}</span>
            ))}
          </div>
        </div>
        <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-violet-500/10 to-transparent p-7">
          <h3 className="font-display text-2xl font-black">Resultado por formato</h3>
          <p className="mt-2 text-sm text-muted-foreground">Números reais do placar oficial, atualizados ao vivo.</p>
          <div className="mt-5 space-y-4">
            {(["bo3", "bo1"] as const).map((k) => {
              const f = s?.[k], n = f ? f.won + f.lost : 0, wr = n ? f!.won / n : null;
              return (
                <div key={k}>
                  <div className="flex items-baseline justify-between text-sm"><b>{k.toUpperCase()}</b><span className="tabular-nums text-muted-foreground">{f ? `${f.won}V · ${f.lost}D` : "—"} · <b className="text-foreground">{pct(wr)}</b></span></div>
                  <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-cyan-400 shadow-[0_0_12px_#c084fc] transition-[width] duration-[1500ms] ease-out" style={{ width: `${(wr ?? 0) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* final CTA */}
      <section className="relative z-10 mx-auto max-w-4xl px-4 pb-20 text-center sm:px-6">
        <div className="lp-card rounded-3xl p-[1.5px]">
          <div className="rounded-3xl bg-[#0b0814]/95 px-6 py-12">
            <div className="flex justify-center"><HeroLogo size={110} /></div>
            <h2 className="mt-6 font-display text-3xl font-black tracking-tight sm:text-4xl">Entre no 7x e acompanhe os palpites ao vivo</h2>
            <p className="mx-auto mt-3 max-w-lg text-muted-foreground">Ranking com os amigos, Arena com coins virtuais e o histórico completo do bot.</p>
            <Link to="/auth" search={{ mode: "signup" }} className="mt-7 inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-7 py-3.5 font-bold text-white shadow-[0_0_40px_-8px_#a855f7] transition hover:brightness-110">
              Criar conta grátis <ArrowRight className="size-5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/10 px-4 py-8 text-center text-xs text-muted-foreground">
        <p>Beta fechado. <b className="text-rose-300">Não é recomendação de aposta</b>; palpites não garantem resultado. A Arena usa apenas coins virtuais.</p>
        <p className="mt-1">Dados de partidas: PandaScore, Liquipedia (CC BY-SA 3.0) e Valve VRS.</p>
        <p className="mt-2"><a href="/auditoria" className="font-semibold text-primary hover:underline">Auditoria pública: selo diário à prova de edição de todos os palpites</a></p>
      </footer>
    </div>
  );
}
