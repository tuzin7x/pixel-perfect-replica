import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell, PageHeader } from '@/components/app-shell';
import { DashboardView } from '@/components/pro-terminal/dashboard-view';

export const Route = createFileRoute('/_authenticated/pro-terminal/')({
  head: () => ({
    meta: [
      { title: 'Pro Terminal — 7x Intelligence' },
      { name: 'description', content: "Anomaly Radar, Wallet Tracker e análise avançada de mercados CS2/Polymarket." },
      { property: 'og:title', content: 'Pro Terminal — 7x Intelligence' },
      { property: 'og:description', content: 'Central de inteligência privada para CS2 e mercados públicos.' },
    ],
  }),
  component: ProTerminal,
});

function ProTerminal() {
  return (
    <AppShell>
      <PageHeader
        title='Pro Terminal'
        eyebrow='Central de Inteligência Privada'
        description='Monitoramento de mercados CS2 e Polymarket, tracking de carteiras e análise de anomalias.'
      />

      <DashboardView />
    </AppShell>
  );
}
