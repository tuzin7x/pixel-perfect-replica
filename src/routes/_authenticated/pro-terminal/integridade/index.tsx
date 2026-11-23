import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { IntegrityBoardView } from "@/features/terminal/components/integrity-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/integridade/")({
  head: () => ({ meta: [{ title: "Monitor de integridade — Terminal Pro" }] }),
  component: IntegrityBoardPage,
});

function IntegrityBoardPage() {
  return (
    <AppShell>
      <IntegrityBoardView />
    </AppShell>
  );
}
