import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AppShell, PageHeader } from "@/components/app-shell";
import { ArenaPickHistory } from "@/components/arena-pick-history";
import { currentUserQuery } from "@/lib/queries";
import { DEFAULT_TZ } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/meus-palpites")({
  head: () => ({
    meta: [
      { title: "Meus Palpites (My Bets) | 7x Intelligence" },
      {
        name: "description",
        content:
          "Seus palpites virtuais na Prediction Arena: pendentes, vitórias, derrotas e anulados, com placar oficial.",
      },
      { property: "og:title", content: "Meus Palpites (My Bets) | 7x Intelligence" },
      {
        property: "og:description",
        content: "Histórico privado dos seus palpites virtuais em Coins no 7x Intelligence.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyBetsPage,
});

function MyBetsPage() {
  const me = useQuery(currentUserQuery).data;
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;
  return (
    <AppShell>
      <PageHeader
        eyebrow="My Bets"
        title="Meus Palpites"
        description="Só você vê esta lista. Palpites são registrados pelo servidor antes do jogo, não podem ser editados e são liquidados pelo placar oficial. Coins são virtuais, sem dinheiro real."
      />
      <ArenaPickHistory tz={tz} />
    </AppShell>
  );
}
