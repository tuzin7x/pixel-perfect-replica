import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { AlertCenterView } from "@/features/terminal/components/alert-center-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/alertas/")({
  head: () => ({ meta: [{ title: "Central de alertas — 7x" }] }),
  component: () => (
    <AppShell>
      <AlertCenterView />
    </AppShell>
  ),
});
