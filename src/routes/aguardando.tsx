import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, ShieldX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { accountApprovalQuery, verifiedAuthUserQuery } from "@/lib/queries";

/** Closed site (owner 2026-11-24): a new account waits here until the owner approves it. */
export const Route = createFileRoute("/aguardando")({
  head: () => ({ meta: [{ title: "Aguardando aprovação — 7x" }, { name: "robots", content: "noindex" }] }),
  ssr: false,
  component: Waiting,
});

function Waiting() {
  const navigate = useNavigate();
  const client = useQueryClient();
  const user = useQuery(verifiedAuthUserQuery);
  const uid = user.data?.id ?? "";
  const status = useQuery({ ...accountApprovalQuery(uid), enabled: !!uid, refetchInterval: 10_000, staleTime: 0 });
  useEffect(() => { if (user.isFetched && !user.data) void navigate({ to: "/auth" }); }, [user.isFetched, user.data, navigate]);
  useEffect(() => { if (status.data === "approved") void navigate({ to: "/inicio" }); }, [status.data, navigate]);
  const rejected = status.data === "rejected";
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4 text-foreground">
      <section className="w-full max-w-md rounded-2xl border border-border/70 bg-card p-6 text-center">
        {rejected ? <ShieldX className="mx-auto size-10 text-red-400" aria-hidden="true" /> : <Clock className="mx-auto size-10 text-primary" aria-hidden="true" />}
        <h1 className="mt-3 text-xl font-black">{rejected ? "Acesso não liberado" : "Conta aguardando aprovação"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {rejected
            ? "A dona do site não liberou o acesso desta conta."
            : "O 7x é fechado: cada conta nova precisa ser aprovada pela dona do site. Esta página abre o site sozinha assim que a sua conta for aprovada."}
        </p>
        {user.data?.email && <p className="mt-3 font-mono text-xs text-muted-foreground">{user.data.email}</p>}
        <button type="button" className="mt-5 min-h-10 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-muted"
          onClick={async () => { await supabase.auth.signOut(); client.clear(); void navigate({ to: "/auth" }); }}>
          Sair
        </button>
      </section>
    </main>
  );
}
