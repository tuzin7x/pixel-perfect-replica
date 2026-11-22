import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { MatchesView } from '@/features/terminal/components/matches-view';
import { ArrowLeft } from 'lucide-react';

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
      <Link
        to='/pro-terminal'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar ao dashboard
      </Link>
      <MatchesView />
    </AppShell>
  );
}
