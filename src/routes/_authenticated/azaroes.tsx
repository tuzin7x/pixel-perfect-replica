import { createFileRoute } from "@tanstack/react-router";
import { AppShell, PageHeader } from "@/components/app-shell";
import { NoticeBar, NotBuilt } from "@/components/status";

export const Route = createFileRoute("/_authenticated/azaroes")({
  head: () => ({
    meta: [
      { title: "Detector de azarões — CS2 Intelligence" },
      { name: "description", content: "Equipes menos reconhecidas com fundamentos estatísticos para surpreender." },
      { property: "og:title", content: "Detector de azarões — CS2 Intelligence" },
      { property: "og:description", content: "Possíveis surpresas identificadas por dados competitivos, não por odds." },
    ],
  }),
  component: Underdogs,
});

function Underdogs() {
  return (
    <AppShell>
      <PageHeader
        eyebrow="Módulo"
        title="Detector de azarões"
        description="Identifica equipes com fundamentos favoráveis: forma recente, map pool, vantagens individuais, evolução após mudanças de elenco e adversário em queda."
      />
      <div className="space-y-6">
        <NoticeBar>Odds altas nunca são motivo de classificação. Cada indicação mostrará o fator estatístico que a justifica.</NoticeBar>
        <NotBuilt stage={5} what="Detector de azarões" />
      </div>
    </AppShell>
  );
}
