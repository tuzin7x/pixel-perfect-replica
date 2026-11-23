import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { WalletListView } from "@/features/terminal/components/wallet-list-view";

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
      <WalletListView />
    </AppShell>
  );
}
