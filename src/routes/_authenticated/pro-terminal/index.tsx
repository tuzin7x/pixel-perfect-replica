import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell, PageHeader } from "@/components/app-shell";
import { DashboardView } from "@/features/terminal/components/dashboard-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/")({
  head: () => ({
    meta: [
      { title: 'Terminal Pro — 7x Intelligence' },
      { name: 'description', content: "Radar de Anomalias, Rastreador de Carteiras e análise avançada de mercados CS2/Polymarket." },
      { property: 'og:title', content: 'Terminal Pro — 7x Intelligence' },
      { property: 'og:description', content: 'Central de inteligência privada para CS2 e mercados públicos.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: ProTerminal,
});

function ProTerminal() {
  return (
    <AppShell>
      <PageHeader
        title='Terminal Pro'
        eyebrow='Central de Inteligência Privada'
        description='Monitoramento de mercados CS2 e Polymarket, tracking de carteiras e análise de anomalias.'
      />

      <DashboardView />
    </AppShell>
  );
}
