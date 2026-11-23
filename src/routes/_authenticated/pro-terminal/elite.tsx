import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { EliteWalletsView } from "@/features/terminal/components/elite-wallets-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/elite")({
  head: () => ({ meta: [{ title: "Carteiras para seguir — Fixers" }, { name: "description", content: "Carteiras com lucro comprovado na Polymarket entrando em jogos de CS2." }] }),
  component: ElitePage,
});

function ElitePage() {
  return (
    <AppShell wide>
      <EliteWalletsView />
    </AppShell>
  );
}
