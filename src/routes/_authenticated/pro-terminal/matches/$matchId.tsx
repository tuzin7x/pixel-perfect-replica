import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { MatchAnalysisView } from '@/features/terminal/components/match-analysis-view';
import { ArrowLeft } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/pro-terminal/matches/$matchId')({
  head: () => ({
    meta: [
      { title: 'Análise da Partida — Terminal Pro' },
      { name: 'description', content: "Detalhes completos de análise de partida e anomalias." },
      { "property": "og:title", "content": "Análise da Partida — Terminal Pro" },
      { "property": "og:description", "content": "Detalhes completos de análise de partida e anomalias." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: MatchDetailPage,
});

function MatchDetailPage() {
  const { matchId } = Route.useParams();

  return (
    <AppShell>
      <Link
        to='/pro-terminal/matches'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar às partidas
      </Link>
      <MatchAnalysisView matchId={matchId} />
    </AppShell>
  );
}
