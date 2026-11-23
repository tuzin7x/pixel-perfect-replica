import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { MyPolymarketView } from "@/features/operations/operations-view";

export const Route = createFileRoute("/_authenticated/operacoes/")({
  head: () => ({ meta: [{ title: "Minha Polymarket — 7x" }] }),
  component: () => (
    <AppShell>
      <MyPolymarketView />
    </AppShell>
  ),
});
