import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Crown, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { getEliteCandidates, getEliteList, markEliteWallet } from "@/lib/elite-wallets.functions";
import { ELITE_KEY } from "@/lib/use-elite-wallets";
import { WalletChip } from "@/components/wallet-chip";
import { relativeTime } from "@/lib/relative-time";

const usd = (x: number | null | undefined) => (x == null ? "—" : "US$ " + Math.round(x).toLocaleString("pt-BR"));
const LIST_KEY = ["elite-list-v2"] as const;

/**
 * The shared elite list (owner 2026-11-25): anyone approved adds a wallet (address, Polymarket profile link or name)
 * or removes one, and the change is the same for everyone. The bot never adds a wallet by itself.
 */
export function EliteListCard() {
  const read = useServerFn(getEliteList);
  const mark = useServerFn(markEliteWallet);
  const client = useQueryClient();
  const q = useQuery({ queryKey: LIST_KEY, queryFn: () => read(), staleTime: 15_000 });
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (wallet: string, on: boolean) => {
    setBusy(on ? "add" : wallet); setMsg(null);
    try {
      const r = await mark({ data: { wallet, on } });
      setMsg({ ok: true, text: on ? `Carteira ${r.address.slice(0, 6)}…${r.address.slice(-4)} adicionada à elite para todos.` : "Carteira removida da elite para todos." });
      if (on) setInput("");
      await Promise.all([client.invalidateQueries({ queryKey: LIST_KEY }), client.invalidateQueries({ queryKey: ELITE_KEY }), client.invalidateQueries({ queryKey: ["integrity", "elite-ranking-v2"] })]);
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Não deu para salvar." }); } finally { setBusy(null); }
  };
  const list = Array.isArray(q.data) ? q.data : [];
  return (
    <section className="rounded-2xl border border-yellow-400/40 bg-card p-4" aria-label="Carteiras elite">
      <h2 className="flex items-center gap-2 text-lg font-black"><Crown className="size-5 text-yellow-300" aria-hidden="true" />Carteiras elite <span className="text-sm font-semibold text-muted-foreground">({list.length})</span></h2>
      <p className="mt-1 text-sm text-muted-foreground">Uma lista só para todo mundo: quem adicionar ou remover muda para todos. Elas ganham a 👑 em todo o site e viram a referência para achar candidatas e para rastrear suspeitos. O bot nunca adiciona sozinho.</p>
      <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (input.trim()) void run(input.trim(), true); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Endereço 0x…, link polymarket.com/@nome ou nome do perfil"
          aria-label="Carteira para adicionar" className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm" />
        <button type="submit" disabled={!input.trim() || busy !== null}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-yellow-400 px-4 text-sm font-black text-black disabled:opacity-50">
          {busy === "add" ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Adicionar
        </button>
      </form>
      {msg && <p role="status" className={"mt-2 text-sm " + (msg.ok ? "text-emerald-300" : "text-red-300")}>{msg.text}</p>}
      {q.isLoading ? <p className="mt-3 text-sm text-muted-foreground">Carregando…</p> : !list.length ? <p className="mt-3 text-sm text-muted-foreground">Nenhuma carteira elite ainda.</p> : (
        <ul className="mt-3 divide-y divide-border/50">
          {list.map((w: { address: string; username: string | null; addedAt: number; pnl: number | null }) => (
            <li key={w.address} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2"><b className="truncate">{w.username ?? "sem nome"}</b><WalletChip address={w.address} /></p>
                <p className="text-xs text-muted-foreground">adicionada {relativeTime(w.addedAt)}{w.pnl != null ? ` · lucro público ${usd(w.pnl)}` : ""}</p>
              </div>
              <button type="button" disabled={busy !== null} onClick={() => { if (window.confirm("Tirar esta carteira da elite para todos?")) void run(w.address, false); }}
                className="inline-flex size-9 items-center justify-center rounded-lg border border-border text-muted-foreground hover:border-red-500/60 hover:text-red-300 disabled:opacity-50" aria-label={`Remover ${w.username ?? w.address} da elite`}>
                {busy === w.address ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Wallets that bet like the elite, with the reasons. Suggestions only: a person decides to add them. */
export function EliteCandidatesCard() {
  const read = useServerFn(getEliteCandidates);
  const mark = useServerFn(markEliteWallet);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["elite-candidates-v2"], queryFn: () => read(), staleTime: 10 * 60_000 });
  const [added, setAdded] = useState<Set<string>>(new Set());
  const d = q.data ? { ...q.data, candidates: Array.isArray((q.data as any).candidates) ? (q.data as any).candidates : [] } : undefined;
  const add = async (a: string) => {
    try { await mark({ data: { wallet: a, on: true } }); setAdded((s) => new Set(s).add(a)); await Promise.all([client.invalidateQueries({ queryKey: LIST_KEY }), client.invalidateQueries({ queryKey: ELITE_KEY })]); } catch { /* shown by the list */ }
  };
  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4" aria-label="Candidatas a elite">
      <h2 className="flex items-center gap-2 text-lg font-black"><Sparkles className="size-5 text-primary" aria-hidden="true" />Candidatas a elite</h2>
      <p className="mt-1 text-sm text-muted-foreground">Carteiras que apostam parecido com as elite: onde põem o dinheiro (CS, mapas ou série), tamanho da aposta, preço que pegam, frequência e lucro público. Comparadas com quem mais apostou em CS nos últimos 14 dias. Só sugestão: ninguém entra na elite sem alguém adicionar.</p>
      {q.isLoading ? <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Comparando carteiras com as elite (a primeira vez leva até 1 min)…</p>
        : q.isError || !d ? <p className="mt-3 text-sm text-red-300">Não foi possível comparar agora.</p>
        : !d.eliteCount ? <p className="mt-3 text-sm text-muted-foreground">Adicione carteiras elite acima: elas são a referência.</p>
        : !d.elite ? <p className="mt-3 text-sm text-muted-foreground">As elite ainda não têm apostas públicas suficientes para montar o perfil.</p>
        : (
          <>
            <p className="mt-3 rounded-xl border border-yellow-400/30 bg-yellow-400/5 p-3 text-xs text-muted-foreground">
              <b className="text-foreground">Perfil das elite:</b> {Math.round(d.elite.csShare * 100)}% do dinheiro em CS · {Math.round(d.elite.mapShare * 100)}% em mapas/handicap/total ·
              aposta típica {usd(d.elite.medianStake)} · compra em média a {Math.round(d.elite.avgBuyPrice * 100)}¢ · {d.elite.perDay.toFixed(1).replace(".", ",")} apostas por dia ativo.
              {d.compared ? ` ${d.compared} carteiras comparadas.` : ""}
            </p>
            {!d.candidates.length ? <p className="mt-3 text-sm text-muted-foreground">Nenhuma carteira ficou parecida o bastante (nota 60+, com lucro e 20+ apostas) desta vez.</p> : (
              <ol className="mt-3 divide-y divide-border/50">
                {d.candidates.map((c: any) => (
                  <li key={c.address} className="flex gap-3 py-3">
                    <span className="flex size-10 shrink-0 flex-col items-center justify-center rounded-full bg-primary/15 font-mono text-sm font-black text-primary" title="Nota de semelhança com as elite (0 a 100)">{c.score}</span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2"><b className="truncate">{c.name ?? "sem nome"}</b><WalletChip address={c.address} /></p>
                      <p className="text-xs text-muted-foreground">{usd(c.csUsd14d)} em {c.matches14d} jogos de CS nos últimos 14 dias</p>
                      <ul className="mt-1 flex flex-wrap gap-1.5">{c.reasons.map((r: string) => <li key={r} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">{r}</li>)}</ul>
                    </div>
                    <button type="button" disabled={added.has(c.address)} onClick={() => void add(c.address)}
                      className="h-9 shrink-0 self-center rounded-lg border border-yellow-400/60 px-3 text-xs font-black text-yellow-200 hover:bg-yellow-400/10 disabled:opacity-60">
                      {added.has(c.address) ? "Adicionada 👑" : "Adicionar à elite"}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
    </section>
  );
}
