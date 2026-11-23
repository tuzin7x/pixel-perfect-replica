import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { WalletListView } from "@/features/terminal/components/wallet-list-view";
import { ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/_authenticated/pro-terminal/wallets/")({
  head: () => ({
    meta: [
      { title: "Rastreador de Carteiras — 7x Intelligence" },
      { name: "description", content: "Monitoramento de carteiras públicas da Polymarket." },
      { property: "og:title", content: "Rastreador de Carteiras — 7x Intelligence" },
      { property: "og:description", content: "Monitoramento de carteiras públicas da Polymarket." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: WalletTrackerPage,
});

function WalletTrackerPage() {
  return (
    <AppShell>
      <Link
        to='/pro-terminal'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar ao dashboard
      </Link>
      <WalletListView />
    </AppShell>
  );
}
