import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { readMatchDetail, readMatchTrades, readMatchAnomalies } from "@/lib/pro-terminal-readers";
import { terminalKeys, terminalMoney, terminalWalletName } from "@/lib/pro-terminal-view";
import { useTerminalPreferences } from "@/lib/use-terminal-preferences";
import {
  TerminalState,
  WalletLink,
  terminalMatchName,
  terminalDate,
  terminalStatus,
} from "./terminal-shared";

import { MarketEvidencePanel } from "./market-evidence-panel";
import { useVerifiedTerminalLinks } from "./use-verified-terminal-links";

export function MatchAnalysisView({ matchId }: { matchId: string }) {
  const { polling, timezone } = useTerminalPreferences();
  const options = {
    staleTime: 30_000,
    refetchInterval: polling,
    refetchIntervalInBackground: false,
  };
  const detail = useQuery({
    queryKey: [...terminalKeys.all, "match", matchId],
    queryFn: ({ signal }) => readMatchDetail(supabase, matchId, signal),
    ...options,
  });
  const verified = useVerifiedTerminalLinks();
  const conditions = [
    ...new Set(
      [
        ...(detail.data?.marketLinks ?? []),
        ...(verified?.links.filter((l) => l.match_id === matchId) ?? []),
      ].map((l) => l.condition_id),
    ),
  ].sort();
  const trades = useQuery({
    queryKey: [...terminalKeys.all, "match-trades", matchId, conditions],
    enabled: !!detail.data?.match && conditions.length > 0,
    queryFn: async ({ signal }) => {
      if (conditions.length > 10) throw new Error("Há mais mercados do que o limite desta tela.");
      const rows = await Promise.all(
        conditions.map((cid) => readMatchTrades(supabase, cid, 200, signal)),
      );
      return rows.flat().sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    },
    ...options,
  });
  const anomalies = useQuery({
    queryKey: [...terminalKeys.all, "match-anomalies", matchId, conditions],
    enabled: !!detail.data?.match,
    queryFn: ({ signal }) => readMatchAnomalies(supabase, matchId, signal, conditions),
    ...options,
  });
  const match = detail.data?.match;
  return (
    <div className="space-y-6">
      <Button
        variant="outline"
        disabled={detail.isFetching || trades.isFetching || anomalies.isFetching}
        onClick={() => {
          void detail.refetch();
          if (conditions.length && match) void trades.refetch();
          if (match) void anomalies.refetch();
        }}
      >
        Atualizar
      </Button>
      <TerminalState
        loading={detail.isPending}
        error={detail.isError}
        empty={!match}
        noun="partida"
      />
      {match && (
        <>
          <Card className="space-y-2 p-4">
            <h2 className="text-xl font-bold">{terminalMatchName(match)}</h2>
            <p className="text-sm text-muted-foreground">
              {match.tournament_name} · {terminalStatus(match.status)} ·{" "}
              {terminalDate(match.scheduled_at, timezone)}
            </p>
            <p>
              {detail.data?.anomalyScore
                ? `Pontuação de anomalia: ${detail.data.anomalyScore.score}/100`
                : "Sem pontuação de anomalia registrada."}
            </p>
          </Card>
          <MarketEvidencePanel
            key={matchId}
            matchId={matchId}
            team1={match.team1_name || match.team1?.name || "Equipe 1"}
            team2={match.team2_name || match.team2?.name || "Equipe 2"}
            timezone={timezone}
          />
          <Card className="space-y-3 p-4">
            <h3 className="font-semibold">Negociações vinculadas</h3>
            <p className="text-xs text-muted-foreground">
              Até 200 negociações recentes por mercado, no máximo 10 mercados. Atividade atípica não
              comprova manipulação nem prevê o vencedor.
            </p>
            {!conditions.length ? (
              <p>
                Nenhum mercado confirmado para esta partida. O Fluxo de Mercado permite verificar os
                vínculos do calendário CS2.
              </p>
            ) : (
              <TerminalState
                loading={trades.isPending}
                error={trades.isError}
                empty={!trades.data?.length}
                noun="negociações"
              />
            )}
            {trades.data?.map((t) => (
              <div key={t.id} className="rounded-md border p-3 text-sm">
                {t.wallet?.address ? (
                  <WalletLink address={t.wallet.address}>{terminalWalletName(t.wallet)}</WalletLink>
                ) : (
                  <span>Carteira não vinculada</span>
                )}
                <p>
                  {t.side === "BUY" ? "Compra" : "Venda"} · {t.outcome} ·{" "}
                  {terminalMoney(t.value_usd)} · {terminalDate(t.timestamp, timezone)}
                </p>
              </div>
            ))}
          </Card>
          <Card className="space-y-3 p-4">
            <h3 className="font-semibold">Anomalias não resolvidas</h3>
            <TerminalState
              loading={anomalies.isPending}
              error={anomalies.isError}
              empty={!anomalies.data?.length}
              noun="anomalias"
            />
            {anomalies.data?.map((a) => (
              <p key={a.id} className="text-sm">
                Pontuação: {a.score}/100 · {terminalDate(a.detected_at, timezone)}
              </p>
            ))}
          </Card>
        </>
      )}
    </div>
  );
}
