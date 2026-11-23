import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/app-shell';
import { WalletProfileView } from '@/features/terminal/components/wallet-profile-view';
import { ArrowLeft } from 'lucide-react';

export const Route = createFileRoute('/_authenticated/pro-terminal/wallets/$address')({
  head: () => ({
    meta: [
      { title: 'Perfil da Carteira — Terminal Pro' },
      { name: 'description', content: "Detalhes completos de análise de carteira e histórico de trades." },
      { "property": "og:title", "content": "Perfil da Carteira — Terminal Pro" },
      { "property": "og:description", "content": "Detalhes completos de análise de carteira e histórico de trades." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: WalletProfilePage,
});

function WalletProfilePage() {
  const { address } = Route.useParams();

  return (
    <AppShell>
      <Link
        to='/pro-terminal/wallets'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar às carteiras
      </Link>
      <WalletProfileView address={address} />
    </AppShell>
  );
}
