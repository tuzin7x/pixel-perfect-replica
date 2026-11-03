import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Lock, ShieldCheck, Users } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { AvatarGlyph, FramedAvatar, RankEmblem } from "@/components/arena-emblems";
import { cn } from "@/lib/utils";
import { ArenaPickHistory } from "@/components/arena-pick-history";
import { currentUserQuery } from "@/lib/queries";
import { DEFAULT_TZ } from "@/lib/format";
import { getMyArenaProfile, saveMyArenaProfile } from "@/lib/arena.functions";
import { ARENA_RULES_VERSION, AVATARS, AVATAR_LABEL, NICKNAME_COOLDOWN_DAYS, RANKS, STARTING_XP, XP_POLICY,
  rankForXp, validateNickname, type AvatarId } from "@/lib/arena/rules";

export const Route = createFileRoute("/_authenticated/arena")({
  head: () => ({
    meta: [
      { title: "Prediction Arena — Perfil e patentes | CS2 Intelligence" },
      { name: "description", content: "Seu perfil na Prediction Arena: apelido, avatar e as patentes de Bronze a Global Elite." },
      { property: "og:title", content: "Prediction Arena — Perfil e patentes" },
      { property: "og:description", content: "Perfil, avatar e patentes originais da Prediction Arena do CS2 Intelligence." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ArenaPage,
});

const fmtDate = (v: string) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(v));

function ArenaPage() {
  const fetchProfile = useServerFn(getMyArenaProfile);
  const save = useServerFn(saveMyArenaProfile);
  const qc = useQueryClient();
  const me = useQuery(currentUserQuery).data;
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;
  const q = useQuery({ queryKey: ["arena_profile_v1"], queryFn: () => fetchProfile(), staleTime: 60_000, retry: 1 });
  const profile = q.data?.profile ?? null;
  const [nickname, setNickname] = useState("");
  const [avatarId, setAvatarId] = useState<AvatarId>("mira");
  const [visibility, setVisibility] = useState<"private" | "members">("private");
  useEffect(() => {
    if (profile) { setNickname(profile.nickname); setAvatarId(profile.avatarId); setVisibility(profile.visibility); }
  }, [profile]);
  const check = validateNickname(nickname);
  const nickChanged = !profile || nickname.trim().toLowerCase() !== profile.nickname.toLowerCase();
  const cooldownUntil = profile ? Date.parse(profile.nicknameChangedAt) + NICKNAME_COOLDOWN_DAYS * 86400_000 : 0;
  const nickLocked = Boolean(profile) && Date.now() < cooldownUntil;
  const dirty = !profile || nickname.trim() !== profile.nickname || avatarId !== profile.avatarId || visibility !== profile.visibility;
  const mutation = useMutation({
    mutationFn: () => save({ data: { nickname, avatarId, visibility } }),
    onSuccess: (p) => { qc.setQueryData(["arena_profile_v1"], { profile: p, rulesVersion: ARENA_RULES_VERSION }); toast.success("Perfil salvo."); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar o perfil."),
  });
  const { rank, next, progress } = rankForXp(profile?.xp ?? STARTING_XP);

  return (
    <AppShell>
      <PageHeader eyebrow="Prediction Arena · fundação" title="Perfil e patentes"
        description="Seu apelido e avatar na Arena. Por enquanto ninguém ganha XP: todas as contas começam em Bronze, com 0 XP." />

      {q.isError && <Card className="mb-5 border-destructive/30 p-4 text-sm text-destructive">
        Não foi possível carregar seu perfil da Arena.
        <Button size="sm" variant="outline" className="ml-2" onClick={() => void q.refetch()}>Tentar novamente</Button>
      </Card>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Card className="relative overflow-hidden p-5">
          <div className="pointer-events-none absolute inset-0 opacity-60" style={{ background: `radial-gradient(ellipse 70% 60% at 50% 0%, color-mix(in oklab, var(--rank-${rank.id}) 22%, transparent), transparent 70%)` }} />
          {q.isPending ? <div className="relative flex items-center gap-4"><Skeleton className="size-[88px] rounded-full" /><div className="space-y-2"><Skeleton className="h-6 w-40" /><Skeleton className="h-4 w-28" /></div></div> :
          <div className="relative flex flex-wrap items-center gap-5">
            <FramedAvatar avatarId={avatarId} rank={rank} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-2xl font-black tracking-tight">{profile?.nickname ?? (check.ok ? check.value : "Seu apelido")}</p>
              <div className="mt-1 flex items-center gap-2">
                <RankEmblem rank={rank} size={36} />
                <div>
                  <p className="text-sm font-bold" style={{ color: `var(--rank-${rank.id})` }}>{rank.name}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">{profile?.xp ?? STARTING_XP} XP · regras {ARENA_RULES_VERSION}</p>
                </div>
              </div>
            </div>
            <div className="w-full">
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>{rank.name}</span><span>{next ? next.name + " · " + next.minXp + " XP" : "Patente máxima"}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Progresso até a próxima patente"
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
                <div className="h-full rounded-full" style={{ width: progress * 100 + "%", background: `var(--rank-${rank.id})` }} />
              </div>
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                {profile ? "Perfil criado em " + fmtDate(profile.createdAt) + ". " : "Perfil ainda não criado. "}
                Vitórias, palpites e XP aparecem só quando a Arena passar a contar palpites verificados.
              </p>
            </div>
          </div>}
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-bold">{profile ? "Editar perfil" : "Criar perfil da Arena"}</h2>
          <form className="mt-3 space-y-4" onSubmit={(e) => { e.preventDefault(); if (check.ok && dirty) mutation.mutate(); }}>
            <div className="space-y-1.5">
              <Label htmlFor="arena-nick">Apelido</Label>
              <Input id="arena-nick" value={nickname} maxLength={20} autoComplete="off" spellCheck={false}
                disabled={q.isPending}
                onChange={(e) => setNickname(e.target.value)} aria-invalid={nickname.length > 0 && !check.ok}
                aria-describedby="arena-nick-help" />
              <p id="arena-nick-help" className={cn("text-[11px]", nickname && !check.ok ? "text-destructive" : "text-muted-foreground")}>
                {nickname && !check.ok ? check.reason :
                  nickLocked && nickChanged ? "Você poderá trocar o apelido a partir de " + fmtDate(new Date(cooldownUntil).toISOString()) + "." :
                  "3 a 20 caracteres: letras sem acento, números, _ . -. Único na Arena; troca no máximo a cada " + NICKNAME_COOLDOWN_DAYS + " dias."}
              </p>
            </div>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Avatar</legend>
              <div role="radiogroup" aria-label="Avatar" className="grid grid-cols-6 gap-2">
                {AVATARS.map((a) => (
                  <button key={a} type="button" role="radio" aria-checked={avatarId === a} aria-label={AVATAR_LABEL[a]} title={AVATAR_LABEL[a]}
                    onClick={() => setAvatarId(a)}
                    className={cn("flex aspect-square items-center justify-center rounded-lg border transition-colors",
                      avatarId === a ? "border-primary bg-primary/15 text-primary" : "border-border/70 text-muted-foreground hover:text-foreground")}>
                    <AvatarGlyph avatarId={a} className="size-5" />
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">Só avatares do sistema: nenhum envio de imagem, sem dados pessoais.</p>
            </fieldset>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium">Privacidade</legend>
              <div role="radiogroup" aria-label="Privacidade" className="grid gap-2 sm:grid-cols-2">
                {([["private", Lock, "Privado", "Só você vê seu perfil."],
                  ["members", Users, "Membros", "Visível a membros quando o ranking existir. Hoje ninguém mais vê."]] as const).map(([id, Icon, label, note]) => (
                  <button key={id} type="button" role="radio" aria-checked={visibility === id} onClick={() => setVisibility(id)}
                    className={cn("flex items-start gap-2 rounded-lg border p-3 text-left transition-colors",
                      visibility === id ? "border-primary bg-primary/10" : "border-border/70 hover:border-border")}>
                    <Icon className={cn("mt-0.5 size-4 shrink-0", visibility === id ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                    <span><span className="block text-xs font-bold">{label}</span><span className="block text-[11px] text-muted-foreground">{note}</span></span>
                  </button>
                ))}
              </div>
            </fieldset>
            <Button type="submit" disabled={!check.ok || !dirty || mutation.isPending || q.isPending || (nickLocked && nickChanged)}>
              {mutation.isPending ? "Salvando…" : profile ? "Salvar alterações" : "Criar perfil"}
            </Button>
          </form>
        </Card>
      </div>

      <ArenaPickHistory tz={tz} />

      <section className="mt-8" aria-label="Patentes">
        <h2 className="text-sm font-bold">Patentes <span className="font-normal text-muted-foreground">· regras {ARENA_RULES_VERSION}, limites provisórios</span></h2>
        <ol className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          {RANKS.map((r) => (
            <li key={r.id} className={cn("flex flex-col items-center gap-2 rounded-xl border bg-card/60 p-3 text-center",
              r.id === rank.id ? "border-primary/60" : "border-border/70")}>
              <RankEmblem rank={r} size={64} />
              <p className="text-sm font-bold" style={{ color: `var(--rank-${r.id})` }}>{r.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground">{r.minXp === 0 ? "Início · 0 XP" : "a partir de " + r.minXp + " XP"}</p>
              {r.id === rank.id && <span className="text-[10px] font-bold uppercase tracking-wider text-primary">Sua patente</span>}
            </li>
          ))}
        </ol>
      </section>

      <Card className="mt-6 space-y-1.5 p-4 text-xs leading-5 text-muted-foreground">
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground"><ShieldCheck className="size-4 text-success" aria-hidden="true" /> Como o XP vai funcionar</h2>
        <p>• Status: <span className="font-semibold text-foreground">{XP_POLICY.active ? "ativo" : "ainda não ativo, ninguém recebe XP"}</span>.</p>
        <p>• {XP_POLICY.source}</p>
        <p>• {XP_POLICY.voidsAndPending}</p>
        <p>• {XP_POLICY.antiAbuse}</p>
        <p>• XP, patente e vitórias nunca são informados pelo usuário: serão calculados pelo servidor a partir do registro verificado.</p>
      </Card>
    </AppShell>
  );
}
