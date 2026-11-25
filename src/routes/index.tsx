import { createFileRoute } from "@tanstack/react-router";
import { IntelLanding } from "@/components/landing/intel-landing";
import { getPublicMonitorStats } from "@/lib/public-monitor.functions";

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
  // The numbers come with the page (ready in the shared cache), not after it; a failure leaves the client to read them.
  loader: async ({ context }) => {
    // At most 1,5 s: the page never waits longer than that for the numbers (the client finishes the read).
    const read = (context as any).queryClient?.ensureQueryData({ queryKey: ["public_monitor_stats_v1"], queryFn: () => getPublicMonitorStats(), staleTime: 60_000 });
    try { await Promise.race([read, new Promise((r) => setTimeout(r, 1500))]); } catch { /* client read */ }
  },
  component: IntelLanding,
});
