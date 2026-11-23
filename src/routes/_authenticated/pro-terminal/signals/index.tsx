import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { SignalCenterView } from "@/features/terminal/components/signal-center-view";
import { isTerminalMatchId } from "@/lib/pro-terminal-contracts";

export const Route = createFileRoute("/_authenticated/pro-terminal/signals/")({
  head: () => ({ meta: [{ title: "Signal Center — Terminal Pro" },
      { "name": "description", "content": "Sinais registrados do Terminal Pro com evidências de mercado e limitações." },
      { "property": "og:title", "content": "Signal Center — Terminal Pro" },
      { "property": "og:description", "content": "Sinais registrados do Terminal Pro com evidências de mercado e limitações." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ] }),
  validateSearch: (search: Record<string, unknown>) =>
    isTerminalMatchId(search.match) ? { match: search.match.toLowerCase() } : {},
  component: SignalCenterPage,
});

function SignalCenterPage() {
  const search = Route.useSearch();
  return (
    <AppShell>
      <Link
        to="/pro-terminal"
        className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar à visão geral
      </Link>
      <SignalCenterView matchId={search.match} />
    </AppShell>
  );
}
