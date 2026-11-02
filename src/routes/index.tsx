import { createFileRoute, Link } from "@tanstack/react-router";
import { BarChart3, Database, Scale, ShieldAlert } from "lucide-react";
import heroImg from "@/assets/hero-tactical.jpg";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/app-shell";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CS2 Intelligence — Previsões de CS2 baseadas em dados" },
      {
        name: "description",
        content: "Análise quantitativa de partidas de Counter-Strike 2: força relativa, mapas, elencos e probabilidades independentes de odds.",
      },
      { property: "og:title", content: "CS2 Intelligence — Previsões de CS2 baseadas em dados" },
      { property: "og:description", content: "Probabilidades calculadas a partir de dados competitivos reais, com origem e horário de cada informação." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const PRINCIPLES = [
  { icon: Scale, title: "Independente de odds", text: "As probabilidades vêm só de dados competitivos. Odds informadas por você ficam numa comparação separada." },
  { icon: Database, title: "Origem em cada número", text: "Toda partida e estatística mostra fonte, link e horário de coleta. Sem dados? Mostramos que faltam." },
  { icon: BarChart3, title: "Modelo transparente", text: "BO1, BO3 e BO5 calculados mapa a mapa. Cada previsão é registrada antes do jogo e avaliada depois." },
  { icon: ShieldAlert, title: "Coleta responsável", text: "Somente fontes autorizadas. Sem contornar bloqueios, CAPTCHA ou termos de uso." },
];

function Landing() {
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
        <Brand />
        <Button asChild variant="outline" size="sm">
          <Link to="/auth">Entrar</Link>
        </Button>
      </header>

      <section className="relative overflow-hidden">
        <img
          src={heroImg}
          alt=""
          width={1600}
          height={912}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-hero" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-transparent" />
        <div className="relative mx-auto max-w-7xl px-6 pb-24 pt-20 md:pt-32">
          <p className="label-caps mb-4 text-primary">Inteligência competitiva · Counter-Strike 2</p>
          <h1 className="max-w-3xl text-4xl font-bold leading-[1.05] md:text-6xl">
            Probabilidades de vitória <span className="text-signal">calculadas</span>, não palpites.
          </h1>
          <p className="mt-6 max-w-xl text-base text-muted-foreground md:text-lg">
            Força relativa ajustada por adversário, map pool, elenco atual e formato da série — com a origem de cada dado à vista.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <Button asChild variant="signal" size="lg">
              <Link to="/auth">Acessar a plataforma</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-4 px-6 pb-24 md:grid-cols-2 lg:grid-cols-4">
        {PRINCIPLES.map(({ icon: Icon, title, text }) => (
          <div key={title} className="rounded-xl border bg-card p-6 shadow-card">
            <Icon className="mb-4 size-5 text-primary" />
            <h3 className="mb-2 font-semibold">{title}</h3>
            <p className="text-sm text-muted-foreground">{text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
