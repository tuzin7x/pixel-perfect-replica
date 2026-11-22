import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { SignalEvaluationView } from "@/components/pro-terminal/signal-evaluation-view";

export const Route = createFileRoute("/_authenticated/pro-terminal/signals/validation")({
  head: () => ({ meta: [{ title: "Avaliação de sinais — Terminal Pro" }] }),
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
