import { useEffect, useState } from "react";
import { StaffBadge } from "@/components/staff-badge";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowRight,
  Check,
  CheckCheck,
  Coins,
  Lock,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trophy,
  Users,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { AvatarGlyph, OwnerRankEmblem, RankEmblem } from "@/components/arena-emblems";
import { ProfilePhotoEditor } from "@/components/profile-photo-editor";
import { useProfileCard, refreshProfileSurfaces } from "@/lib/use-social";
import { cn } from "@/lib/utils";
import { useArenaStatus } from "@/lib/use-arena-status";
import { LEVEL_RANKS, xpForLevel } from "@/lib/arena/progression";
import { getMyArenaProfile, saveMyArenaProfile } from "@/lib/arena.functions";
import { currentUserQuery } from "@/lib/queries";
import { DEFAULT_TZ } from "@/lib/format";
import {
  AVATARS,
  AVATAR_LABEL,
  NICKNAME_COOLDOWN_DAYS,
  RANKS,
  validateNickname,
  type AvatarId,
} from "@/lib/arena/rules";

/** Own identity editor. Photos share the menu's storage and cache; XP stays server-derived. */
export function ArenaProfileSettings() {
  const fetchProfile = useServerFn(getMyArenaProfile),
    save = useServerFn(saveMyArenaProfile),
    qc = useQueryClient();
  const q = useQuery({
    queryKey: ["arena_profile_v1"],
    queryFn: () => fetchProfile(),
    staleTime: 60_000,
    retry: 1,
  });
  const photo = useProfileCard(),
    status = useArenaStatus();
  const tz = useQuery(currentUserQuery).data?.profile?.timezone ?? DEFAULT_TZ;
  const fmtDate = (iso: string) =>
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: tz,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  const profile = q.data?.profile ?? null,
    st = status.data;
  const [nickname, setNickname] = useState("");
  const [avatarId, setAvatarId] = useState<AvatarId>("mira");
  const [visibility, setVisibility] = useState<"private" | "members">("private");
  useEffect(() => {
    if (profile) {
      setNickname(profile.nickname);
      setAvatarId(profile.avatarId);
      setVisibility(profile.visibility);
    }
  }, [profile]);
  const check = validateNickname(nickname);
  const nickChanged = !profile || nickname.trim().toLowerCase() !== profile.nickname.toLowerCase();
  const cooldownUntil = profile
    ? Date.parse(profile.nicknameChangedAt) + NICKNAME_COOLDOWN_DAYS * 86400_000
    : 0;
  const nickLocked = !!profile && Date.now() < cooldownUntil;
  const dirty =
    !profile ||
    nickname.trim() !== profile.nickname ||
    avatarId !== profile.avatarId ||
    visibility !== profile.visibility;
  const mutation = useMutation({
    mutationFn: () => save({ data: { nickname, avatarId, visibility } }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["arena_profile_v1"] }),
        refreshProfileSurfaces(qc),
      ]);
      toast.success("Perfil salvo.");
    },
    onError: (e) =>
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o perfil."),
  });
  const formDisabled = q.isPending || q.isError || mutation.isPending;
  const canSave = check.ok && dirty && !formDisabled && !(nickLocked && nickChanged);
  const rank = RANKS.find((r) => r.id === st?.rank.id) ?? null;
  const nextRank = RANKS.find((r) => r.id === st?.nextRank?.id) ?? null;
  const unranked = !rank;
  const rankColor = rank ? `var(--rank-${rank.id})` : "var(--primary)";
  // Owner sits outside the ladder: level ∞, exclusive OWNER rank, picks give no XP.
  const owner = !!st?.owner;
  const nextLevelXp = st && !owner ? Math.max(0, st.need - st.into) : null;
  const nextRankXp = st?.nextRank ? Math.max(0, xpForLevel(st.nextRank.minLevel) - st.xp) : null;

  return (
    <div className="space-y-6">
      <section id="arena-profile" className="scroll-mt-24" aria-labelledby="arena-profile-title">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
              Sua identidade
            </p>
            <h2 id="arena-profile-title" className="font-display text-xl font-bold">
              Meu perfil
            </h2>
          </div>
          {profile && (
            <span className="flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-3 py-1.5 text-[11px] text-muted-foreground">
              {profile.visibility === "members" ? (
                <Users className="size-3" aria-hidden="true" />
              ) : (
                <Lock className="size-3" aria-hidden="true" />
              )}
              {profile.visibility === "members" ? "Visível no ranking" : "Fora do ranking"}
            </span>
          )}
        </div>
        {q.isError && (
          <Card className="mb-4 border-destructive/30 p-4 text-sm text-destructive">
            Não foi possível carregar seu perfil.{" "}
            <Button size="sm" variant="outline" className="ml-2" onClick={() => void q.refetch()}>
              Tentar novamente
            </Button>
          </Card>
        )}

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <Card className="relative min-w-0 overflow-hidden border-primary/20">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-56"
              style={{
                background: `radial-gradient(ellipse at top left, color-mix(in oklab, ${rankColor} 16%, transparent), transparent 75%)`,
              }}
            />
            <div className="relative p-5 sm:p-7">
              {q.isPending ? (
                <div className="flex items-center gap-5">
                  <Skeleton className="size-28 rounded-full" />
                  <div className="flex-1 space-y-3">
                    <Skeleton className="h-7 w-36" />
                    <Skeleton className="h-4 w-28" />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:items-start sm:text-left">
                  <ProfilePhotoEditor
                    avatarId={avatarId}
                    avatarPath={photo.data?.avatarPath ?? null}
                    rank={rank}
                    ready={!!photo.data?.photoReady && !photo.isError && !q.isError}
                    disabled={!profile && !q.isError}
                  />
                  <div className="min-w-0 flex-1 pt-1">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      Jogador da Arena
                    </p>
                    <h3 className="mt-1 break-words font-display text-3xl font-extrabold tracking-tight">
                      {profile?.nickname ?? "Seu apelido"}
                    </h3>
                    <div className="mt-3 flex items-center justify-center gap-2.5 sm:justify-start">
                      {owner ? (
                        <OwnerRankEmblem size={44} />
                      ) : rank ? (
                        <RankEmblem rank={rank} size={38} />
                      ) : (
                        <span className="flex size-9 items-center justify-center rounded-full border border-dashed border-border text-muted-foreground">
                          <ShieldCheck className="size-4" aria-hidden="true" />
                        </span>
                      )}
                      <div className="text-left">
                        <p className="text-sm font-bold" style={{ color: owner ? "#ff3b3b" : rankColor }}>
                          {owner ? <StaffBadge owner className="ml-0" /> : status.isPending
                            ? "Carregando patente…"
                            : status.isError
                              ? "Patente indisponível"
                              : (st?.rank.name ?? "Sem rank")}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {owner ? "Nível ∞" : st ? `Nível ${st.level}` : "Aguardando progresso"}
                        </p>
                      </div>
                    </div>
                    <p className="mt-4 text-[11px] leading-5 text-muted-foreground">
                      {profile
                        ? `Na Arena desde ${fmtDate(profile.createdAt)}.`
                        : "Defina seu apelido ao lado para começar."}
                    </p>
                  </div>
                </div>
              )}
              {photo.isError && profile && (
                <p className="mt-3 text-xs text-destructive">
                  Não foi possível carregar a foto.{" "}
                  <button type="button" className="underline" onClick={() => void photo.refetch()}>
                    Tentar novamente
                  </button>
                </p>
              )}

              <div className="mt-6 grid grid-cols-3 divide-x divide-border/60 rounded-xl border border-border/60 bg-background/35 py-4">
                {[
                  [Sparkles, "XP total", owner ? "∞" : st?.xp],
                  [Coins, "Coins", st?.coins],
                  [CheckCheck, "Liquidados", st?.settled],
                ].map(([Icon, label, value]) => {
                  const MetricIcon = Icon as typeof Sparkles;
                  return (
                    <div key={String(label)} className="min-w-0 px-1 text-center">
                      <p className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
                        <MetricIcon className="size-3" aria-hidden="true" />
                        {String(label)}
                      </p>
                      <p className="mt-1 font-display text-xl font-extrabold tabular-nums">
                        {typeof value === "number" ? value.toLocaleString("pt-BR") : typeof value === "string" ? value : "—"}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="mt-6 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="font-semibold">
                    {owner ? "Nível ∞" : st ? `Próximo nível · ${st.level + 1}` : "Seu progresso"}
                  </span>
                  <span className="font-mono text-muted-foreground">
                    {owner ? "∞ XP" : st ? `${st.into} / ${st.need} XP` : "—"}
                  </span>
                </div>
                <div
                  className="h-2 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Progresso até o próximo nível"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round((st?.progress ?? 0) * 100)}
                  aria-valuetext={
                    st
                      ? `${st.into} de ${st.need} XP no nível ${st.level}`
                      : "Progresso indisponível"
                  }
                >
                  <div
                    className={cn("h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500",
                      owner ? "owner-level shadow-[0_0_10px_#ff0000]" : "bg-gradient-to-r from-primary to-primary-glow")}
                    style={{ width: owner ? "100%" : `${(st?.progress ?? 0) * 100}%` }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {owner
                    ? "Você já está no infinito: seus palpites não dão XP."
                    : nextLevelXp !== null
                    ? `Faltam ${nextLevelXp.toLocaleString("pt-BR")} XP para o próximo nível.`
                    : status.isError
                      ? "Não foi possível carregar seu progresso agora."
                      : "Carregando seu progresso…"}
                </p>
              </div>
              {st && (
                <div className="mt-5 flex items-center gap-3 rounded-xl border border-border/60 bg-background/30 p-3">
                  {owner ? (
                    <OwnerRankEmblem size={44} />
                  ) : nextRank ? (
                    <RankEmblem rank={nextRank} size={40} />
                  ) : (
                    <Trophy className="size-8 shrink-0 text-warning" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {owner
                        ? "Rank exclusivo"
                        : unranked
                        ? "Primeira conquista"
                        : st.nextRank
                          ? "Próxima patente"
                          : "Topo da Arena"}
                    </p>
                    <p className="text-sm font-bold">
                      {owner ? "Nível ∞" : st.nextRank
                        ? `${st.nextRank.name} · Nível ${st.nextRank.minLevel}`
                        : "Global Elite"}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {owner
                        ? "Acima de todas as patentes. Só o dono tem."
                        : unranked
                        ? "Disponível após seu primeiro palpite liquidado."
                        : st.nextRank
                          ? `${nextRankXp?.toLocaleString("pt-BR")} XP até essa conquista.`
                          : "Você alcançou a patente máxima."}
                    </p>
                  </div>
                </div>
              )}
            </div>
            <Link
              to="/meus-palpites"
              className="relative flex items-center justify-between gap-2 border-t border-border/60 bg-background/20 px-5 py-4 text-xs font-semibold transition hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-7"
            >
              <span className="flex items-center gap-2">
                <Ticket className="size-4 text-primary" aria-hidden="true" />
                Meus palpites e histórico
              </span>
              <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
            </Link>
          </Card>

          <Card className="min-w-0 p-5 sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">
                  {profile ? "Editar perfil" : "Criar meu perfil"}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Escolha como você aparece na Arena.
                </p>
              </div>
              {profile && dirty && (
                <span className="rounded-full bg-warning/10 px-2 py-1 text-[10px] font-medium text-warning">
                  Alterações não salvas
                </span>
              )}
            </div>
            <form
              className="space-y-5"
              onSubmit={(e) => {
                e.preventDefault();
                if (canSave) mutation.mutate();
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="arena-nick">Apelido</Label>
                <Input
                  id="arena-nick"
                  value={nickname}
                  maxLength={20}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={formDisabled}
                  onChange={(e) => setNickname(e.target.value)}
                  aria-invalid={nickname.length > 0 && !check.ok}
                  aria-describedby="arena-nick-help"
                />
                <p
                  id="arena-nick-help"
                  className={cn(
                    "text-[11px] leading-5",
                    nickname && !check.ok ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {nickname && !check.ok
                    ? check.reason
                    : nickLocked && nickChanged
                      ? `Você poderá trocar o apelido a partir de ${fmtDate(new Date(cooldownUntil).toISOString())}.`
                      : `De 3 a 20 caracteres: letras sem acento, números, _ . ou -. Troca a cada ${NICKNAME_COOLDOWN_DAYS} dias.`}
                </p>
              </div>
              <fieldset>
                <legend className="text-sm font-medium">Avatar alternativo</legend>
                <p className="mb-3 mt-1 text-[11px] leading-5 text-muted-foreground">
                  Seu ícone aparece quando você estiver sem foto de perfil.
                </p>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {AVATARS.map((a) => (
                    <label key={a} className="relative cursor-pointer" title={AVATAR_LABEL[a]}>
                      <input
                        className="peer sr-only"
                        type="radio"
                        name="arena-avatar"
                        value={a}
                        aria-label={AVATAR_LABEL[a]}
                        checked={avatarId === a}
                        disabled={formDisabled}
                        onChange={() => setAvatarId(a)}
                      />
                      <span
                        className={cn(
                          "flex aspect-square items-center justify-center rounded-xl border transition peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-card peer-disabled:opacity-50",
                          avatarId === a
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-border/70 bg-background/20 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        <AvatarGlyph avatarId={a} className="size-5" />
                        {avatarId === a && (
                          <Check className="absolute right-1 top-1 size-2.5" aria-hidden="true" />
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-3 text-sm font-medium">Visibilidade no ranking</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ["private", Lock, "Privado", "Seu perfil fica fora do ranking."],
                      [
                        "members",
                        Users,
                        "Membros",
                        "Seu apelido, foto e desempenho aparecem no ranking.",
                      ],
                    ] as const
                  ).map(([id, Icon, label, note]) => (
                    <label key={id} className="relative cursor-pointer">
                      <input
                        className="peer sr-only"
                        type="radio"
                        name="arena-visibility"
                        value={id}
                        checked={visibility === id}
                        disabled={formDisabled}
                        onChange={() => setVisibility(id)}
                      />
                      <span
                        className={cn(
                          "flex h-full items-start gap-2.5 rounded-xl border p-3 transition peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:opacity-50",
                          visibility === id
                            ? "border-primary bg-primary/10"
                            : "border-border/70 bg-background/20 hover:border-primary/40",
                        )}
                      >
                        <Icon
                          className={cn(
                            "mt-0.5 size-4 shrink-0",
                            visibility === id ? "text-primary" : "text-muted-foreground",
                          )}
                          aria-hidden="true"
                        />
                        <span>
                          <span className="block text-xs font-bold">{label}</span>
                          <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">
                            {note}
                          </span>
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
                  A visibilidade controla sua participação no ranking. Fotos enviadas usam um link
                  público.
                </p>
              </fieldset>
              <div className="border-t border-border/60 pt-4">
                <Button type="submit" className="w-full sm:w-auto" disabled={!canSave}>
                  {mutation.isPending
                    ? "Salvando…"
                    : profile
                      ? "Salvar alterações"
                      : "Criar perfil"}
                </Button>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  A foto é salva ao terminar o envio. As outras alterações usam este botão.
                </p>
              </div>
            </form>
          </Card>
        </div>
      </section>

      <section id="arena-ranks" className="scroll-mt-24" aria-labelledby="arena-ranks-title">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
              Sua jornada
            </p>
            <h2 id="arena-ranks-title" className="font-display text-xl font-bold">
              Patentes da Arena
            </h2>
          </div>
          <p className="text-xs text-muted-foreground">Evolua com seus palpites liquidados.</p>
        </div>
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {RANKS.map((r) => {
            const minLevel = LEVEL_RANKS.find((l) => l.id === r.id)?.minLevel ?? 1;
            const current = !owner && !unranked && r.id === rank.id,
              reached = owner || (!unranked && !!st && st.level >= minLevel);
            return (
              <li
                key={r.id}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "relative flex flex-col items-center rounded-xl border p-4 text-center",
                  current
                    ? "border-primary/60 bg-primary/[0.07] shadow-[0_0_24px_-16px_var(--primary)]"
                    : "border-border/70 bg-card/70",
                )}
              >
                <span
                  className={cn(
                    "mb-3 rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider",
                    current
                      ? "bg-primary/15 text-primary"
                      : reached
                        ? "bg-success/10 text-success"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {current ? "Sua patente" : reached ? "Conquistada" : "A conquistar"}
                </span>
                <span className={cn(!reached && "opacity-50")}>
                  <RankEmblem rank={r} size={60} />
                </span>
                <p
                  className="mt-2 text-xs font-bold sm:text-sm"
                  style={{ color: `var(--rank-${r.id})` }}
                >
                  {r.name}
                </p>
                <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                  Nível {minLevel}+
                </p>
              </li>
            );
          })}
          {owner && (
            <li aria-current="step"
              className="relative col-span-2 flex flex-col items-center rounded-xl border border-red-600/70 bg-gradient-to-b from-red-950/60 to-black p-4 text-center shadow-[0_0_30px_-10px_#ff0000] sm:col-span-3 lg:col-span-5">
              <span className="mb-3 rounded-full bg-red-600/20 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-red-400">Sua patente · exclusiva</span>
              <OwnerRankEmblem size={96} />
              <StaffBadge owner className="mt-2 ml-0" />
              <p className="mt-1 font-mono text-[10px] text-muted-foreground">Nível ∞</p>
            </li>
          )}
        </ol>
      </section>

      <Card className="p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-sm font-bold">
          <ShieldCheck className="size-4 text-success" aria-hidden="true" />
          Como conquistar XP
        </h2>
        <div className="mt-4 grid gap-4 text-xs sm:grid-cols-3">
          {[
            ["Vitória", "20 × a odd", "XP por acerto. Jogo sem odd na Polymarket não aceita palpite."],
            ["Derrota", "5 XP", "Participação conta para sua evolução."],
            ["Pendente ou anulado", "0 XP", "O XP só muda após a confirmação do resultado."],
          ].map(([title, amount, note]) => (
            <div key={title}>
              <p className="text-muted-foreground">{title}</p>
              <p className="mt-1 font-display text-lg font-bold">{amount}</p>
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{note}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 border-t border-border/60 pt-3 text-[11px] leading-5 text-muted-foreground">
          Sua primeira patente é liberada após um palpite liquidado. XP e patentes são calculados a
          partir dos resultados oficiais.
        </p>
      </Card>
    </div>
  );
}
