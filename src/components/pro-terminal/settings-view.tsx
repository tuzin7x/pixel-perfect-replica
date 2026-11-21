import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RefreshCw, Activity, Database, Bell, Clock, Users, AlertCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { readWatchedWallets } from "@/lib/pro-terminal-readers";

/**
 * Settings View for Terminal Pro
 * Includes wallet settings, monitoring configuration
 */
export function SettingsView() {
  const walletsQuery = useQuery({
    queryKey: ["watchedWallets"],
    queryFn: () => readWatchedWallets(supabase),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const wallets = walletsQuery.data ?? [];
  const watchedCount = wallets.filter((w: any) => w.is_watched).length;
  const autoDiscoveredCount = wallets.filter((w: any) => w.source === "automatic").length;

  return (
    <div className="space-y-6">
      {/* Wallet Tracking Settings */}
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Rastreamento de Carteiras</h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Ativar Monitoramento</Label>
              <p className="text-xs text-muted-foreground">
                Coleta automática de negociações da Polymarket
              </p>
            </div>
            <Switch defaultChecked={true} />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Auto-discovery</Label>
              <p className="text-xs text-muted-foreground">
                Descobre novas carteiras automaticamente
              </p>
            </div>
            <Switch defaultChecked={true} />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Alertas em tempo real</Label>
              <p className="text-xs text-muted-foreground">
                Notificações quando há atividade significativa
              </p>
            </div>
            <Switch defaultChecked={true} />
          </div>

          <div>
            <Label className="text-sm font-medium mb-1.5 block">Intevalo de atualização</Label>
            <Select defaultValue="30">
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10 segundos</SelectItem>
                <SelectItem value="30">30 segundos</SelectItem>
                <SelectItem value="60">1 minuto</SelectItem>
                <SelectItem value="120">2 minutos</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {/* Wallet Watchlist */}
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Lista de Carteiras Acompanhadas</h3>
        <div className="space-y-3">
          {wallets.slice(0, 5).map((w: any, idx: number) => (
            <WatchlistItem
              key={w.address}
              address={w.address}
              label={w.alias || "Sem alias"}
              source={w.source}
              trades={w.analytics?.total_trades || 0}
              volume={w.analytics?.total_buy_volume || "0"}
            />
          ))}
          {wallets.length > 5 && (
            <p className="text-xs text-muted-foreground">
              +{wallets.length - 5} mais carteiras
            </p>
          )}
          <Button variant="outline" className="w-full">
            + Adicionar carteira
          </Button>
        </div>
      </Card>

      {/* Anomaly Settings */}
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Detecção de Anomalias</h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Habilitar Radar de Anomalias</Label>
              <p className="text-xs text-muted-foreground">
                Calcula scores de anomalia automaticamente
              </p>
            </div>
            <Switch defaultChecked={true} />
          </div>

          <div>
            <Label className="text-sm font-medium mb-1.5 block">Limite mínimo</Label>
            <Select defaultValue="65">
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="50">50 (sensível)</SelectItem>
                <SelectItem value="65">65 (padrão)</SelectItem>
                <SelectItem value="80">80 (restritivo)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="bg-muted/50 p-3 rounded-md">
            <p className="text-xs font-medium mb-1">Configurações avançadas</p>
            <ul className="text-xs text-muted-foreground space-y-1">
              <li>• Limite de operação grande: US$ 10.000</li>
              <li>• Multiplicador de volume: 3x o habitual</li>
              <li>• Janela de operações repetidas: 5 minutos</li>
            </ul>
          </div>
        </div>
      </Card>

      {/* Data & Monitoring Status */}
      <Card className="p-4">
        <h3 className="font-semibold mb-3">Status da Conexão</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="flex items-center gap-3 p-3 bg-muted/30 rounded-lg">
            <Activity className="size-5 text-blue-500" />
            <div>
              <p className="font-medium">API Polymarket</p>
              <p className="text-xs text-muted-foreground">Conectado</p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-3 bg-muted/30 rounded-lg">
            <Database className="size-5 text-green-500" />
            <div>
              <p className="font-medium">Banco de Dados</p>
              <p className="text-xs text-muted-foreground">
                {walletsQuery.isFetching ? "Sincronizando..." : "Sincronizado há 2 min"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-3 bg-muted/30 rounded-lg">
            <Users className="size-5 text-purple-500" />
            <div>
              <p className="font-medium">Carteiras</p>
              <p className="text-xs text-muted-foreground">
                {watchedCount} watchlist, {autoDiscoveredCount} auto-descobertas
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Actions */}
      <div className="flex gap-2">
        <Button variant="outline">
          <RefreshCw className="mr-2 size-4" />
          Forçar sincronização
        </Button>
        <Button>
          Salvar Configurações
        </Button>
      </div>
    </div>
  );
}

interface WatchlistItemProps {
  address: string;
  label: string;
  source: "manual" | "automatic";
  trades: number;
  volume: string;
}

function WatchlistItem({ address, label, source, trades, volume }: WatchlistItemProps) {
  const volNum = parseFloat(volume) || 0;
  const formattedVol = volNum >= 1000000 ? `$${(volNum / 1000000).toFixed(1)}M` : volNum >= 1000 ? `$${(volNum / 1000).toFixed(0)}K` : `$${volNum}`;

  return (
    <div className="border rounded-lg p-3">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-xs truncate">{address}</span>
            <Badge variant={source === "manual" ? "default" : "secondary"} className="text-xs">
              {source === "manual" ? "Manual" : "Auto"}
            </Badge>
          </div>
          <p className="text-sm font-medium truncate">
            {label}
          </p>
          <div className="flex items-center gap-4 text-xs text-muted-foreground mt-1">
            <span>{trades} trades</span>
            <span>Volume: {formattedVol}</span>
          </div>
        </div>
        <Button variant="ghost" size="sm">
          Ver perfil
        </Button>
      </div>
    </div>
  );
}