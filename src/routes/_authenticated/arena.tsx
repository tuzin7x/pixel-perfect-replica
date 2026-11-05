import { createFileRoute } from "@tanstack/react-router";
import { AppShell, PageHeader } from "@/components/app-shell";
import { ArenaLeaderboard } from "@/components/arena-leaderboard";
import { ArenaProfileSettings } from "@/components/arena-profile-settings";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/arena")({
  head: () => ({
    meta: [
      { title: "Prediction Arena — Leaderboard | 7x Intelligence" },
      {
        name: "description",
        content:
          "Seu perfil na Prediction Arena: apelido, avatar e as patentes de Bronze a Global Elite.",
      },
      { property: "og:title", content: "Prediction Arena — Leaderboard" },
      {
        property: "og:description",
        content: "Perfil, avatar e patentes originais da Prediction Arena do 7x Intelligence.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ArenaPage,
});

function ArenaPage() {
  return (
    <AppShell>
      <PageHeader
        eyebrow="Prediction Arena"
        title="Leaderboard"
        description="Você, os outros jogadores e o 7x Bot disputando o mesmo ranking. Cada palpite liquidado dá XP: acertar com odd maior vale mais."
        right={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a href="#arena-profile">Editar meu perfil</a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href="#arena-ranks">Ver patentes</a>
            </Button>
          </div>
        }
      />
      <ArenaLeaderboard />
      <ArenaProfileSettings />
    </AppShell>
  );
}
