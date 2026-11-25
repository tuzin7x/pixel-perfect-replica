import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { EliteWalletsView } from "@/features/terminal/components/elite-wallets-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/elite")({
  head: () => ({ meta: [{ title: "Carteiras para seguir — Fixers" }, { name: "description", content: "Carteiras elite escolhidas à mão, candidatas parecidas e as entradas delas em CS2." }] }),
  component: ElitePage,
});

function ElitePage() {
  return (
    <AppShell wide>
      <EliteWalletsView />
    </AppShell>
  );
}
