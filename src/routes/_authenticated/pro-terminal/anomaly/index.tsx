import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { AnomalyRadarView } from '@/components/pro-terminal/anomaly-radar-view';
import { ArrowLeft } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/pro-terminal/anomaly/')({
  head: () => ({
    meta: [
      { title: 'Radar de Anomalias — Terminal Pro' },
      { name: 'description', content: "Detecção de anomalias em trades de carteiras." },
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
