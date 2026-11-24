import { BellRing } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { useBrowserAlertsToggle } from "@/lib/use-browser-alerts";
import { NOTICE_PREFS_EVENT, readNoticePrefs, writeNoticePrefs } from "@/lib/notice-prefs";
import type { NoticeMode } from "@/lib/engine/notice-throttle";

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
      <OnScreenNoticesChoice />
    </Card>
  );
}

/** Avisos na tela (2026-11-24): todos, só os importantes (elite ou US$ 1.000+) ou desligados; o sino guarda tudo. */
function OnScreenNoticesChoice() {
  const [p, setP] = useState(() => (typeof window === "undefined" ? { mode: "todos" as NoticeMode, muteUntil: 0 } : readNoticePrefs()));
  useEffect(() => {
    const on = () => setP(readNoticePrefs());
    window.addEventListener(NOTICE_PREFS_EVENT, on);
    return () => window.removeEventListener(NOTICE_PREFS_EVENT, on);
  }, []);
  const muted = p.muteUntil > Date.now();
  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Avisos na tela</span>
        <select value={p.mode} onChange={(e) => writeNoticePrefs({ mode: e.target.value as NoticeMode, muteUntil: 0 })}
          className="ml-auto h-9 rounded-md border border-border bg-background px-2 text-sm">
          <option value="todos">Todos (um por jogo a cada 10 min)</option>
          <option value="importantes">Só importantes (elite ou US$ 1.000+)</option>
          <option value="desligado">Desligados</option>
        </select>
      </label>
      <p className="mt-1 text-xs text-muted-foreground">
        {muted ? `Silenciados até ${new Date(p.muteUntil).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. ` : ""}
        Tudo continua no sino e em Fixers › Alertas.
        {muted && <button type="button" className="ml-1 font-semibold text-primary hover:underline" onClick={() => writeNoticePrefs({ ...p, muteUntil: 0 })}>Voltar a mostrar</button>}
      </p>
    </div>
  );
}
