import { createFileRoute } from "@tanstack/react-router";
import { IntelLanding } from "@/components/landing/intel-landing";
import { getPublicMonitorStats, type PublicMonitorStats } from "@/lib/public-monitor.functions";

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
  // The numbers come inside the server-rendered page (ready in the shared cache), at most 1,2 s of server wait; in the
  // browser (navigation back to "/") the cached numbers show at once and the read never holds the page.
  loader: async ({ context }): Promise<{ stats: PublicMonitorStats | null }> => {
    const qc = (context as any).queryClient;
    if (typeof window !== "undefined") {
      void qc?.prefetchQuery({ queryKey: ["public_monitor_stats_v1"], queryFn: () => getPublicMonitorStats(), staleTime: 60_000 });
      return { stats: qc?.getQueryData(["public_monitor_stats_v1"]) ?? null };
    }
    const stats = await Promise.race([getPublicMonitorStats().catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 1200))]);
    return { stats };
  },
  component: Landing,
});

function Landing() {
  const { stats } = Route.useLoaderData();
  return <IntelLanding initialStats={stats} />;
}
