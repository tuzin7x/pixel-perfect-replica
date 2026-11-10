import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Wallet } from "lucide-react";
import { getBankrolls, type BankView, type Bankrolls } from "@/lib/bankroll.functions";
import { stopRuleHit, v3Stopped } from "@/lib/engine/bankrolls";
import { cn } from "@/lib/utils";

const usd = (x: number) => `US$ ${x.toFixed(2).replace(".", ",")}`;
const pct = (x: number | null) => (x === null ? "—" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1).replace(".", ",")}%`);
const odd = (x: number) => x.toFixed(2).replace(".", ",");

function Curve({ points, tone }: { points: number[]; tone: "up" | "down" | "flat" }) {
  if (points.length < 2) return <p className="text-[11px] text-muted-foreground">A curva aparece depois da primeira aposta liquidada.</p>;
  const W = 220, H = 48, min = Math.min(...points), max = Math.max(...points), span = Math.max(1, max - min);
  const xs = (i: number) => (i / (points.length - 1)) * W, ys = (v: number) => H - ((v - min) / span) * H;
  const d = points.map((v, i) => `${i ? "L" : "M"}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-12 w-full" role="img" aria-label="Evolução do saldo">
      <line x1="0" x2={W} y1={ys(50)} y2={ys(50)} stroke="currentColor" strokeOpacity="0.2" strokeDasharray="3 4" />
      <path d={d} fill="none" stroke={tone === "up" ? "#34d399" : tone === "down" ? "#f87171" : "currentColor"} strokeOpacity={tone === "flat" ? 0.6 : 1} strokeWidth="2" />
    </svg>
  );
}

function BankCard({ b, cuts }: { b: BankView; cuts?: Bankrolls["cuts"] }) {
  const s = b.state;
  const tone = s.balance > b.start + 0.005 ? "up" : s.balance < b.start - 0.005 ? "down" : "flat";
  const exposure = s.balance > 0 ? s.open / s.balance : 0;
  return (
    <div className="space-y-2 rounded-xl border border-border/70 bg-card/60 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold">{b.label}</p>
        <span className="flex shrink-0 flex-wrap justify-end gap-1">
          {b.tag && <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">{b.tag}</span>}
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">fictício</span>
        </span>
      </div>
      <p className="text-[11px] text-muted-foreground">{b.rule}</p>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className={cn("font-mono text-2xl font-black", tone === "up" ? "text-success" : tone === "down" ? "text-destructive" : "text-foreground")}>{usd(s.balance)}</p>
        <p className="text-xs text-muted-foreground">
          {/* Net ROI first (bank manager round 2): it is what a bettor would really keep. */}
          <span title={b.id === "controlada-v3" ? "Saldo e resultado desta banca já descontam a taxa de quem toma liquidez na Polymarket (0,05 × p × (1 − p) por share)." : "Mesmas apostas pagando a taxa de quem toma liquidez na Polymarket (0,05 × p × (1 − p) por share). As regras e o saldo da banca continuam brutos."}>ROI líquido da taxa da Polymarket <b className="text-foreground">{pct(b.roiNet)}</b></span>
          {b.id !== "controlada-v3" && <> · bruto {pct(s.roi)}</>}
          {" "}· {s.won}V–{s.lost}D · em jogo {usd(s.open)} · pico {usd(s.peak)} · queda atual {(s.drawdown * 100).toFixed(0)}% (pior {(s.maxDrawdown * 100).toFixed(0)}%)</p>
      </div>
      {b.roiNet95 && <p className="text-[11px] text-muted-foreground">ROI líquido (Σ resultado / Σ stake): IC95 {pct(b.roiNet95.lo)} a {pct(b.roiNet95.hi)}
        {b.roi95 && b.id !== "controlada-v3" && <> · bruto {pct(b.roi95.lo)} a {pct(b.roi95.hi)}</>} ({s.won + s.lost} liquidadas)</p>}
      {b.active && (
        <p className="text-[11px] text-muted-foreground">
          {b.id === "controlada-v3" ? "Contador próprio" : "CLV das próprias apostas"}: {b.clv.netN}{b.id === "controlada-v3" && "/150"} com fechamento
          {b.clv.netN > 0 && <> · líquido da taxa {pct(b.clv.netMean)}{b.clv.netLo !== null && b.clv.netHi !== null && <> (IC95 {pct(b.clv.netLo)} a {pct(b.clv.netHi)})</>} · bruto {pct(b.clv.mean)}</>}
          {b.id === "controlada-v3" && <> · regra 150+ e IC95 acima de zero: <b className="text-foreground">{GATE_TEXT[b.clv.gate]}</b></>}
          {b.control && <>. É o custo de apostar sem vantagem: o esperado é negativo.</>}
        </p>
      )}
      {s.open > 0 && (
        <p className="text-[11px] text-muted-foreground">Se todas as abertas perderem: saldo {usd(s.balance - s.open)}, queda de {(s.worstDrawdown * 100).toFixed(0)}% desde o pico.</p>
      )}
      {b.today && <p className="text-[11px] text-muted-foreground">Apostado hoje (jogos de hoje, UTC): {usd(b.today.staked)} de {usd(b.today.cap)} (teto de 6% do saldo)</p>}
      {/* The control (agressiva-v2) has no stop rule; controlada-v3's stop is enforced by the database. */}
      {b.stopEnforced
        ? v3Stopped(s) && <p className="text-xs font-semibold text-destructive">Queda de {(s.maxDrawdown * 100).toFixed(0)}% desde o pico: o banco de dados bloqueia novas apostas desta banca de vez; só volta como banca nova, depois do Auditor.</p>
        : !b.control && stopRuleHit(s) && <p className="text-xs font-semibold text-destructive">Queda de {(s.drawdown * 100).toFixed(0)}% desde o pico: regra de parada atingida; o resultado deixa de valer como evidência até o Auditor revisar.</p>}
      {s.broken && <p className="text-xs font-semibold text-destructive">Banca quebrada: saldo abaixo do mínimo. Não há recarga.</p>}
      {!s.broken && exposure > 0.5 && (
        <p className="text-xs font-semibold text-warning">Atenção: {(exposure * 100).toFixed(0)}% do saldo está em jogo ao mesmo tempo.</p>
      )}
      {b.id === "controlada-v3" && s.bets === 0 && (
        <p className="text-[11px] text-muted-foreground">
          Nenhuma aposta, como pré-registrado: com β = 0 a probabilidade é o próprio preço justo do mercado, e depois do spread e da taxa
          o valor nunca chega a 3%. Só aposta quando uma informação nova passar no teste contra o fechamento.
        </p>
      )}
      {b.active && b.id !== "controlada-v3" && s.bets === 0 && cuts && cuts.total > 0 && (
        <p className="text-[11px] text-muted-foreground">
          Nenhuma aposta ainda: das {cuts.total} candidatas dos últimos 7 dias, {cuts.shallow} tinham liquidez no melhor preço abaixo de US$ 10
          e {cuts.oddsBelowMin} odd abaixo de 1,50. Não é falha: as regras recusam o que o livro não sustenta.
        </p>
      )}
      <Curve points={b.curve} tone={tone} />
      {b.open.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Stake simulada (abertas)</p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {b.open.slice(0, 6).map((x) => (
              <li key={x.matchId} className="flex justify-between gap-2">
                <span className="truncate"><b>{x.picked}</b> <span className="text-muted-foreground">vs {x.opponent} · odd {odd(x.odds)}</span>
                  {x.oldEntry && <span className="ml-1 rounded bg-warning/15 px-1 text-[9px] font-semibold text-warning" title="Entrada com preço antigo ou sem liquidez conhecida (regras v1)">entrada antiga</span>}</span>
                <span className="font-mono font-semibold">{usd(x.stake)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {b.recent.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {b.recent.slice(0, 4).map((x, i) => (
            <li key={x.matchId + i} className="flex justify-between gap-2">
              <span className="truncate">{x.picked} @ {odd(x.odds)}</span>
              <span className={cn("font-mono", (x.pnl ?? 0) > 0 ? "text-success" : (x.pnl ?? 0) < 0 ? "text-destructive" : "")}>{x.pnl === null ? "—" : `${x.pnl >= 0 ? "+" : ""}${usd(x.pnl)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Active fictitious US$ 50 bankrolls (control agressiva-v2, controlada-v2, controlada-v3) side by side; archived v1 banks below, collapsed. */
export function BankrollsPanel({ className, collapsed = false }: { className?: string; collapsed?: boolean }) {
  const fetch = useServerFn(getBankrolls);
  const q = useQuery({ queryKey: ["bankrolls_v5"], queryFn: () => fetch(), staleTime: 60_000 });
  const d = q.data;
  // Reserve the space while loading so the page below does not jump (CLS, performance review
  // 2026-11-09). Phones: the loaded line is 110 px at 360-430 px wide with the three active banks
  // one per line (66 px moved the Painel list 44 px; measured on the published site 2026-11-10).
  if (!d) return q.isError
    ? <p className={cn("rounded-xl border border-warning/40 bg-warning/5 p-3 text-xs text-warning", className)} role="status">Bancas fictícias indisponíveis agora; nada foi alterado nelas.</p>
    : <div aria-hidden="true" className={cn("h-[110px] rounded-xl border border-border/40 bg-card/30 sm:h-[50px]", !collapsed && "md:h-[420px]", className)} />;
  const active = d.banks.filter((b) => b.active), archived = d.banks.filter((b) => !b.active && b.state.bets > 0);
  const caveat = <Caveat d={d} />;
  const cards = (
    <>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{active.map((b) => <BankCard key={b.id} b={b} cuts={d.cuts} />)}</div>
      {archived.length > 0 && (
        <details className="rounded-xl border border-dashed border-border/70 p-3">
          <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-muted-foreground sm:min-h-0 sm:py-0">
            Regras antigas (v1, sem novas apostas): {archived.map((b) => b.label + " " + usd(b.state.balance)).join(" · ")}
          </summary>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Aposentadas em 09/11 porque aceitavam preço antigo, liquidez desconhecida e valor abaixo de 3%. As abertas ainda liquidam; não somam nas bancas atuais.
          </p>
          <div className="mt-2 grid gap-3 md:grid-cols-2">{archived.map((b) => <BankCard key={b.id} b={b} />)}</div>
        </details>
      )}
    </>
  );
  return (
    <section aria-label="Bancas fictícias" className={cn("space-y-3", className)}>
      {/* Phones (and the Painel on any screen): one summary line, tap to open. */}
      <details className={cn("rounded-xl border border-border/70 bg-card/60 p-3", !collapsed && "md:hidden")}>
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 text-sm sm:min-h-0">
          <Wallet className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="font-bold">Bancas fictícias</span>
          <span className="rounded bg-muted px-1 py-0.5 text-[9px] font-bold uppercase text-muted-foreground">fictício · amostra pequena</span>
          {/* Every bank always in full (designer review 2026-11-09). One bank per line on phones:
              the old single nowrap line was 594 px wide at 360 px (designer v1). */}
          <span className="flex w-full flex-col font-mono text-xs text-muted-foreground sm:ml-auto sm:w-auto sm:flex-row sm:flex-wrap sm:gap-x-2">
            {active.map((b, i) => (
              <span key={b.id} className="min-w-0 break-words">
                {i > 0 && <span className="hidden sm:inline" aria-hidden="true">· </span>}
                {b.short.replace("Banca ", "") + " " + usd(b.state.balance)}
              </span>
            ))}
          </span>
        </summary>
        <div className="mt-3 space-y-3">{cards}{caveat}</div>
      </details>
      <div className={cn("hidden items-center gap-2", !collapsed && "md:flex")}>
        <Wallet className="size-4 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-bold">Bancas fictícias · US$ 50 cada</h3>
      </div>
      <div className={cn("hidden space-y-3", !collapsed && "md:block")}>{cards}{caveat}</div>
    </section>
  );
}

const GATE_TEXT = { amostra: "amostra insuficiente", passou: "PASSOU", nao_passou: "não passou" } as const;

/** One counter only (bankroll review 2026-11-09): valid bets with closing CLV toward the 150, with
 * the IC95 the rule needs, plus why recent candidates were not bet. */
function Caveat({ d }: { d: Bankrolls }) {
  const c = d.cuts;
  const reasons = [
    c.oddsBelowMin && `${c.oddsBelowMin} odd < 1,50`, c.shallow && `${c.shallow} liquidez < US$ 10`, c.spread && `${c.spread} spread largo`,
    c.divergence && `${c.divergence} modelo longe do mercado`, c.lineAgainst && `${c.lineAgainst} linha contra`, c.lowEdge && `${c.lowEdge} valor < 3%`, c.oldEntry && `${c.oldEntry} preço antigo`,
  ].filter(Boolean).join(" · ");
  return (
    <div className="space-y-1 text-[11px] text-muted-foreground">
      <p>
        Simulação com o preço real da Polymarket gravado antes de cada jogo; nada é apostado. Evidência: {d.clvN}/150 apostas válidas com CLV
        {d.clvN > 0 && <> · CLV médio (ask → meio do livro) {pct(d.meanClv)}{d.clvLo !== null && d.clvHi !== null && <> (IC95 {pct(d.clvLo)} a {pct(d.clvHi)})</>}
          {d.netMeanClv !== null && <>; líquido da taxa da Polymarket {pct(d.netMeanClv)}</>}</>}
        {" "}· regra 150+ e IC95 acima de zero nesta série bruta: <b className="text-foreground">{GATE_TEXT[d.grossGate]}</b> (não decide).
      </p>
      {d.net && (
        <p title="Mesmas travas de spread e divergência, mas com o valor calculado depois da taxa de quem toma liquidez na Polymarket (0,05 × p × (1 − p) por share). Calculado na leitura, sem mudar nenhuma entrada.">
          {"Regra líquida da taxa (é a que decide dinheiro real; as bancas v2 seguem a bruta)"}: {d.net.n}/150 apostas com CLV ({d.net.entries} {d.net.entries === 1 ? "marcada" : "marcadas"})
          {d.net.n > 0 && <> · CLV líquido médio {pct(d.net.meanClv)}{d.net.lo !== null && d.net.hi !== null && <> (IC95 {pct(d.net.lo)} a {pct(d.net.hi)})</>}</>}
          {" "}· <b className="text-foreground">{GATE_TEXT[d.net.gate]}</b>.
        </p>
      )}
      {d.late.n > 0 && (
        <p>Comparação (não conta nas 150, as bancas não apostam): entrada tardia T−90 a T−30 min, {d.late.n} apostas com CLV, médio {pct(d.late.meanClv)}
          {d.late.netMeanClv !== null && <> (líquido da taxa {pct(d.late.netMeanClv)})</>}.</p>
      )}
      <p className="text-foreground">Dinheiro real: só com 150+ apostas com CLV LÍQUIDO da taxa e IC95 inteiro acima de zero (<b>{GATE_TEXT[d.gate]}</b>). Mesmo passando, apostar de verdade exige validar de novo contra uma casa <b>.bet.br</b>.</p>
      <p className="font-semibold text-warning">Polymarket é bloqueada para apostar no Brasil (Anatel, 04/2026); aqui é só preço de referência.</p>
      {c.total > 0
        ? <p>Candidatas dos últimos 7 dias: {c.total}, {c.bets} viraram aposta{reasons && <>; recusadas: {reasons}</>}.
            {c.bets > 0 && <> Pela regra líquida da taxa (só referência): {c.betsNet} de {c.bets}{c.lowEdgeNet > 0 && <>; {c.lowEdgeNet} ficam abaixo de 3% depois da taxa</>}.</>}</p>
        : <p>Nenhuma candidata nos últimos 7 dias (nenhum palpite oficial com livro executável na Polymarket).</p>}
    </div>
  );
}
