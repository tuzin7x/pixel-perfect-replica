import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { MarketFlowView } from '@/features/terminal/components/market-flow-view';
import { ArrowLeft } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/pro-terminal/market-flow/')({
  head: () => ({
    meta: [
      { title: 'Fluxo de Mercado — Terminal Pro' },
      { name: 'description', content: "Análise de fluxo de compras e vendas em mercados CS2/Polymarket." },
      { "property": "og:title", "content": "Fluxo de Mercado — Terminal Pro" },
      { "property": "og:description", "content": "Análise de fluxo de compras e vendas em mercados CS2/Polymarket." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: MarketFlowPage,
});

function MarketFlowPage() {
  return (
    <AppShell>
      <Link
        to='/pro-terminal'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar ao dashboard
      </Link>
      <MarketFlowView />
    </AppShell>
  );
}
