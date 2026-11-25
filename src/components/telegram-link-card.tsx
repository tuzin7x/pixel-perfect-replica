import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Send } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { getMyTelegram, makeMyTelegramLink } from "@/lib/telegram-link.functions";

/**
 * Ajustes › Telegram (owner 2026-11-25): every approved account connects its own Telegram with a personal link
 * (valid 30 min). The bot then sends elite / suspicious / candidate wallets, match results and the daily report.
 */
export function TelegramLinkCard() {
  const read = useServerFn(getMyTelegram);
  const make = useServerFn(makeMyTelegramLink);
  const q = useQuery({ queryKey: ["my-telegram"], queryFn: () => read(), staleTime: 30_000, meta: { persist: false } });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const connect = async () => {
    setBusy(true); setErr(null);
    // Open the tab first (browsers block pop-ups opened after an await), then point it at the link.
    const win = window.open("about:blank", "_blank");
    try {
      const r = await make();
      if ("url" in r) { if (win) win.location.href = r.url; else window.location.href = r.url; }
      else { win?.close(); setErr(r.error); }
    } catch (e) { win?.close(); setErr(e instanceof Error ? e.message : "Não deu agora."); } finally { setBusy(false); }
  };
  return (
    <Card className="mt-6 max-w-xl space-y-3 p-6">
      <div className="flex items-center gap-2"><Send className="size-4 text-primary" /><h2 className="font-semibold">Telegram</h2></div>
      <p className="text-sm text-muted-foreground">
        Receba no seu Telegram as carteiras elite 👑, suspeitas e candidatas a elite, o resultado desses jogos e o relatório do dia (meia-noite, horário de Brasília).
        Cada conta conecta o próprio Telegram; no robô você escolhe o que quer receber e pode parar com /sair.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void connect()} disabled={busy}>{q.data?.linked ? "Conectar de novo" : "Conectar meu Telegram"}</Button>
        {q.data?.linked && <span className="text-xs text-success">Conectado.</span>}
      </div>
      <p className="text-xs text-muted-foreground">O link abre o robô do 7x; toque em "Iniciar". Ele vale 30 minutos e só funciona para a sua conta.</p>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </Card>
  );
}
