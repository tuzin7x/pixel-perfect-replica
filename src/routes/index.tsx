import { createFileRoute } from "@tanstack/react-router";
import { IntelLanding } from "@/components/landing/intel-landing";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "7x Intelligence — monitor de dinheiro e match-fixing no CS2" },
      { name: "description", content: "Cada operação nos mercados de CS2 da Polymarket ligada à partida e à carteira. Entradas concentradas, contas novas e trocas de lado ao vivo." },
      { property: "og:title", content: "7x Intelligence — o dinheiro sabe antes" },
      { property: "og:description", content: "Monitor de dinheiro e de padrões suspeitos nos jogos de CS2 da Polymarket." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: IntelLanding,
});
