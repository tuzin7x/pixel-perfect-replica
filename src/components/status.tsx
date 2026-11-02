import type { ReactNode } from "react";
import { AlertTriangle, CircleDashed, CircleSlash, Database, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ImplState } from "@/lib/implementation-status";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-surface/50 px-6 py-10 text-center",
        className,
      )}
    >
      <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        {icon ?? <Database className="size-5" />}
      </div>
      <div className="space-y-1">
        <p className="font-display text-sm font-semibold">{title}</p>
        {description && <p className="mx-auto max-w-md text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

const SOURCE_STATUS: Record<string, { label: string; variant: "success" | "warning" | "danger" | "muted" | "info" }> = {
  connected: { label: "Conectada", variant: "success" },
  pending_config: { label: "Aguardando configuração", variant: "warning" },
  blocked: { label: "Bloqueada (sem licença)", variant: "danger" },
  error: { label: "Erro", variant: "danger" },
  disabled: { label: "Desativada", variant: "muted" },
};

export function SourceStatusBadge({ status }: { status: string }) {
  const s = SOURCE_STATUS[status] ?? { label: status, variant: "muted" as const };
  return <Badge variant={s.variant}>{s.label}</Badge>;
}

const IMPL: Record<ImplState, { label: string; variant: "success" | "warning" | "muted"; icon: ReactNode }> = {
  done: { label: "Implementado", variant: "success", icon: null },
  pending_integration: { label: "Integração pendente", variant: "warning", icon: <AlertTriangle className="mr-1 size-3" /> },
  not_started: { label: "Não desenvolvido", variant: "muted", icon: <CircleDashed className="mr-1 size-3" /> },
};

export function ImplBadge({ state }: { state: ImplState }) {
  const s = IMPL[state];
  return (
    <Badge variant={s.variant}>
      {s.icon}
      {s.label}
    </Badge>
  );
}

export function NoticeBar({ tone = "info", children }: { tone?: "info" | "warning"; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3 text-sm",
        tone === "warning" ? "border-warning/30 bg-warning/5 text-warning" : "border-info/30 bg-info/5 text-info",
      )}
    >
      {tone === "warning" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <Info className="mt-0.5 size-4 shrink-0" />}
      <div className="text-foreground/90">{children}</div>
    </div>
  );
}

export function NotBuilt({ stage, what }: { stage: number; what: string }) {
  return (
    <EmptyState
      icon={<CircleSlash className="size-5" />}
      title={`${what} — ainda não desenvolvido`}
      description={`Previsto para a Etapa ${stage}. Nada é exibido aqui até existir cálculo real com dados de fonte autorizada.`}
    />
  );
}

export function SectionTitle({ eyebrow, title, right }: { eyebrow?: string; title: string; right?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        {eyebrow && <p className="label-caps text-primary">{eyebrow}</p>}
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      {right}
    </div>
  );
}
