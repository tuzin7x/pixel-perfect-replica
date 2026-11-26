import { useCallback, useEffect, useRef, useState } from "react";
import { friendlyOrderReason } from "@/lib/engine/order-reason";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Lock, LockOpen, ShieldCheck, Trash2, Wallet } from "lucide-react";
import {
  deleteMyWalletVault, finishMyRealOrder, getMyCopySignals, getMyWallet, reserveMyRealOrder, saveMyCopySettings, saveMyWalletVault,
} from "@/lib/my-wallet.functions";
import { normalizePrivateKey, openKey, passwordProblem, sealKey } from "@/lib/vault-crypto";
import { guardOrder, statusFromResponse } from "@/lib/engine/trading-guards";
import { ServerAccountCard } from "./server-account-card";
import { TerminalPageIntro, friendlyCard, friendlySubcard } from "@/features/terminal/components/terminal-friendly";

const usd = (c: number) => "US$ " + (c / 100).toFixed(2).replace(".", ",");
const STATUS: Record<string, string> = {
  detected: "reservada", discarded: "descartada", submitted: "enviada", partially_filled: "executada em parte", filled: "executada",
  rejected: "recusada", cancelled: "cancelada (nada executado)", failed: "falhou",
};
type Signal = { id: string; wallet: string; alias: string | null; conditionId: string; tokenId: string | null; outcome: string | null; price: number; usd: number; ts: number };

function useMyWallet() {
  const read = useServerFn(getMyWallet);
  return useQuery({ queryKey: ["my-wallet"], queryFn: () => read(), staleTime: 15_000, meta: { persist: false } });
}

/** Minha carteira (opção B, dona 2026-11-23): browser vault + copytrade while the tab is open. */
export function MyWalletView() {
  const q = useMyWallet();
  const [unlocked, setUnlocked] = useState<{ signer: string; unlockedAt: number } | null>(null);
  const d = q.data;
  return (
    <div className="space-y-5">
      <TerminalPageIntro eyebrow="Operações" title="Minha carteira" icon={Wallet}
        description="Sua conta da Polymarket, cifrada com a sua senha.">
        <p className="text-xs text-muted-foreground">As ordens são assinadas e enviadas do seu navegador. Elas só funcionam onde a Polymarket permite abrir posições a partir da sua conexão.</p>
      </TerminalPageIntro>
      <ServerAccountCard />
      {q.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {q.isError && <p role="alert" className="text-sm text-red-300">{(q.error as Error).message}</p>}
      {d && !d.vault && <CreateVault />}
      {d?.vault && !unlocked && <UnlockVault vault={d.vault} onUnlocked={setUnlocked} />}
      {d?.vault && unlocked && <UnlockedPanel onLock={() => setUnlocked(null)} signer={unlocked.signer} unlockedAt={unlocked.unlockedAt} />}
    </div>
  );
}

function CreateVault() {
  const save = useServerFn(saveMyWalletVault);
  const client = useQueryClient();
  const [funder, setFunder] = useState("");
  const [key, setKey] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setErr(null);
    try {
      if (!/^0x[0-9a-fA-F]{40}$/.test(funder.trim())) throw new Error("Endereço do perfil inválido (0x e 40 caracteres).");
      const pk = normalizePrivateKey(key);
      const p = passwordProblem(pw); if (p) throw new Error(p);
      if (pw !== pw2) throw new Error("As senhas não conferem.");
      if (!ack) throw new Error("Confirme que entendeu que a senha não pode ser recuperada.");
      setBusy(true);
      const { addressOf } = await import("@/lib/browser-trading");
      const signer = await addressOf(pk);
      const sealed = await sealKey(pk, pw);
      await save({ data: { signerAddress: signer, funderAddress: funder.trim().toLowerCase(), signatureType: 1, ...sealed } });
      setKey(""); setPw(""); setPw2("");
      void client.invalidateQueries({ queryKey: ["my-wallet"] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <section className={friendlyCard} aria-label="Criar cofre">
      <h2 className="flex items-center gap-2 text-lg font-bold"><KeyRound className="size-5" aria-hidden="true" /> Colocar minha carteira</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Na Polymarket: Perfil → Configurações → <b>Exportar chave privada</b>. Copie também o <b>endereço do perfil</b>, que é onde ficam os fundos.</li>
        <li>Cole os dois abaixo e crie uma senha só para este cofre, diferente da senha do 7x.</li>
        <li>A chave é cifrada <b>aqui no seu navegador</b> antes de sair. O 7x guarda só o texto cifrado.</li>
      </ol>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void submit(); }} autoComplete="off">
        <label className="text-sm font-semibold sm:col-span-2">Endereço do perfil (0x…)
          <input value={funder} onChange={(e) => setFunder(e.target.value)} spellCheck={false} className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm" />
        </label>
        <label className="text-sm font-semibold sm:col-span-2">Chave privada exportada
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm" />
        </label>
        <label className="text-sm font-semibold">Senha do cofre
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
        </label>
        <label className="text-sm font-semibold">Repita a senha
          <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
        </label>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" />
          Entendo que, se eu esquecer esta senha, ninguém consegue recuperar o cofre: terei de apagá-lo e colocar a chave de novo. Meus fundos continuam na minha conta da Polymarket.
        </label>
        {err && <p role="alert" className="text-sm text-red-300 sm:col-span-2">{err}</p>}
        <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-primary px-4 font-bold text-primary-foreground sm:col-span-2">
          <ShieldCheck className="mr-1 inline size-4" aria-hidden="true" />{busy ? "Cifrando…" : "Cifrar e guardar"}
        </button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Nunca envie a sua chave por chat, e-mail ou qualquer outro site. Desconfie de páginas que imitem o 7x.</p>
    </section>
  );
}

function UnlockVault({ vault, onUnlocked }: { vault: { funder_address: string; signature_type: number; ciphertext: string; iv: string; salt: string; iterations: number; signer_address: string }; onUnlocked: (u: { signer: string; unlockedAt: number }) => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const del = useServerFn(deleteMyWalletVault);
  const client = useQueryClient();
  const [confirmDel, setConfirmDel] = useState(false);
  const unlock = async () => {
    setErr(null); setBusy(true);
    try {
      const pk = await openKey(vault, pw);
      const { unlockSession } = await import("@/lib/browser-trading");
      const s = await unlockSession(pk, vault.funder_address, vault.signature_type);
      setPw("");
      onUnlocked({ signer: s.signer, unlockedAt: s.unlockedAt });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <section className={friendlyCard} aria-label="Desbloquear cofre">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Lock className="size-5" aria-hidden="true" /> Cofre bloqueado</h2>
      <p className="text-sm text-muted-foreground">Carteira <span className="font-mono">{vault.funder_address.slice(0, 6)}…{vault.funder_address.slice(-4)}</span>. Digite a senha do cofre para operar e ligar a cópia enquanto esta aba estiver aberta.</p>
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void unlock(); }}>
        <label className="min-w-[14rem] flex-1 text-sm font-semibold">Senha do cofre
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
        </label>
        <button type="submit" disabled={busy || !pw} className="min-h-10 rounded-lg bg-primary px-4 font-bold text-primary-foreground">
          <LockOpen className="mr-1 inline size-4" aria-hidden="true" />{busy ? "Abrindo…" : "Desbloquear"}
        </button>
      </form>
      {err && <p role="alert" className="mt-2 text-sm text-red-300">{err}</p>}
      <div className="mt-4 border-t border-border/60 pt-3 text-sm">
        {!confirmDel ? (
          <button type="button" onClick={() => setConfirmDel(true)} className="inline-flex items-center gap-1 text-muted-foreground hover:text-red-300"><Trash2 className="size-4" aria-hidden="true" /> Esqueci a senha / apagar cofre</button>
        ) : (
          <span className="flex flex-wrap items-center gap-2">Apagar o cofre? A cópia é desligada e você poderá colocar a chave de novo.
            <button type="button" onClick={() => void del().then(() => client.invalidateQueries({ queryKey: ["my-wallet"] }))} className="min-h-9 rounded-lg bg-red-600 px-3 font-bold text-white">Apagar</button>
            <button type="button" onClick={() => setConfirmDel(false)} className="min-h-9 rounded-lg border border-border px-3">Cancelar</button>
          </span>
        )}
      </div>
    </section>
  );
}

function UnlockedPanel({ onLock, signer, unlockedAt }: { onLock: () => void; signer: string; unlockedAt: number }) {
  const q = useMyWallet();
  const client = useQueryClient();
  const d = q.data!;
  const [geo, setGeo] = useState<{ blocked: boolean | null; country: string | null } | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    void (async () => {
      const bt = await import("@/lib/browser-trading");
      setGeo(await bt.myGeoblock());
      setBalance(await bt.myBalanceUsd());
    })();
  }, []);
  const lock = async () => { (await import("@/lib/browser-trading")).lockSession(); onLock(); };
  const copy = useCopyLoop(d.copy, unlockedAt, () => void client.invalidateQueries({ queryKey: ["my-wallet"] }));
  return (
    <>
      <section className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-500/[0.04] p-4" aria-label="Carteira desbloqueada">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold"><LockOpen className="size-5" aria-hidden="true" /> Cofre aberto nesta aba</h2>
          <button type="button" onClick={() => void lock()} className="min-h-9 rounded-lg border border-border px-3 text-sm font-semibold"><Lock className="mr-1 inline size-4" aria-hidden="true" />Bloquear agora</button>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className={friendlySubcard}><p className="text-xs text-muted-foreground">País que a Polymarket vê para você</p>
            <p className={"font-semibold " + (geo?.blocked === false ? "text-emerald-300" : "text-amber-300")}>{geo ? `${geo.country ?? "?"} · ${geo.blocked === false ? "liberado" : geo.blocked ? "bloqueado para novas ordens" : "não confirmado"}` : "verificando…"}</p></div>
          <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Saldo em USDC</p><p className="font-semibold">{balance == null ? "—" : "US$ " + balance.toFixed(2).replace(".", ",")}</p></div>
          <div className={friendlySubcard}><p className="text-xs text-muted-foreground">Usado hoje</p><p className="font-semibold">{usd(d.spentTodayCents)} de {usd(d.copy.max_day_cents)}</p></div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Assinando como <span className="font-mono">{signer.slice(0, 6)}…{signer.slice(-4)}</span>. Fechar a aba ou bloquear apaga a chave da memória e para a cópia.</p>
      </section>
      <CopySettings />
      <section className={friendlyCard} aria-label="Cópia automática">
        <h2 className="font-bold">Cópia automática</h2>
        <p className="text-sm">{d.copy.enabled ? (copy.running ? `Ligada: verificando a cada minuto. Última verificação ${copy.lastCheck ? new Date(copy.lastCheck).toLocaleTimeString("pt-BR") : "—"}.` : "Ligada, iniciando…") : "Desligada. Ligue nas regras abaixo."}</p>
        {copy.message && <p className="text-xs text-muted-foreground">{copy.message}</p>}
        {copy.pending.length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-semibold">Enquanto você estava fora ({copy.pending.length}): aprovar?</p>
            <ul className="mt-1 space-y-1 text-sm">
              {copy.pending.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2">
                  <span>{s.alias ?? s.wallet.slice(0, 6) + "…"} comprou <b>{s.outcome ?? "?"}</b> a {Math.round(s.price * 100)}¢ (US$ {Math.round(s.usd).toLocaleString("pt-BR")}) às {new Date(s.ts).toLocaleTimeString("pt-BR")}</span>
                  <span className="flex gap-2">
                    <button type="button" onClick={() => void copy.approve(s)} className="min-h-8 rounded-lg bg-emerald-600 px-2 text-xs font-bold text-white">Copiar agora</button>
                    <button type="button" onClick={() => copy.dismiss(s)} className="min-h-8 rounded-lg border border-border px-2 text-xs">Ignorar</button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section className={friendlyCard} aria-label="Minhas ordens reais">
        <h2 className="font-bold">Minhas ordens reais</h2>
        {d.orders.length ? (
          <ul className="mt-2 divide-y divide-border/60 text-sm">
            {d.orders.map((o: { id: string; created_at: string; source: string; outcome: string | null; amount_cents: number; limit_price: number; status: string; reason: string | null }) => (
              <li key={o.id} className="py-1.5">{new Date(o.created_at).toLocaleString("pt-BR")} · {o.source === "copytrade" ? "cópia" : "manual"} · {o.outcome ?? "—"} · {usd(o.amount_cents)} até {Math.round(Number(o.limit_price) * 100)}¢ · <b>{STATUS[o.status] ?? o.status}</b>{o.reason ? <span className="block text-xs text-muted-foreground" title={friendlyOrderReason(o.reason).tech ?? undefined}>{friendlyOrderReason(o.reason).text}</span> : null}</li>
            ))}
          </ul>
        ) : <p className="mt-1 text-sm text-muted-foreground">Nenhuma ordem ainda.</p>}
      </section>
    </>
  );
}

function CopySettings() {
  const q = useMyWallet();
  const save = useServerFn(saveMyCopySettings);
  const client = useQueryClient();
  const c = q.data!.copy;
  const [f, setF] = useState(() => ({ ...c, followsText: c.follows.join("\n") }));
  const m = useMutation({
    mutationFn: () => save({ data: { ...f, follows: f.followsText.split(/[\s,;]+/).filter(Boolean) } }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["my-wallet"] }),
  });
  const num = (k: keyof typeof f, scale = 1) => ({ value: Number(f[k]) / scale, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) * scale }) });
  return (
    <section className={friendlyCard} aria-label="Minhas regras de cópia">
      <h2 className="font-bold">Minhas regras de cópia</h2>
      <form className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <label className="col-span-2 flex items-center gap-2 text-sm font-semibold sm:col-span-3">
          <input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Copiar automaticamente enquanto esta aba estiver aberta
        </label>
        <label className="col-span-2 text-xs font-semibold sm:col-span-3">Carteiras que eu sigo (um endereço 0x por linha, até 50)
          <textarea value={f.followsText} onChange={(e) => setF({ ...f, followsText: e.target.value })} rows={3} spellCheck={false} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 font-mono text-xs" />
        </label>
        <label className="text-xs font-semibold">Por cópia (US$)<input type="number" min={1} {...num("max_order_cents", 100)} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" /></label>
        <label className="text-xs font-semibold">Máximo por dia (US$)<input type="number" min={1} {...num("max_day_cents", 100)} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" /></label>
        <label className="text-xs font-semibold">Preço máximo (¢)<input type="number" min={1} max={99} value={Math.round(Number(f.max_price) * 100)} onChange={(e) => setF({ ...f, max_price: Number(e.target.value) / 100 })} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" /></label>
        <label className="text-xs font-semibold">Operação original mínima (US$)<input type="number" min={1} {...num("min_source_usd")} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" /></label>
        <label className="text-xs font-semibold">Preço pode andar até (¢)<input type="number" min={0} max={50} value={Math.round(Number(f.max_drift) * 100)} onChange={(e) => setF({ ...f, max_drift: Number(e.target.value) / 100 })} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" /></label>
        <label className="text-xs font-semibold">Idade máxima do sinal (s)<input type="number" min={30} {...num("max_signal_age_s")} className="mt-1 block w-full rounded-lg border border-border bg-background px-2 py-2 text-sm" /></label>
        <button type="submit" disabled={m.isPending} className="col-span-2 min-h-10 rounded-lg bg-primary px-3 text-sm font-bold text-primary-foreground sm:col-span-3">Salvar regras</button>
        {m.isError && <p role="alert" className="col-span-2 text-sm text-red-300">{(m.error as Error).message}</p>}
        {m.isSuccess && <p role="status" className="col-span-2 text-sm text-emerald-300">Regras salvas.</p>}
      </form>
      <p className="mt-2 text-xs text-muted-foreground">O 7x só vê operações das carteiras nos mercados de CS2 que ele monitora. Cada cópia usa o seu valor fixo, nunca o tamanho da carteira original.</p>
    </section>
  );
}

/** Copy loop while the tab is open: new fills are copied automatically; fills from before the unlock wait for approval. */
function useCopyLoop(copy: { enabled: boolean; max_order_cents: number; max_day_cents: number; max_price: number; max_signal_age_s: number; min_source_usd: number; max_drift: number }, unlockedAt: number, refresh: () => void) {
  const readSignals = useServerFn(getMyCopySignals);
  const reserve = useServerFn(reserveMyRealOrder);
  const finish = useServerFn(finishMyRealOrder);
  const handled = useRef(new Set<string>());
  const [pending, setPending] = useState<Signal[]>([]);
  const [lastCheck, setLastCheck] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const execute = useCallback(async (s: Signal) => {
    handled.current.add(s.id);
    const bt = await import("@/lib/browser-trading");
    const [geo, ask] = await Promise.all([bt.myGeoblock(), bt.bestAsk(s.tokenId!)]);
    const limit = Math.min(copy.max_price, Math.round((s.price + copy.max_drift) * 100) / 100);
    const g = guardOrder({
      realTrading: true, copytradeReal: true, secretsOk: !!bt.currentSession(), geo,
      settings: { maxOrderCents: copy.max_order_cents, maxDayCents: copy.max_day_cents, maxPrice: copy.max_price, maxSignalAgeS: copy.max_signal_age_s, copyMinSourceUsd: copy.min_source_usd, maxPriceDrift: copy.max_drift },
      spentTodayCents: 0, // the server re-checks the daily total at reservation
      amountCents: copy.max_order_cents, side: "BUY", limitPrice: limit, bestPrice: ask, source: "copytrade",
      signalAgeS: Math.round((Date.now() - s.ts) / 1000), sourcePrice: s.price, sourceUsd: s.usd,
    });
    const r = await reserve({ data: { idempotencyKey: `copy:${s.id}`, source: "copytrade", sourceRef: s.id, tokenId: s.tokenId!, conditionId: s.conditionId, outcome: s.outcome, side: "BUY", limitPrice: limit, amountCents: copy.max_order_cents, geoblock: geo } });
    if (!r.ok) { if (!r.duplicate) refresh(); return; }
    if (!g.ok) { await finish({ data: { id: r.id, status: "discarded", reason: g.reasons.join(" ") } }); refresh(); return; }
    let res: any;
    try { res = await bt.buyFak(s.tokenId!, copy.max_order_cents / 100, limit); } catch (e) { res = { error: e instanceof Error ? e.message : String(e) }; }
    const status = statusFromResponse(res);
    await finish({ data: { id: r.id, status, reason: res?.errorMsg || res?.error || null, clobOrderId: res?.orderID ?? null, response: res ? { status: res.status ?? null, orderID: res.orderID ?? null, makingAmount: res.makingAmount ?? null, takingAmount: res.takingAmount ?? null } : null } });
    refresh();
  }, [copy, reserve, finish, refresh]);
  useEffect(() => {
    if (!copy.enabled) return;
    let alive = true;
    const tick = async () => {
      try {
        const { signals, followsTracked } = await readSignals();
        if (!alive) return;
        setLastCheck(Date.now());
        setMessage(followsTracked ? null : "Nenhuma das carteiras seguidas aparece nos mercados monitorados ainda.");
        const fresh = (signals as Signal[]).filter((s) => !handled.current.has(s.id));
        const old = fresh.filter((s) => s.ts < unlockedAt);
        setPending((p) => [...p, ...old.filter((s) => !p.some((x) => x.id === s.id))]);
        old.forEach((s) => handled.current.add(s.id));
        for (const s of fresh.filter((x) => x.ts >= unlockedAt)) await execute(s);
      } catch (e) {
        setMessage(e instanceof Error ? e.message : String(e));
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 60_000);
    return () => { alive = false; clearInterval(id); };
  }, [copy.enabled, readSignals, execute, unlockedAt]);
  return {
    running: copy.enabled && lastCheck != null, lastCheck, message, pending,
    approve: async (s: Signal) => { setPending((p) => p.filter((x) => x.id !== s.id)); await execute(s); },
    dismiss: (s: Signal) => setPending((p) => p.filter((x) => x.id !== s.id)),
  };
}
