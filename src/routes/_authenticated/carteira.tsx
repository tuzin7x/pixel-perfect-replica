import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { MyWalletView } from "@/features/operations/my-wallet-view";

export const Route = createFileRoute("/_authenticated/carteira")({
  head: () => ({ meta: [{ title: "Minha carteira — 7x" }] }),
  component: () => (
    <AppShell>
      <MyWalletView />
    </AppShell>
  ),
});
