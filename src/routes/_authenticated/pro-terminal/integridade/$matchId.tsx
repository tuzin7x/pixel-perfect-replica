import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { IntegrityReportView } from "@/features/terminal/components/integrity-view";
import { FinalReportCard } from "@/features/terminal/components/final-report-card";
import { isTerminalMatchId } from "@/lib/pro-terminal-contracts";

export const Route = createFileRoute("/_authenticated/pro-terminal/integridade/$matchId")({
  head: () => ({ meta: [{ title: "Relatório de integridade — Terminal Pro" }] }),
  beforeLoad: ({ params }) => {
    if (!isTerminalMatchId(params.matchId)) throw notFound();
  },
  component: IntegrityReportPage,
});

function IntegrityReportPage() {
  const { matchId } = Route.useParams();
  return (
    <AppShell>
      <Link
        to="/pro-terminal/integridade"
        className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar ao monitor
      </Link>
      <div className="mb-3"><FinalReportCard matchId={matchId.toLowerCase()} /></div>
      <IntegrityReportView matchId={matchId.toLowerCase()} />
    </AppShell>
  );
}
