import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime, DEFAULT_TZ } from "@/lib/format";

export function TerminalToolbar({
  placeholder,
  search,
  onSearch,
  refreshing,
  onRefresh,
  children,
}: {
  placeholder: string;
  search: string;
  onSearch: (value: string) => void;
  refreshing: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        aria-label={placeholder}
        placeholder={placeholder}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        className="w-full sm:w-72"
      />
      {children}
      <Button variant="outline" size="sm" disabled={refreshing} onClick={onRefresh}>
        <RefreshCw
          className={refreshing ? "mr-2 size-4 animate-spin" : "mr-2 size-4"}
          aria-hidden="true"
        />
        Atualizar
      </Button>
    </div>
  );
}

export function TerminalState({
  loading,
  error,
  empty,
  noun,
}: {
  loading: boolean;
  error: boolean;
  empty: boolean;
  noun: string;
}) {
  if (error)
    return (
      <p role="alert" className="text-destructive">
        Não foi possível carregar {noun}. Tente atualizar.
      </p>
    );
  if (loading)
    return (
      <p role="status" className="text-muted-foreground">
        Carregando {noun}...
      </p>
    );
  if (empty)
    return <p className="text-muted-foreground">Nenhum resultado para os filtros selecionados.</p>;
  return null;
}

export function TerminalSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm text-muted-foreground">
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-foreground"
      >
        {children}
      </select>
    </label>
  );
}

export function terminalDate(iso?: string | null, timezone = DEFAULT_TZ) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "—";
  try {
    return formatDateTime(iso, timezone);
  } catch {
    return formatDateTime(iso, DEFAULT_TZ);
  }
}
export const terminalStatus = (status: string) =>
  ({
    live: "Ao vivo",
    upcoming: "Próxima",
    finished: "Encerrada",
    cancelled: "Cancelada",
    postponed: "Adiada",
  })[status] ?? "Não informado";
export const terminalMatchName = (match: any) =>
  [match?.team1?.name ?? match?.team1_name, match?.team2?.name ?? match?.team2_name]
    .filter(Boolean)
    .join(" vs ") || "Equipes não vinculadas";
export function MatchLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link
      to="/pro-terminal/matches/$matchId"
      params={{ matchId: id }}
      className="font-semibold hover:underline"
    >
      {children}
    </Link>
  );
}
export function WalletLink({ address, children }: { address: string; children: ReactNode }) {
  return (
    <Link
      to="/pro-terminal/wallets/$address"
      params={{ address }}
      className="break-all hover:underline"
    >
      {children}
    </Link>
  );
}
