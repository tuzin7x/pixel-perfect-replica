import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { CopytradeView } from "@/features/operations/operations-view";

export const Route = createFileRoute("/_authenticated/operacoes/copytrade")({
  head: () => ({ meta: [{ title: "Copytrade — 7x" }] }),
  component: () => (
    <AppShell>
      <CopytradeView />
    </AppShell>
  ),
});
