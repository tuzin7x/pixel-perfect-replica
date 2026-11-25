import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { setMyNickname } from "@/lib/arena.functions";
import { PROFILE_CARD_KEY, useProfileCard } from "@/lib/use-social";
import { ProfilePhotoEditor } from "@/components/profile-photo-editor";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/app-shell";
import { BrowserAlertsCard } from "@/components/browser-alerts-card";
import { TelegramLinkCard } from "@/components/telegram-link-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currentUserQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => ({
    meta: [
      { title: "Configurações — 7x Intelligence" },
      { name: "description", content: "Preferências de visualização e fuso horário." },
      { property: "og:title", content: "Configurações — 7x Intelligence" },
      { property: "og:description", content: "Preferências de visualização." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(currentUserQuery),
  component: Settings,
});

/** Plain nickname from any name: accents removed, spaces dropped, only letters, digits, _ . - (3 to 20 chars). */
function nicknameFrom(name: string): string | null {
  const v = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "").replace(/[^A-Za-z0-9_.-]/g, "").replace(/^[_.-]+/, "").slice(0, 20);
  return v.length >= 3 ? v : null;
}

const TIMEZONES = ["America/Sao_Paulo", "America/Manaus", "America/Fortaleza", "America/Noronha", "Europe/Lisbon", "UTC"];

type Prefs = { showDecimals?: boolean; alertBeforeMatch?: boolean; favoriteMatchIds?: string[]; favoriteTeamIds?: string[] };

function Settings() {
  const qc = useQueryClient();
  const { data: me } = useSuspenseQuery(currentUserQuery);
  const [name, setName] = useState(me?.profile?.display_name ?? "");
  const [tz, setTz] = useState(me?.profile?.timezone ?? "America/Sao_Paulo");
  const [prefs, setPrefs] = useState<Prefs>((me?.profile?.preferences as Prefs) ?? {});

  useEffect(() => {
    setName(me?.profile?.display_name ?? "");
    setTz(me?.profile?.timezone ?? "America/Sao_Paulo");
  }, [me]);

  const enableBrowserAlerts = async () => {
    if (typeof Notification === "undefined" || !window.isSecureContext) {
      toast.error("Seu navegador não permite notificações neste contexto. Abra o site publicado por HTTPS.");
      return;
    }
    const result = await Notification.requestPermission();
    if (result === "granted") {
      setPrefs((previous) => ({ ...previous, alertBeforeMatch: true }));
      toast.info("Permissão concedida. Clique em Salvar para ativar os avisos.");
    } else {
      toast.error("Notificações bloqueadas. Você pode liberar nas configurações do navegador.");
    }
  };

  const card = useProfileCard();
  const renameNick = useServerFn(setMyNickname);
  const save = useMutation({
    mutationFn: async () => {
      if (!me) throw new Error("Sessão expirada.");
      const { error } = await supabase
        .from("profiles")
        .update({ display_name: name, timezone: tz, preferences: prefs })
        .eq("id", me.id);
      if (error) throw error;
      // The name shown in the header and lists is the profile nickname: keep both the same (owner 2026-11-23). Any name
      // is accepted (owner 2026-11-24, every account); the nickname is its plain version (no spaces or accents).
      const nick = nicknameFrom(name);
      if (nick) await renameNick({ data: { nickname: nick } }).catch((e: Error) => { toast.warning(`Nome salvo; o apelido das listas não mudou: ${e.message}`); });
    },
    onSuccess: () => {
      toast.success("Preferências salvas.");
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: PROFILE_CARD_KEY });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <AppShell>
      <PageHeader eyebrow="Conta" title="Configurações" description="Datas são armazenadas em UTC e exibidas no fuso escolhido." />
      <Card className="max-w-xl space-y-6 p-6">
        {/* Photo and name for every account, with or without a role (owner 2026-11-24). */}
        <div className="flex flex-col items-center gap-4 border-b pb-5 sm:flex-row sm:items-start" aria-label="Foto e nome">
          <ProfilePhotoEditor avatarId={card.data?.avatarId ?? "mira"} avatarPath={card.data?.avatarPath ?? null} rank={null}
            ready={!!card.data?.photoReady && !card.isError} />
          <div className="w-full min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="name">Nome</Label>
            <Input id="name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <p className="text-xs text-muted-foreground">É o nome que aparece no topo e nas listas. Clique na câmera para trocar a foto (PNG, JPG ou WEBP, até 2 MB).</p>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Fuso horário</Label>
          <Select value={tz} onValueChange={setTz}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {TIMEZONES.map((t) => (
                <SelectItem key={t} value={t}>{t}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="dec">Probabilidades com duas casas decimais</Label>
            <p className="text-xs text-muted-foreground">Ex.: 64,83% em vez de 64,8%.</p>
          </div>
          <Switch id="dec" checked={!!prefs.showDecimals} onCheckedChange={(v) => setPrefs({ ...prefs, showDecimals: v })} />
        </div>
        <div className="space-y-3 border-t pt-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Label htmlFor="alerts">Alertar 10 minutos antes dos jogos favoritos</Label>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Notificações do navegador para partidas marcadas com ★ ou de equipes que você segue.
                Funcionam somente com o site aberto e permissão concedida; não são mensagens push com a aba fechada.
              </p>
            </div>
            <Switch id="alerts" checked={!!prefs.alertBeforeMatch}
              onCheckedChange={(enabled) => {
                if (enabled) void enableBrowserAlerts();
                else setPrefs((previous) => ({ ...previous, alertBeforeMatch: false }));
              }}/>
          </div>
          <p className="text-xs text-muted-foreground">
            Partidas favoritas: {Array.isArray(prefs.favoriteMatchIds) ? prefs.favoriteMatchIds.length : 0} · Equipes seguidas: {Array.isArray(prefs.favoriteTeamIds) ? prefs.favoriteTeamIds.length : 0}.
          </p>
        </div>
        <Button variant="signal" onClick={() => save.mutate()} disabled={save.isPending}>
          Salvar
        </Button>
      </Card>
      <BrowserAlertsCard />
      <TelegramLinkCard />
    </AppShell>
  );
}
