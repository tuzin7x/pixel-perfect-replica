import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { AnomalyRadarView } from '@/features/terminal/components/anomaly-radar-view';
import { ArrowLeft } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/pro-terminal/anomaly/')({
  head: () => ({
    meta: [
      { title: 'Radar de Anomalias — Terminal Pro' },
      { name: 'description', content: "Detecção de anomalias em trades de carteiras." },
      { "property": "og:title", "content": "Radar de Anomalias — Terminal Pro" },
      { "property": "og:description", "content": "Detecção de anomalias em trades de carteiras." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: AnomalyPage,
});

function AnomalyPage() {
  return (
    <AppShell>
      <Link
        to='/pro-terminal'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar ao dashboard
      </Link>
      <AnomalyRadarView />
    </AppShell>
  );
}
