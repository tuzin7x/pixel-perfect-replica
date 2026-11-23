import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { FixersGamesView } from "@/features/terminal/components/fixers-games";

export const Route = createFileRoute("/_authenticated/pro-terminal/jogos")({
  head: () => ({ meta: [{ title: "Ao vivo — Fixers" }, { name: "description", content: "Partidas ao vivo e próximas com mercado na Polymarket e quem está apostando." }] }),
  component: JogosPage,
});

function JogosPage() {
  return (
    <AppShell wide>
      <FixersGamesView />
    </AppShell>
  );
}
