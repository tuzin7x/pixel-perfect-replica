import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { SignalEvaluationView } from "@/features/terminal/components/signal-evaluation-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/signals/validation")({
  head: () => ({ meta: [{ title: "Avaliação de sinais — Terminal Pro" },
      { "name": "description", "content": "Avaliação dos sinais registrados do Terminal Pro, sem garantia de lucro." },
      { "property": "og:title", "content": "Avaliação de sinais — Terminal Pro" },
      { "property": "og:description", "content": "Avaliação dos sinais registrados do Terminal Pro, sem garantia de lucro." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ] }),
  component: SignalEvaluationPage,
});

function SignalEvaluationPage() {
  return (
    <AppShell>
      <Link
        to="/pro-terminal/signals"
        className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Voltar ao Signal Center
      </Link>
      <SignalEvaluationView />
    </AppShell>
  );
}
