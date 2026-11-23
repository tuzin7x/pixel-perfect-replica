import { BellRing } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useBrowserAlertsToggle } from "@/lib/use-browser-alerts";

/** Opt-in system notifications (suspicious-wallet notices) while the site is open; explains how to unblock a denied permission. */
export function BrowserAlertsCard() {
  const t = useBrowserAlertsToggle();
  return (
    <Card className="mt-6 max-w-xl space-y-3 p-6">
      <div className="flex items-center gap-2"><BellRing className="size-4 text-primary" /><h2 className="font-semibold">Alertas no navegador</h2></div>
      <p className="text-sm text-muted-foreground">
        Receba um aviso do sistema quando uma carteira suspeita entrar, sair ou trocar de lado num jogo, mesmo com o site em outra aba ou minimizado.
        Para receber como aplicativo, instale o 7x pelo menu do navegador ("Instalar app" / "Adicionar à tela inicial").
      </p>
      {!t.supported ? <p className="text-sm text-warning">Este navegador não suporta notificações.</p> : (
        <div className="flex items-center gap-3">
          <Button variant={t.enabled ? "outline" : "default"} onClick={() => void t.toggle()}>{t.enabled ? "Desativar alertas" : "Ativar alertas"}</Button>
          {t.enabled && <span className="text-xs text-success">Ativado neste navegador.</span>}
          {t.enabled && t.perm === "granted" && <Button variant="ghost" size="sm" onClick={() => { try { new Notification("7x Intelligence", { body: "Teste: os avisos de carteira suspeita vão aparecer assim." }); } catch { /* blocked */ } }}>Testar aviso</Button>}
        </div>
      )}
      {t.supported && t.perm === "denied" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm" role="alert">
          <p className="font-semibold text-destructive">O navegador está bloqueando as notificações deste site.</p>
          <p className="mt-1 text-muted-foreground">O site não consegue liberar sozinho (regra do navegador). Para liberar:</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted-foreground">
            <li>Clique no ícone de cadeado (ou de ajustes) à esquerda do endereço do site, no topo do navegador.</li>
            <li>Em <b className="text-foreground">Notificações</b>, escolha <b className="text-foreground">Permitir</b>.</li>
            <li>Recarregue a página (F5) e clique em <b className="text-foreground">Ativar alertas</b>.</li>
          </ol>
          <p className="mt-1 text-xs text-muted-foreground">No Windows, confira também se as notificações do navegador estão ligadas em Configurações › Sistema › Notificações.</p>
        </div>
      )}
    </Card>
  );
}
