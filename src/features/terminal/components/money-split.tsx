/**
 * Money on each side (owner 2026-11-24: "saber quanto de dinheiro tem em cada lado… em todas as partidas"):
 * US$ and share per team with one bar. Directional money of the match (series, maps, handicaps), settlement trades out.
 */
const usd = (x: number) => "US$ " + Math.round(x).toLocaleString("pt-BR");

export function MoneySplit({ teamA, teamB, A, B, compact = false }: { teamA: string; teamB: string; A: number; B: number; compact?: boolean }) {
  const t = A + B;
  if (!(t > 0)) return compact ? null : <p className="text-xs text-muted-foreground">Ainda sem dinheiro apostado neste jogo.</p>;
  const pa = Math.round((A / t) * 100), pb = 100 - pa;
  return (
    <div aria-label={`Dinheiro: ${teamA} ${usd(A)} (${pa}%), ${teamB} ${usd(B)} (${pb}%)`}>
      <div className={"flex items-baseline justify-between gap-2 " + (compact ? "text-[11px]" : "text-sm")}>
        <span className="min-w-0 truncate"><b className="text-team-a">{teamA}</b> <span className="font-mono font-bold">{usd(A)}</span> <span className="text-muted-foreground">{pa}%</span></span>
        <span className="min-w-0 truncate text-right"><span className="text-muted-foreground">{pb}%</span> <span className="font-mono font-bold">{usd(B)}</span> <b className="text-team-b">{teamB}</b></span>
      </div>
      <div className={"mt-1 flex overflow-hidden rounded-full bg-muted " + (compact ? "h-1.5" : "h-2.5")} aria-hidden="true">
        <div className="bg-team-a" style={{ width: `${pa}%` }} />
        <div className="bg-team-b" style={{ width: `${pb}%` }} />
      </div>
    </div>
  );
}
