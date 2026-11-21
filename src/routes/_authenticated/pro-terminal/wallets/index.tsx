import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell, PageHeader } from "@/components/app-shell";
import { WalletListView } from "@/components/pro-terminal/wallet-list-view";
import { ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/_authenticated/pro-terminal/wallets/")({
  head: () => ({
    meta: [
      { title: "Wallet Tracker — Pro Terminal" },
      { name: "description", content: "Monitoramento de carteiras públicas da Polymarket." },
    ],
  }),
  component: WalletTrackerPage,
});

function WalletTrackerPage() {
  return (
    <AppShell>
      <Link
        to='/_authenticated/pro-terminal'
        className='mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground'
      >
        <ArrowLeft className='size-4' />
        Voltar ao dashboard
      </Link>
      <WalletListView />
    </AppShell>
  );
}