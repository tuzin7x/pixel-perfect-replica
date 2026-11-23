import { createFileRoute } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { MatchesView } from '@/features/terminal/components/matches-view';
import { MonitoredMatchesList } from '@/features/terminal/components/monitored-matches';

export const Route = createFileRoute('/_authenticated/pro-terminal/matches/')({
  head: () => ({
    meta: [
      { title: 'Partidas — Terminal Pro' },
      { name: 'description', content: "Partidas CS2 com links para mercados Polymarket." },
      { "property": "og:title", "content": "Partidas — Terminal Pro" },
      { "property": "og:description", "content": "Partidas CS2 com links para mercados Polymarket." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: MatchesPage,
});

function MatchesPage() {
  return (
    <AppShell>
      <MonitoredMatchesList />
      <details className='mt-8 rounded-2xl border border-border/60 bg-card/40 p-4'>
        <summary className='cursor-pointer text-sm font-semibold text-muted-foreground'>Dados técnicos: agenda completa, vínculos e verificação de mercados</summary>
        <div className='mt-4'><MatchesView /></div>
      </details>
    </AppShell>
  );
}
