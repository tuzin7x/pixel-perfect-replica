import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/app-shell";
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
      { title: "Configurações — CS2 Intelligence" },
      { name: "description", content: "Preferências de visualização e fuso horário." },
      { property: "og:title", content: "Configurações — CS2 Intelligence" },
      { property: "og:description", content: "Preferências de visualização." },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(currentUserQuery),
  component: Settings,
});

const TIMEZONES = ["America/Sao_Paulo", "America/Manaus", "America/Fortaleza", "America/Noronha", "Europe/Lisbon", "UTC"];

type Prefs = { showDecimals?: boolean };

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

  const save = useMutation({
    mutationFn: async () => {
      if (!me) throw new Error("Sessão expirada.");
      const { error } = await supabase
        .from("profiles")
        .update({ display_name: name, timezone: tz, preferences: prefs })
        .eq("id", me.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Preferências salvas.");
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <AppShell>
      <PageHeader eyebrow="Conta" title="Configurações" description="Datas são armazenadas em UTC e exibidas no fuso escolhido." />
      <Card className="max-w-xl space-y-6 p-6">
        <div className="space-y-1.5">
          <Label htmlFor="name">Nome</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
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
        <Button variant="signal" onClick={() => save.mutate()} disabled={save.isPending}>
          Salvar
        </Button>
      </Card>
    </AppShell>
  );
}
