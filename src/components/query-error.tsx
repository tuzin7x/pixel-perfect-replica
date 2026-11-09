import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { friendlyErrorMessage } from "@/lib/friendly-error";
import { cn } from "@/lib/utils";

/**
 * The one error state for a component that reads data (designer v1): what failed, why in plain
 * pt-BR (never "Invariant failed" or a stack), that nothing was replaced by an estimate or a
 * zero, and a "Tentar de novo" button (44 px tall on phones).
 */
export function QueryErrorNotice({
  what,
  error,
  onRetry,
  retrying = false,
  className,
}: {
  /** Object of "Não foi possível carregar …", e.g. "o WinRate". */
  what: string;
  error?: unknown;
  onRetry?: (() => void) | undefined;
  retrying?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <div role="alert" className={cn("rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm", className)} data-query-error="">
      <p className="font-semibold text-foreground">Não foi possível carregar {what}.</p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {friendlyErrorMessage(error)} Nenhum número foi substituído por estimativa ou zero.
      </p>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" className="mt-2 gap-1.5" disabled={retrying} onClick={onRetry}>
          <RefreshCw className={cn("size-3.5", retrying && "animate-spin")} aria-hidden="true" />
          Tentar de novo
        </Button>
      )}
    </div>
  );
}
