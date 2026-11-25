import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { DailyReportView } from "@/features/terminal/components/daily-report-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/relatorio/")({
  head: () => ({ meta: [{ title: "Resultados do dia — 7x" }] }),
  component: () => (
    <AppShell wide>
      <DailyReportView />
    </AppShell>
  ),
});
