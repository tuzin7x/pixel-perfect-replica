import { Card } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";

interface MatchAnalysisViewProps {
  matchId: string;
}

/**
 * Análise de carteiras de uma partida.
 *
 * A versão anterior exibia uma partida, placar, carteiras e anomalias de exemplo fixos no código
 * (FaZe × G2, score 92). Isso viola a regra de nunca inventar dados (R10): até a leitura real de
 * wallet_trades / match_anomaly_scores por partida existir, a tela mostra um estado vazio explícito.
 */
export function MatchAnalysisView({ matchId }: MatchAnalysisViewProps) {
  return (
    <Card className="p-6">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 size-5 text-muted-foreground" />
        <div className="space-y-1">
          <h2 className="font-semibold">Análise de carteiras indisponível</h2>
          <p className="text-sm text-muted-foreground">
            Ainda não há dados reais de carteiras e anomalias ligados a esta partida. Nada é estimado ou simulado.
          </p>
          <p className="font-mono text-xs text-muted-foreground">Partida: {matchId}</p>
        </div>
      </div>
    </Card>
  );
}
