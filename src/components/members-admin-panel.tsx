import { useState } from "react";
import { currentUserQuery } from "@/lib/queries";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Coins, Eye, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserAvatar } from "@/components/user-avatar";
import { OwnerFrame, StaffBadge } from "@/components/staff-badge";
import { getMemberProfile, grantMemberCoins, listMembers, setMemberAccess, setMemberTitle, type MemberRow } from "@/lib/staff.functions";
import { MEMBER_TITLES, TITLE_NAME, type MemberTitle } from "@/lib/staff";
import { DEFAULT_TZ, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ARENA_STATUS_KEY } from "@/lib/use-arena-status";

const KEY = ["admin_members_v1"];
const OUT: Record<string, string> = { won: "V", lost: "D", void: "Anulado", pending: "Pendente" };

/** Owner-only: every account, cosmetic cargos, Coins and a profile view. Admin itself is never assignable. */
export function MembersAdminPanel() {
  const fetch = useServerFn(listMembers);
  const q = useQuery({ queryKey: KEY, queryFn: () => fetch(), staleTime: 30_000 });
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState<MemberRow | null>(null);
  const rows = (q.data ?? []).filter((m) => !term || `${m.nickname ?? ""} ${m.email ?? ""}`.toLowerCase().includes(term.toLowerCase()));
  return (
    <Card className="mb-8 overflow-hidden border-amber-400/30 p-0 shadow-[0_0_40px_-18px_#f59e0b]">
      <div className="flex flex-wrap items-center gap-3 border-b border-border/60 bg-gradient-to-r from-amber-500/15 via-zinc-500/10 to-transparent px-5 py-4">
        <Users className="size-5 text-amber-300" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg font-extrabold">Membros <StaffBadge owner /></h2>
          <p className="text-xs text-muted-foreground">Todos usam o bot; só você vê a Administração. Cargos são selos (não dão acesso de admin).</p>
        </div>
        <label className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Buscar nick ou email" aria-label="Buscar membro" className="h-9 w-56 pl-8" />
        </label>
      </div>
      {q.isPending && <p className="p-5 text-sm text-muted-foreground">Carregando membros…</p>}
      {q.isError && <p className="p-5 text-sm text-destructive">{(q.error as Error).message}</p>}
      <ul className="divide-y divide-border/50">
        {rows.map((m) => <MemberLine key={m.userId} m={m} onOpen={() => setOpen(m)} />)}
      </ul>
      {q.data && <p className="border-t border-border/60 px-5 py-2.5 text-[11px] text-muted-foreground">{q.data.length} conta(s) no total.</p>}
      <ProfileDialog m={open} onClose={() => setOpen(null)} />
    </Card>
  );
}

function MemberLine({ m, onOpen }: { m: MemberRow; onOpen: () => void }) {
  const qc = useQueryClient();
  const viewer = useQuery(currentUserQuery).data;
  const viewerIsOwner = !!viewer?.isOwner;
  const setTitle = useServerFn(setMemberTitle);
  const grant = useServerFn(grantMemberCoins);
  const setAccess = useServerFn(setMemberAccess);
  const acc = useMutation({
    mutationFn: (access: "admin" | "moderator" | null) => setAccess({ data: { userId: m.userId, access } }),
    onSuccess: () => { toast.success("Acesso atualizado. A pessoa vê a mudança ao recarregar."); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const [amount, setAmount] = useState("100");
  const t = useMutation({
    mutationFn: (title: MemberTitle | null) => setTitle({ data: { userId: m.userId, title } }),
    onSuccess: () => { toast.success("Cargo atualizado."); void qc.invalidateQueries({ queryKey: KEY }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const g = useMutation({
    mutationFn: () => grant({ data: { userId: m.userId, amount: Math.floor(Number(amount)) } }),
    onSuccess: (r) => { toast.success(`Coins enviadas. Novo saldo: ${r.balance.toLocaleString("pt-BR")}`); void qc.invalidateQueries({ queryKey: KEY }); void qc.invalidateQueries({ queryKey: ARENA_STATUS_KEY }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const nick = m.nickname ?? m.email?.split("@")[0] ?? "sem nick";
  return (
    <li className={cn("flex flex-wrap items-center gap-3 px-5 py-3", m.isOwner && "bg-amber-500/[0.06]")}>
      <OwnerFrame owner={m.isOwner} size={40}><UserAvatar size={40} avatarId={m.avatarId} avatarPath={m.avatarPath} rank={null} /></OwnerFrame>
      <div className="min-w-[12rem] flex-1">
        <p className="font-bold">{nick}<StaffBadge owner={m.isOwner} title={m.title} /></p>
        <p className="truncate text-[11px] text-muted-foreground">{m.email ?? "—"} · último acesso {m.lastSignInAt ? formatDateTime(m.lastSignInAt, DEFAULT_TZ) : "—"}</p>
      </div>
      <div className="flex items-center gap-3 text-xs tabular-nums">
        <span><b className="text-warning">{m.coins.toLocaleString("pt-BR")}</b> Coins</span>
        <span><b className="text-success">{m.wins}</b>V · <b className="text-destructive">{m.losses}</b>D{m.pending ? ` · ${m.pending} pend.` : ""}</span>
      </div>
      {m.isOwner ? <span className="text-[11px] font-bold uppercase tracking-wide text-amber-300">Owner</span> : (
        <select aria-label={`Cargo de ${nick}`} value={m.title ?? ""} disabled={t.isPending}
          onChange={(e) => t.mutate((e.target.value || null) as MemberTitle | null)}
          className="h-8 rounded-md border border-border bg-background px-2 text-xs">
          <option value="">Sem cargo</option>
          {MEMBER_TITLES.map((x) => <option key={x} value={x}>{TITLE_NAME[x]}</option>)}
        </select>
      )}
      {!m.isOwner && (viewerIsOwner || m.access !== "admin") && m.userId !== viewer?.id && (
        <select aria-label={`Acesso de ${nick}`} value={m.access ?? ""} disabled={acc.isPending}
          onChange={(e) => acc.mutate((e.target.value || null) as "admin" | "moderator" | null)}
          title="Moderador vê tudo do site menos Administração. Admin também vê Administração e pode dar cargo de moderador. Só o dono dá admin."
          className={"h-8 rounded-md border bg-background px-2 text-xs font-semibold " + (m.access ? "border-red-500/60 text-red-200" : "border-border")}>
          <option value="">Acesso: usuário</option>
          <option value="moderator">Acesso: Moderador</option>
          {viewerIsOwner && <option value="admin">Acesso: Admin</option>}
        </select>
      )}
      <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (!g.isPending) g.mutate(); }}>
        <Input type="number" min={1} max={1000000} step={1} value={amount} onChange={(e) => setAmount(e.target.value)}
          aria-label={`Coins para ${nick}`} className="h-8 w-24 font-mono text-xs" />
        <Button type="submit" size="sm" variant="outline" disabled={g.isPending || !(Number(amount) >= 1)} className="h-8 gap-1">
          <Coins className="size-3.5 text-warning" aria-hidden="true" /> Enviar
        </Button>
      </form>
      <Button size="sm" variant="ghost" className="h-8 gap-1" onClick={onOpen}><Eye className="size-3.5" aria-hidden="true" /> Perfil</Button>
    </li>
  );
}

function ProfileDialog({ m, onClose }: { m: MemberRow | null; onClose: () => void }) {
  const fetch = useServerFn(getMemberProfile);
  const q = useQuery({ queryKey: ["admin_member_profile", m?.userId], queryFn: () => fetch({ data: { userId: m!.userId } }), enabled: !!m });
  const nick = m ? m.nickname ?? m.email?.split("@")[0] ?? "sem nick" : "";
  const settled = m ? m.wins + m.losses : 0;
  return (
    <Dialog open={!!m} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        {m && <>
          <DialogHeader>
            <div className="flex items-center gap-4">
              <OwnerFrame owner={m.isOwner} size={64}><UserAvatar size={64} avatarId={m.avatarId} avatarPath={m.avatarPath} rank={null} /></OwnerFrame>
              <div className="min-w-0">
                <DialogTitle className="font-display text-xl">{nick}<StaffBadge owner={m.isOwner} title={m.title} /></DialogTitle>
                <DialogDescription className="truncate">{m.email ?? "sem email"} · conta criada {m.createdAt ? formatDateTime(m.createdAt, DEFAULT_TZ) : "—"}</DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[["Coins", m.coins.toLocaleString("pt-BR"), "text-warning"], ["Palpites", String(m.picks), ""],
              ["V · D", `${m.wins} · ${m.losses}`, ""], ["WinRate", settled ? `${((m.wins / settled) * 100).toFixed(1).replace(".", ",")}%` : "—", "text-success"]]
              .map(([l, v, c]) => <div key={l} className="rounded-lg bg-surface-raised p-2"><p className="text-[11px] text-muted-foreground">{l}</p><p className={cn("font-display text-lg font-extrabold", c)}>{v}</p></div>)}
          </div>
          <h3 className="mt-2 text-sm font-bold">Últimos palpites</h3>
          {q.isPending && <p className="text-xs text-muted-foreground">Carregando…</p>}
          {q.data?.picks.length === 0 && <p className="text-xs text-muted-foreground">Nenhum palpite na Arena.</p>}
          <ul className="space-y-1">
            {q.data?.picks.map((p) => (
              <li key={p.id} className="flex items-center gap-2 rounded-md bg-surface px-2.5 py-1.5 text-xs">
                <span className={cn("w-14 font-bold", p.outcome === "won" ? "text-success" : p.outcome === "lost" ? "text-destructive" : "text-muted-foreground")}>{OUT[p.outcome] ?? p.outcome}</span>
                <span className="min-w-0 flex-1 truncate">{p.match} · <b>{p.picked}</b></span>
                <span className="tabular-nums text-muted-foreground">{p.stake ?? 0}c{p.odds ? ` @${p.odds.toFixed(2)}` : ""}</span>
              </li>
            ))}
          </ul>
          {!!q.data?.grants.length && <>
            <h3 className="mt-2 text-sm font-bold">Coins recebidas do dono</h3>
            <ul className="space-y-1 text-xs">
              {q.data.grants.map((g, i) => <li key={i} className="flex justify-between rounded-md bg-surface px-2.5 py-1.5"><span>+{g.amount.toLocaleString("pt-BR")} {g.note ? `· ${g.note}` : ""}</span><span className="text-muted-foreground">{formatDateTime(g.at, DEFAULT_TZ)}</span></li>)}
            </ul>
          </>}
        </>}
      </DialogContent>
    </Dialog>
  );
}
