import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { HomeView } from "@/features/home/home-view";

export const Route = createFileRoute("/_authenticated/inicio")({
  head: () => ({ meta: [{ title: "Início — 7x Intelligence" }] }),
  component: () => (
    <AppShell>
      <HomeView />
    </AppShell>
  ),
});
