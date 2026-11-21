import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { readWatchedWallets } from "@/lib/pro-terminal-readers";
import { addWatchedTerminalWallet, getTerminalSyncStatus } from "@/lib/pro-terminal.functions";
import { validateTerminalWallet } from "@/lib/pro-terminal-contracts";
import { terminalKeys, terminalWalletName } from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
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
    getStatus = useServerFn(getTerminalSyncStatus);
  useEffect(() => {
    if (!dirty) setDraft(preferences);
  }, [preferences, dirty]);
  const wallets = useQuery({
    queryKey: terminalKeys.watched,
    queryFn: ({ signal }) => readWatchedWallets(supabase, signal),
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
        <Button
          onClick={() => {
            setError("");
            setMessage("");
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
                  : "Com falha ou parcial"}
            </p>
            <p className="text-sm">
              {terminalDate(status.data.created_at, timezone)} · duração:{" "}
              {status.data.duration_ms ?? "—"} ms
            </p>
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
