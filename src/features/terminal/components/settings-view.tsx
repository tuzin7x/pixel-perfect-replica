import { useEffect, useState } from "react";
import { OpsControlPanel } from "./ops-control-panel";
import { LatencyTargetSetting } from "./latency-target-setting";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { addWatchedTerminalWallet, getTerminalSyncStatus, readWatchedTerminalWallets } from "@/lib/pro-terminal.functions";
import { validateTerminalWallet } from "@/lib/pro-terminal-contracts";
import { terminalKeys, terminalWalletName } from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import { normalizeLargeTradeThreshold } from "@/features/terminal/lib/terminal-large-movements";
import { TerminalSelect, TerminalState, WalletLink, terminalDate } from "./terminal-shared";

export function SettingsView() {
  const client = useQueryClient();
  const { preferences, polling, save, isAdmin, timezone } = useTerminalPreferences();
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState(preferences),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false),
    [address, setAddress] = useState(""),
    [alias, setAlias] = useState(""),
    [saving, setSaving] = useState(false);
  const addWallet = useServerFn(addWatchedTerminalWallet),
    getStatus = useServerFn(getTerminalSyncStatus),
    readWatched = useServerFn(readWatchedTerminalWallets);
  useEffect(() => {
    if (!dirty) setDraft(preferences);
  }, [preferences, dirty]);
  const wallets = useQuery({
    queryKey: terminalKeys.watched,
    queryFn: () => readWatched(),
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  const status = useQuery({
    queryKey: [...terminalKeys.all, "sync-status"],
    queryFn: () => getStatus(),
    enabled: isAdmin,
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  });
  async function submitWallet(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    setError("");
    try {
      const data = validateTerminalWallet({ address, alias });
      setSaving(true);
      await addWallet({
        data: { address: data.address, ...(data.alias ? { alias: data.alias } : {}) },
      });
      await client.invalidateQueries({ queryKey: terminalKeys.all });
      setAddress("");
      setAlias("");
      setFormOpen(false);
      setMessage("Carteira adicionada à lista de acompanhamento.");
    } catch {
      setError(
        "Não foi possível adicionar a carteira. Confira o endereço e tente novamente com uma conta administradora.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="space-y-6">
      <OpsControlPanel />
      <LatencyTargetSetting />
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <Card className="space-y-4 p-4">
        <h3 className="font-semibold">Preferências deste navegador</h3>
        <p className="text-sm text-muted-foreground">
          Estas opções controlam a exibição do terminal para a sua conta. A coleta é executada no
          servidor.
        </p>
        <label className="flex items-center justify-between gap-3">
          Atualização automática da tela
          <Switch
            checked={draft.autoRefresh}
            onCheckedChange={(v) => {
              setDirty(true);
              setDraft((d) => ({ ...d, autoRefresh: v }));
            }}
            aria-label="Atualização automática da tela"
          />
        </label>
        <TerminalSelect
          label="Intervalo de atualização"
          value={String(draft.intervalMs)}
          onChange={(v) => {
            setDirty(true);
            setDraft((d) => ({ ...d, intervalMs: Number(v) }));
          }}
        >
          <option value="30000">30 segundos</option>
          <option value="60000">1 minuto</option>
          <option value="120000">2 minutos</option>
        </TerminalSelect>
        <TerminalSelect
          label="Pontuação mínima no radar"
          value={String(draft.minScore)}
          onChange={(v) => {
            setDirty(true);
            setDraft((d) => ({ ...d, minScore: Number(v) }));
          }}
        >
          <option value="0">Todas</option>
          <option value="50">50</option>
          <option value="65">65</option>
          <option value="80">80</option>
        </TerminalSelect>
        <label className="block space-y-1 text-sm">
          <span>Valor mínimo de relevância (USD)</span>
          <Input
            className="max-w-48"
            type="number"
            min="0.01"
            step="0.01"
            value={Number.isFinite(draft.minTradeUsd) ? draft.minTradeUsd : ""}
            onChange={(event) => {
              setDirty(true);
              const minTradeUsd = event.currentTarget.valueAsNumber;
              setDraft((current) => ({ ...current, minTradeUsd }));
            }}
          />
          <span className="block text-xs text-muted-foreground">
            Uma operação ou entrada observada no mesmo mercado. O padrão é US$ 1.000.
          </span>
        </label>
        <Button
          onClick={() => {
            setError("");
            setMessage("");
            if (normalizeLargeTradeThreshold(draft.minTradeUsd) !== draft.minTradeUsd) {
              setError("Informe um valor positivo em dólares com até duas casas decimais.");
              return;
            }
            try {
              save(draft);
              setDirty(false);
              setMessage("Preferências salvas neste navegador.");
            } catch {
              setError(
                "Não foi possível salvar. Verifique se o armazenamento do navegador está disponível e se você está conectado.",
              );
            }
          }}
        >
          Salvar configurações
        </Button>
      </Card>
      <Card className="space-y-4 p-4">
        <h3 className="font-semibold">Lista de carteiras acompanhadas</h3>
        <TerminalState
          loading={wallets.isPending}
          error={wallets.isError}
          empty={!wallets.data?.length}
          noun="carteiras acompanhadas"
        />
        {wallets.data?.map((w) => (
          <div key={w.id} className="space-y-1 rounded-md border p-3">
            <WalletLink address={w.address}>{terminalWalletName(w)}</WalletLink>
            <p className="break-all font-mono text-xs text-muted-foreground">{w.address}</p>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Até 100 carteiras acompanhadas mais recentes. A lista é global; alterações exigem uma
          conta administradora.
        </p>
        {isAdmin && (
          <Button variant="outline" aria-expanded={formOpen} onClick={() => setFormOpen((v) => !v)}>
            {formOpen ? "Cancelar" : "+ Adicionar carteira"}
          </Button>
        )}
        {isAdmin && formOpen && (
          <form onSubmit={submitWallet} className="space-y-3">
            <label className="block text-sm">
              Endereço
              <Input
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="0x..."
                autoComplete="off"
                spellCheck={false}
                maxLength={42}
              />
            </label>
            <label className="block text-sm">
              Apelido (opcional)
              <Input value={alias} onChange={(e) => setAlias(e.target.value)} maxLength={80} />
            </label>
            <Button type="submit" disabled={saving}>
              {saving ? "Adicionando..." : "Confirmar carteira"}
            </Button>
          </form>
        )}
      </Card>
      <Card className="space-y-3 p-4">
        <h3 className="font-semibold">Última execução do coletor</h3>
        {!isAdmin ? (
          <p className="text-sm text-muted-foreground">
            Registros operacionais restritos a administradores.
          </p>
        ) : status.isError ? (
          <p role="alert" className="text-destructive">
            Não foi possível consultar a execução.
          </p>
        ) : status.data ? (
          <>
            <p>
              {status.data.status === "success"
                ? "Concluída"
                : status.data.status === "running"
                  ? "Iniciada"
                  : status.data.status === "error"
                    ? "Falhou"
                    : status.data.status === "deferred"
                      ? "Adiada"
                      : status.data.status === "interrupted"
                        ? "Sem confirmação de término"
                        : "Parcial"}
            </p>
            <p className="text-sm">
              {terminalDate(status.data.created_at, timezone)} · duração:{" "}
              {status.data.duration_ms ?? "—"} ms
            </p>
            {status.data.metrics && status.data.completed_at && (
              <>
                <p className="text-sm text-muted-foreground">
                  Encerrada em {terminalDate(status.data.completed_at, timezone)}
                </p>
                <dl className="grid gap-3 sm:grid-cols-3 text-sm">
                  <div>
                    <dt className="text-muted-foreground">Mercados consultados</dt>
                    <dd>
                      {status.data.metrics.marketsProcessed ?? "—"} de{" "}
                      {status.data.metrics.marketsAvailable ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Carteiras processadas</dt>
                    <dd>{status.data.metrics.walletsProcessed ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Carteiras descobertas no recorte</dt>
                    <dd>{status.data.metrics.walletsDiscovered ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Negociações gravadas</dt>
                    <dd>
                      {status.data.metrics.tradesInserted ?? "—"} de{" "}
                      {status.data.metrics.tradesReceived ?? "—"} recebidas
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Negociações duplicadas</dt>
                    <dd>{status.data.metrics.tradesSkipped ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Problemas registrados</dt>
                    <dd>{status.data.metrics.errors ?? "—"}</dd>
                  </div>
                </dl>
                {status.data.metrics.stoppedByDeadline && (
                  <p className="text-xs text-muted-foreground">
                    A execução atingiu o limite de tempo e deixou dados pendentes.
                  </p>
                )}
                {(status.data.diagnostics?.stalledRuns ?? 0) >= 2 && (
                  <p role="alert" className="text-xs font-semibold text-red-300">
                    {status.data.diagnostics.stalledRuns} das últimas 5 rodadas tiveram erro e não gravaram operações.
                  </p>
                )}
                {status.data.diagnostics?.checkpointBytes != null && (
                  <p className="text-xs text-muted-foreground">Estado interno da coleta: {Math.round(status.data.diagnostics.checkpointBytes / 1000)} KB (limite 4 MB, poda automática).</p>
                )}
                {status.data.latency && (
                  <p className="text-xs text-muted-foreground">
                    Mediana em ms · Fonte {status.data.latency.source.p50 ?? "—"} · Ingestão{" "}
                    {status.data.latency.ingestion.p50 ?? "—"} · Processamento{" "}
                    {status.data.latency.processing.p50 ?? "—"}. Disponibilidade no Terminal ainda
                    sem medição.
                  </p>
                )}
              </>
            )}
          </>
        ) : (
          <p>{status.isPending ? "Consultando..." : "Nenhuma execução registrada."}</p>
        )}
        <Button
          variant="outline"
          disabled={wallets.isFetching || status.isFetching}
          onClick={() => void client.invalidateQueries({ queryKey: terminalKeys.all })}
        >
          Atualizar dados
        </Button>
      </Card>
    </div>
  );
}
