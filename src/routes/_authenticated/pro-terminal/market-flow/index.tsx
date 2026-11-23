import { createFileRoute } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { MarketFlowView } from '@/features/terminal/components/market-flow-view';
import { MoneyFlowBoard } from '@/features/terminal/components/money-flow-story';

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
      <MoneyFlowBoard />
      <details className='mt-8 rounded-2xl border border-border/60 bg-card/40 p-4'>
        <summary className='cursor-pointer text-sm font-semibold text-muted-foreground'>Dados técnicos: todas as condições, filtros por fase e operações brutas</summary>
        <div className='mt-4'><MarketFlowView /></div>
      </details>
    </AppShell>
  );
}
