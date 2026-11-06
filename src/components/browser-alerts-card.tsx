import { BellRing } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useBrowserAlertsToggle } from "@/lib/use-browser-alerts";

/** Opt-in system notifications for new picks/results while the site is open. */
export function BrowserAlertsCard() {
  const t = useBrowserAlertsToggle();
  return (
    <Card className="mt-6 max-w-xl space-y-3 p-6">
      <div className="flex items-center gap-2"><BellRing className="size-4 text-primary" /><h2 className="font-semibold">Alertas no navegador</h2></div>
      <p className="text-sm text-muted-foreground">
        Receba um aviso do sistema quando sair um palpite forte do 7x ou um palpite seu for liquidado, mesmo com o site em outra aba ou minimizado.
        Para receber como aplicativo, instale o 7x pelo menu do navegador ("Instalar app" / "Adicionar à tela inicial").
      </p>
      {!t.supported ? <p className="text-sm text-warning">Este navegador não suporta notificações.</p> : (
        <div className="flex items-center gap-3">
          <Button variant={t.enabled ? "outline" : "default"} onClick={() => void t.toggle()}>{t.enabled ? "Desativar alertas" : "Ativar alertas"}</Button>
          {t.perm === "denied" && <span className="text-xs text-destructive">Permissão bloqueada: libere as notificações nas configurações do navegador.</span>}
          {t.enabled && <span className="text-xs text-success">Ativado neste navegador.</span>}
        </div>
      )}
    </Card>
  );
}
