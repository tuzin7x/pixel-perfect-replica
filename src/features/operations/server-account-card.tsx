import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Server, Trash2 } from "lucide-react";
import { getMyServerAccount, removeMyServerKey, saveMyServerKey, setMyServerManual } from "@/lib/trading.functions";
import { normalizeKey, sealForRobot } from "@/lib/robot-seal";

const usd = (v: number | null | undefined) => (v == null ? "—" : "US$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/**
 * "Minha conta no servidor de Estocolmo" (owner 2026-11-24, option 2): paste the Polymarket key ONCE; the browser
 * seals it with the robot's public key, so only the robot opens it. Then bets go through the robot like the owner's.
 */
export function ServerAccountCard() {
  const read = useServerFn(getMyServerAccount);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["my-server-account"], queryFn: () => read(), refetchInterval: 15_000, meta: { persist: false } });
  const refresh = () => { void client.invalidateQueries({ queryKey: ["my-server-account"] }); void client.invalidateQueries({ queryKey: ["bet-route"] }); };
  const save = useServerFn(saveMyServerKey);
  const remove = useServerFn(removeMyServerKey);
  const toggle = useServerFn(setMyServerManual);
  const [pk, setPk] = useState("");
  const [funder, setFunder] = useState("");
  const [sig, setSig] = useState(1);
  const [err, setErr] = useState<string | null>(null);
  const saveM = useMutation({
    mutationFn: async () => {
      const robot = q.data?.robot;
      if (!robot) throw new Error("O servidor de Estocolmo está desligado agora; tente em instantes.");
      const k = normalizeKey(pk);
      if (!k) throw new Error("Chave inválida: são 64 letras/números (com ou sem 0x).");
      if (!/^0x[0-9a-fA-F]{40}$/.test(funder.trim())) throw new Error("Endereço da conta inválido (0x… com 40 caracteres).");
      const sealed = await sealForRobot(robot.spki, { privateKey: k, funder: funder.trim(), signatureType: sig });
      return save({ data: { sealed, keyId: robot.id, funder: funder.trim(), signatureType: sig } });
    },
    onSuccess: () => { setPk(""); setErr(null); refresh(); },
    onError: (e) => setErr(e instanceof Error ? e.message : "Erro."),
  });
  const removeM = useMutation({ mutationFn: () => remove(), onSuccess: refresh });
  const toggleM = useMutation({
    mutationFn: (on: boolean) => toggle({ data: { enabled: on } }),
    onMutate: (on) => client.setQueryData(["my-server-account"], (old: any) => (old ? { ...old, realManual: on } : old)),
    onSettled: refresh,
  });
  const d = q.data;
  if (!d || d.principal) return null;
  return (
    <section className="space-y-3 rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.04] p-4" aria-label="Minha conta no servidor">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Server className="size-5" aria-hidden="true" /> Minha conta no servidor de Estocolmo</h2>
      {!d.stored ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); saveM.mutate(); }}>
          <p className="text-sm text-muted-foreground">Cole a chave da sua conta Polymarket <b>uma vez</b>. Ela é trancada aqui no seu navegador com um cadeado que só o robô de Estocolmo abre; o site guarda só a versão trancada. Depois disso você aposta pelo servidor, sem precisar destravar nada.</p>
          <label className="block text-xs font-semibold">Chave privada (Polymarket › Settings › Export Private Key)
            <input type="password" autoComplete="off" spellCheck={false} value={pk} onChange={(e) => setPk(e.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 font-mono text-sm" />
          </label>
          <label className="block text-xs font-semibold">Endereço da sua conta (0x…, aparece no seu perfil)
            <input value={funder} onChange={(e) => setFunder(e.target.value)} spellCheck={false} placeholder="0x…" className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 font-mono text-sm" />
          </label>
          <label className="block text-xs font-semibold">Como você entra na Polymarket
            <select value={sig} onChange={(e) => setSig(Number(e.target.value))} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm">
              <option value={1}>E-mail ou Google</option>
              <option value={3}>Conta nova da Polymarket (deposit wallet)</option>
              <option value={2}>Carteira do navegador (MetaMask)</option>
            </select>
          </label>
          <button type="submit" disabled={saveM.isPending || !d.robot} className="min-h-10 w-full rounded-lg bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60">
            {saveM.isPending ? "Trancando e enviando…" : d.robot ? "Guardar no servidor" : "Servidor desligado agora"}
          </button>
          {err && <p role="alert" className="text-sm text-red-300">{err}</p>}
          <p className="text-[11px] text-muted-foreground">Se escolher o tipo errado, o robô troca sozinho para "conta nova" quando a Polymarket pedir.</p>
          <p className="text-[11px] text-muted-foreground">A chave fica no servidor da dona do 7x (ela tem acesso ao servidor). Use uma conta só para isso, com o valor que você vai apostar.</p>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-border/60 p-3 text-sm">
              <p className="text-xs text-muted-foreground">Servidor</p>
              <p className={"font-bold " + (d.alive ? "text-emerald-300" : "text-red-300")}>{d.alive ? `ligado · ${d.mode === "real" ? "modo real" : "modo teste"}` : "desligado"}</p>
            </div>
            <div className="rounded-xl border border-border/60 p-3 text-sm">
              <p className="text-xs text-muted-foreground">Sua chave</p>
              <p className={"font-bold " + (d.account?.keyOk ? "text-emerald-300" : "text-amber-300")}>{d.account?.keyOk ? "lida pelo servidor" : "aguardando o servidor ler"}</p>
              <p className="truncate font-mono text-[11px] text-muted-foreground">{d.stored.funder}</p>
            </div>
            <div className="rounded-xl border border-border/60 p-3 text-sm">
              <p className="text-xs text-muted-foreground">Saldo</p>
              <p className="font-mono text-lg font-bold">{usd(d.account?.balanceUsd)}</p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/60 p-3">
            <span className="text-sm font-semibold">Apostas reais (manual)</span>
            <button type="button" role="switch" aria-checked={d.realManual} aria-label="Apostas reais (manual)" disabled={toggleM.isPending}
              onClick={() => toggleM.mutate(!d.realManual)}
              className={"min-h-9 rounded-full border px-3 text-sm font-bold " + (d.realManual ? "border-emerald-500/60 text-emerald-300" : "border-border text-muted-foreground")}>
              {d.realManual ? "Ligado" : "Desligado"}
            </button>
          </div>
          <button type="button" disabled={removeM.isPending} onClick={() => { if (window.confirm("Tirar sua chave do servidor? Você poderá colar de novo depois.")) removeM.mutate(); }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs text-muted-foreground hover:text-red-200">
            <Trash2 className="size-3.5" aria-hidden="true" /> Tirar minha chave do servidor
          </button>
        </div>
      )}
    </section>
  );
}
