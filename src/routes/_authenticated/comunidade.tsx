import { useState } from "react";
import { OwnerFrame, StaffBadge } from "@/components/staff-badge";
import { OWNER_LEVEL_LABEL } from "@/lib/staff";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { EyeOff, Eye, MessagesSquare, Send, Trash2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app-shell";
import { OwnerRankEmblem, RankEmblem } from "@/components/arena-emblems";
import { UserAvatar } from "@/components/user-avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { RANKS } from "@/lib/arena/rules";
import { pct } from "@/lib/arena/stats";
import { formatDateTime } from "@/lib/format";
import { createCommunityPost, deleteCommunityPost, getCommunity, moderateCommunityPost } from "@/lib/social.functions";
import { POST_MAX } from "@/lib/social/community";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/comunidade")({
  head: () => ({ meta: [{ title: "Comunidade | 7x Intelligence" },
      { "name": "description", "content": "Conversas e participação dos membros do 7x Intelligence." },
      { "property": "og:title", "content": "Comunidade | 7x Intelligence" },
      { "property": "og:description", "content": "Conversas e participação dos membros do 7x Intelligence." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ] }),
  component: CommunityPage,
});

const KEY = ["community_v1"] as const;
const rankOf = (id: string) => RANKS.find((r) => r.id === id) ?? null;

function CommunityPage() {
  const fetch = useServerFn(getCommunity);
  const create = useServerFn(createCommunityPost);
  const remove = useServerFn(deleteCommunityPost);
  const moderate = useServerFn(moderateCommunityPost);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => fetch(), staleTime: 20_000, refetchInterval: 45_000 });
  const [text, setText] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: KEY });
  const post = useMutation({
    mutationFn: () => create({ data: { body: text } }),
    onSuccess: () => { setText(""); refresh(); toast.success("Publicado!"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível publicar."),
  });
  const del = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: refresh,
    onError: () => toast.error("Não foi possível apagar."),
  });
  const mod = useMutation({
    mutationFn: (v: { id: string; hidden: boolean }) => moderate({ data: v }),
    onSuccess: refresh,
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível moderar."),
  });
  const d = q.data;

  return (
    <AppShell>
      <PageHeader
        eyebrow="Arena de Palpites"
        title="Comunidade"
        description="Converse sobre as partidas e veja quem está no topo da Arena. Seja respeitoso: posts ofensivos são ocultados pela moderação."
      />
      {d && !d.available && (
        <Card className="mb-5 p-5 text-sm text-muted-foreground">
          A Comunidade ainda não está ativa neste servidor. Ela aparece assim que a atualização do banco for aplicada.
        </Card>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card className="space-y-3 p-4">
            <label htmlFor="community-post" className="flex items-center gap-2 text-sm font-semibold">
              <MessagesSquare className="size-4 text-primary" aria-hidden="true" /> Nova publicação
            </label>
            <Textarea
              id="community-post"
              value={text}
              maxLength={POST_MAX}
              onChange={(e) => setText(e.target.value)}
              placeholder="Qual o seu palpite para o próximo jogo? Compartilhe sua análise…"
              className="min-h-24 resize-y"
              disabled={!d?.available}
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground tabular-nums">{text.length}/{POST_MAX}</span>
              <Button onClick={() => post.mutate()} disabled={!d?.available || !text.trim() || post.isPending}
                className="shadow-[0_0_16px_-2px_var(--primary)]">
                <Send className="size-4" aria-hidden="true" /> Publicar
              </Button>
            </div>
          </Card>

          {q.isPending && <Card className="p-5 text-sm text-muted-foreground">Carregando…</Card>}
          {q.isError && <Card className="p-5 text-sm text-destructive">Não foi possível carregar a comunidade.</Card>}
          {d?.available && d.posts.length === 0 && (
            <Card className="p-5 text-sm text-muted-foreground">Ninguém publicou ainda. Seja o primeiro!</Card>
          )}
          {d?.posts.map((p) => (
            <Card key={p.id} className={cn("flex gap-3 p-4", p.hidden && "opacity-60")}>
              <OwnerFrame owner={!!p.author.isOwner} size={40}>
                <UserAvatar size={40} avatarId={p.author.avatarId} avatarPath={p.author.avatarPath} rank={null} />
              </OwnerFrame>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold">{p.author.nickname}<StaffBadge owner={p.author.isOwner} title={p.author.title} /></span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(p.createdAt)}</span>
                  {p.hidden && <span className="text-xs font-semibold text-warning">Oculto pela moderação</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{p.body}</p>
              </div>
              <div className="flex shrink-0 items-start gap-1">
                {p.mine && (
                  <Button size="icon" variant="ghost" aria-label="Apagar publicação" onClick={() => del.mutate(p.id)}>
                    <Trash2 className="size-4" />
                  </Button>
                )}
                {d.isAdmin && (
                  <Button size="icon" variant="ghost" aria-label={p.hidden ? "Mostrar publicação" : "Ocultar publicação"}
                    onClick={() => mod.mutate({ id: p.id, hidden: !p.hidden })}>
                    {p.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>

        <Card className="h-fit overflow-hidden p-0">
          <div className="flex items-center gap-2 border-b border-border/70 px-4 py-3">
            <Trophy className="size-4 text-warning" aria-hidden="true" />
            <h2 className="font-display text-base font-extrabold">Top da Arena</h2>
          </div>
          {d?.available && d.leaders.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              Ainda não há jogadores no ranking. Para aparecer aqui, deixe seu perfil visível para membros na{" "}
              <Link to="/arena" className="text-primary hover:underline">Arena</Link>.
            </p>
          )}
          <ol className="divide-y divide-border/60">
            {d?.leaders.map((l, i) => {
              const rank = l.rank.id === "unranked" ? null : rankOf(l.rank.id);
              return (
                <li key={l.userId} className="flex items-center gap-3 px-4 py-2.5">
                  <span className={cn("w-6 text-sm font-bold tabular-nums", i < 3 && "text-warning")}>#{i + 1}</span>
                  <OwnerFrame owner={!!l.isOwner} size={32}>
                    <UserAvatar size={32} avatarId={l.avatarId} avatarPath={l.avatarPath} rank={rank} />
                  </OwnerFrame>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{l.nickname}<StaffBadge owner={l.isOwner} title={l.title} /></span>
                    <span className="block text-[11px] text-muted-foreground">
                      Nível {l.isOwner ? OWNER_LEVEL_LABEL : l.level} · {l.wins}V {l.losses}D · {pct(l.winRate)}
                    </span>
                  </span>
                  {l.isOwner ? <OwnerRankEmblem size={28} /> : rank && <RankEmblem rank={rank} size={26} />}
                </li>
              );
            })}
          </ol>
          <p className="border-t border-border/70 px-4 py-3 text-[11px] text-muted-foreground">
            XP, nível e patente vêm só de palpites liquidados pelo placar oficial. Perfis privados não aparecem no ranking.
          </p>
        </Card>
      </div>
    </AppShell>
  );
}
