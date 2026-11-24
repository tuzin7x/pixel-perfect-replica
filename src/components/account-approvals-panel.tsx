import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { UserCheck } from "lucide-react";
import { decideAccountApproval, listAccountApprovals } from "@/lib/approvals.functions";

const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Aprovações (owner 2026-11-24): new sign-ups wait here; nothing of the site opens for them before "Aprovar". */
export function AccountApprovalsPanel() {
  const read = useServerFn(listAccountApprovals);
  const decide = useServerFn(decideAccountApproval);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["account-approvals"], queryFn: () => read(), refetchInterval: 20_000, retry: 0, meta: { persist: false } });
  const m = useMutation({
    mutationFn: (v: { userId: string; status: "approved" | "rejected" }) => decide({ data: v }),
    onSuccess: () => { void client.invalidateQueries({ queryKey: ["account-approvals"] }); void client.invalidateQueries({ queryKey: ["alerts"] }); },
  });
  if (q.isError) return null; // not the owner
  const rows = q.data ?? [];
  const pending = rows.filter((r) => r.status === "pending");
  const decided = rows.filter((r) => r.status !== "pending").slice(0, 10);
  return (
    <section className="rounded-2xl border border-primary/40 bg-card p-4" aria-label="Aprovações de contas">
      <h2 className="flex items-center gap-2 text-lg font-black"><UserCheck className="size-5 text-primary" aria-hidden="true" /> Aprovações {pending.length > 0 && <span className="rounded-full bg-red-500 px-2 text-xs text-white">{pending.length}</span>}</h2>
      <p className="text-sm text-muted-foreground">Quem cria conta fica esperando aqui e não vê nada do site até você aprovar.</p>
      {q.isLoading ? <p className="mt-2 text-sm text-muted-foreground">Carregando…</p> : !pending.length ? <p className="mt-2 text-sm text-muted-foreground">Nenhum cadastro esperando.</p> : (
        <ul className="mt-3 divide-y divide-border/50">
          {pending.map((r) => (
            <li key={r.user_id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1"><b className="block truncate">{r.email ?? r.user_id}</b><span className="text-xs text-muted-foreground">pediu em {when(r.requested_at)}</span></span>
              <button type="button" disabled={m.isPending} onClick={() => m.mutate({ userId: r.user_id, status: "approved" })} className="min-h-9 rounded-md bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-500">Aprovar</button>
              <button type="button" disabled={m.isPending} onClick={() => m.mutate({ userId: r.user_id, status: "rejected" })} className="min-h-9 rounded-md border border-red-500/60 px-3 text-sm font-bold text-red-300 hover:bg-red-500/10">Recusar</button>
            </li>
          ))}
        </ul>
      )}
      {m.isError && <p className="mt-2 text-sm text-red-300">{(m.error as Error).message}</p>}
      {decided.length > 0 && (
        <details className="mt-3 text-sm"><summary className="cursor-pointer text-muted-foreground">Decididos recentemente</summary>
          <ul className="mt-1 space-y-1">{decided.map((r) => (
            <li key={r.user_id} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{r.email}</span>
              <span className={r.status === "approved" ? "text-emerald-300" : "text-red-300"}>{r.status === "approved" ? "aprovado" : "recusado"}</span>
              {r.status === "rejected" && <button type="button" onClick={() => m.mutate({ userId: r.user_id, status: "approved" })} className="text-xs underline">aprovar</button>}
            </li>))}</ul>
        </details>
      )}
    </section>
  );
}
