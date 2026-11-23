import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { IntegrityBoardView } from "@/features/terminal/components/integrity-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/integridade/")({
  head: () => ({ meta: [{ title: "Monitor de integridade — Terminal Pro" }] }),
  component: IntegrityBoardPage,
});

function IntegrityBoardPage() {
  return (
    <AppShell>
      <Link
        to="/pro-terminal"
        className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar à visão geral
      </Link>
      <IntegrityBoardView />
    </AppShell>
  );
}
