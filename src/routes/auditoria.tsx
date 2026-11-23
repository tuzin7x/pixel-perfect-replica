import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { Brand } from "@/components/brand";
import { useHasLocalSession } from "@/lib/use-local-session";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QueryErrorNotice } from "@/components/query-error";
import { getPublicLedger, getPublicLedgerV2, getPublicOutcomeLedger } from "@/lib/public-ledger.functions";
import { LEDGER_GENESIS, LEDGER_V2_GENESIS, LEDGER_V2_START, OUTCOME_LEDGER_GENESIS, sha256 } from "@/lib/engine/ledger-digest";

export const Route = createFileRoute("/auditoria")({
  // Client-rendered: the persisted query cache would otherwise differ from the
  // server HTML on first paint (React hydration error #418).
  ssr: false,
  head: () => ({
    meta: [
      { title: "Auditoria pública — 7x Intelligence" },
      { name: "description", content: "Selo diário à prova de edição de todos os palpites registrados pelo 7x." },
      { "property": "og:title", "content": "Auditoria pública — 7x Intelligence" },
      { "property": "og:description", "content": "Selo diário à prova de edição de todos os palpites registrados pelo 7x." },
      { "property": "og:type", "content": "website" },
      { "name": "twitter:card", "content": "summary" },
    ],
  }),
  component: AuditPage,
});

type Check = "idle" | "running" | "ok" | "fail";

type SealRow = { day: string; count: number; digest: string; prev_chain: string; chain: string };

function DayRow({ d, textBase, genesis, query = "" }: { d: SealRow; textBase: string; genesis: string; query?: string | undefined }) {
  const [state, setState] = useState<Check>("idle");
  const verify = async () => {
    setState("running");
    try {
      const text = await (await fetch(`${textBase}/${d.day}${query}`)).text();
      const digest = await sha256(text);
      const chain = await sha256((d.prev_chain || genesis) + ":" + digest);
      setState(digest === d.digest && chain === d.chain ? "ok" : "fail");
    } catch {
      setState("fail");
    }
  };
  return (
    <tr className="border-b border-border/30 align-top">
      <td className="py-2 font-semibold">{d.day.split("-").reverse().join("/")}</td>
      <td className="text-right tabular-nums">{d.count}</td>
      <td className="max-w-[14rem] truncate pl-3 font-mono text-[10px] text-muted-foreground" title={d.digest}>{d.digest}</td>
      <td className="max-w-[14rem] truncate pl-3 font-mono text-[10px] text-muted-foreground" title={d.chain}>{d.chain}</td>
      <td className="pl-3">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" className="h-11 min-w-11 px-2 text-[11px] sm:h-7" onClick={verify} disabled={state === "running"}>
            {state === "running" ? <Loader2 className="size-3 animate-spin" /> : "Verificar"}
          </Button>
          {state === "ok" && <span className="flex items-center gap-1 text-[11px] font-semibold text-success"><CheckCircle2 className="size-3.5" />confere</span>}
          {state === "fail" && <span className="flex items-center gap-1 text-[11px] font-semibold text-destructive"><XCircle className="size-3.5" />não confere</span>}
          <a className="inline-flex min-h-11 min-w-11 items-center justify-center text-[11px] text-primary underline underline-offset-2 sm:min-h-0 sm:min-w-0" href={`${textBase}/${d.day}${query}`} target="_blank" rel="noreferrer">dados</a>
        </div>
      </td>
    </tr>
  );
}

function ChainTable({ days, loading, error, onRetry, retrying, textBase, genesis, countLabel, empty, query }: {
  days: SealRow[]; loading: boolean; error?: unknown; onRetry?: () => void; retrying?: boolean; textBase: string; genesis: string; countLabel: string; empty: string; query?: string | undefined;
}) {
  const total = days.reduce((s, d) => s + d.count, 0);
  return (
    // Scrollable on phones: focusable and named so keyboard users can scroll it (axe, designer v1).
    <Card className="overflow-x-auto p-4" tabIndex={0} role="region" aria-label={"Selos diários: " + countLabel.toLowerCase()}>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span><b className="text-foreground">{days.length}</b> dias selados</span>
        <span><b className="text-foreground">{total}</b> {countLabel.toLowerCase()} cobertos</span>
        {days[0] && <span>Último elo da cadeia: <code className="font-mono text-[10px] text-foreground">{days[0].chain.slice(0, 24)}…</code></span>}
      </div>
      {loading ? <p className="text-sm text-muted-foreground" role="status">Carregando…</p> : error ? (
        <QueryErrorNotice what="os selos" error={error} onRetry={onRetry} retrying={retrying} />
      ) : days.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <table className="w-full min-w-[46rem] text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border/60 text-left"><th className="py-2">Dia (UTC)</th><th className="text-right">{countLabel}</th><th className="pl-3">Selo do dia</th><th className="pl-3">Cadeia</th><th className="pl-3">Conferir</th></tr>
          </thead>
          <tbody>{days.map((d) => <DayRow key={d.day} d={d} textBase={textBase} genesis={genesis} query={query} />)}</tbody>
        </table>
      )}
    </Card>
  );
}

function AuditPage() {
  const fetchLedger = getPublicLedger;
  const signedIn = useHasLocalSession();
  const q = useQuery({ queryKey: ["public_ledger_v1"], queryFn: () => fetchLedger(), staleTime: 5 * 60_000 });
  const qo = useQuery({ queryKey: ["public_outcome_ledger_v1"], queryFn: () => getPublicOutcomeLedger(), staleTime: 5 * 60_000 });
  const q2 = useQuery({ queryKey: ["public_ledger_v2"], queryFn: () => getPublicLedgerV2(), staleTime: 5 * 60_000 });
  const days: SealRow[] = (q.data ?? []).map((d) => ({ ...d, count: d.opinions_count }));
  const outcomeDays: SealRow[] = qo.data ?? [];
  const v2Days: SealRow[] = q2.data ?? [];
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <Brand />
        {signedIn
          ? <Link to="/painel" className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-primary">Abrir Painel</Link>
          : <Link to="/auth" className="inline-flex min-h-11 items-center px-1 text-sm font-semibold text-primary">Entrar</Link>}
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 pb-16">
        <div className="space-y-2">
          <h1 className="flex items-center gap-2 font-display text-3xl font-extrabold"><ShieldCheck className="size-7 text-primary" />Auditoria pública</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Todo palpite do 7x é gravado antes do jogo. Uma vez por dia, depois que todos os jogos daquele dia começaram, os palpites são
            reduzidos a um código SHA-256 (o "selo"), e cada selo é encadeado ao anterior. Se qualquer palpite antigo fosse editado, apagado
            ou inserido depois, o selo daquele dia e todos os seguintes deixariam de conferir. Guarde o último código da cadeia: ele prova o histórico inteiro até aquele dia.
          </p>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Uma cópia diária das duas cadeias também fica fora do banco de dados, no GitHub (branch <code className="font-mono text-xs">ledger-anchor</code>, arquivo <code className="font-mono text-xs">ledger/anchor.csv</code>).
          </p>
        </div>
        <h2 className="text-lg font-bold">Palpites</h2>
        <ChainTable days={days} loading={q.isLoading} error={q.isError ? q.error : undefined} onRetry={() => void q.refetch()} retrying={q.isFetching} textBase="/api/public/ledger" genesis={LEDGER_GENESIS} countLabel="Registros"
          empty="O primeiro selo é gravado automaticamente nos próximos minutos." />
        <div className="space-y-1">
          <h2 className="text-lg font-bold">Resultados</h2>
          <p className="max-w-3xl text-xs text-muted-foreground">
            Segunda cadeia, independente da primeira: os resultados (vitória, derrota ou anulado) dos palpites liquidados em cada dia, com o time vencedor e o horário da liquidação (relógio do servidor), selados dois dias depois.
            Um resultado alterado depois de selado quebra o selo daquele dia e de todos os seguintes.
          </p>
        </div>
        <ChainTable days={outcomeDays} loading={qo.isLoading} error={qo.isError ? qo.error : undefined} onRetry={() => void qo.refetch()} retrying={qo.isFetching} textBase="/api/public/ledger-outcomes" genesis={OUTCOME_LEDGER_GENESIS}
          countLabel="Resultados" empty="O primeiro selo de resultados é gravado automaticamente pelo job diário." />
        <div className="space-y-1">
          <h2 className="text-lg font-bold">Palpites, versão 2 (com os dados de entrada)</h2>
          <p className="max-w-3xl text-xs text-muted-foreground">
            Terceira cadeia, a partir de {LEDGER_V2_START.split("-").reverse().join("/")}: a mesma linha da primeira mais o SHA-256 de todos os dados de entrada congelados do palpite
            (JSON com as chaves em ordem alfabética). Assim, editar qualquer dado de entrada depois, e não só a probabilidade, quebra o selo. A cadeia original continua sendo selada sem mudança.
          </p>
        </div>
        <ChainTable days={v2Days} loading={q2.isLoading} error={q2.isError ? q2.error : undefined} onRetry={() => void q2.refetch()} retrying={q2.isFetching} textBase="/api/public/ledger" query="?v=2" genesis={LEDGER_V2_GENESIS}
          countLabel="Registros" empty="O primeiro selo da versão 2 é gravado automaticamente dois dias depois do dia inicial." />
        <Card className="space-y-2 p-4 text-xs text-muted-foreground">
          <h2 className="text-sm font-bold text-foreground">Como conferir sozinho</h2>
          <p>1. Baixe os dados de um dia ("dados"): uma linha por registro, com id, partida, times, time escolhido, tipo, base, horário do jogo, horário do registro e probabilidade.</p>
          <p>2. Calcule o SHA-256 do texto: deve ser igual ao "Selo do dia".</p>
          <p>3. Calcule SHA-256 de <code className="font-mono">cadeia_do_dia_anterior + ":" + selo_do_dia</code> (no primeiro dia, a cadeia anterior é <code className="font-mono">{LEDGER_GENESIS}</code>): deve ser igual à "Cadeia".</p>
          <p>O resultado (vitória/derrota) não entra no selo dos palpites, só o palpite. Abstenções também ficam registradas.</p>
          <p>Resultados: cada linha tem id do registro, resultado (won/lost/void), time vencedor e horário da liquidação; a primeira cadeia anterior é <code className="font-mono">{OUTCOME_LEDGER_GENESIS}</code>.</p>
          <p>Versão 2: cada linha termina com o SHA-256 dos dados de entrada do palpite; a primeira cadeia anterior é <code className="font-mono">{LEDGER_V2_GENESIS}</code>. Arquivo externo: <code className="font-mono">ledger/anchor-v2.csv</code>.</p>
        </Card>
      </main>
    </div>
  );
}
