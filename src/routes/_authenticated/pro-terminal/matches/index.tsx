import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell, PageHeader } from '@/components/app-shell';
import { MatchesView } from '@/components/pro-terminal/matches-view';
import { ArrowLeft } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/pro-terminal/matches/')({
  head: () => ({
    meta: [
      { title: 'Partidas — Pro Terminal' },
      { name: 'description', content: "Partidas CS2 com links para mercados Polymarket." },
    ],
  }),
  component: MatchesPage,
});

function MatchesPage() {
  return (
    <AppShell>
      <Link
        to='.'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar ao dashboard
      </Link>
      <MatchesView />
    </AppShell>
  );
}
