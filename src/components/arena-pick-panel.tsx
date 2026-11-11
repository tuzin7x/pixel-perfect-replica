import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Lock, Swords } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { getMyArenaPickForMatch, placeArenaPick } from "@/lib/arena-picks.functions";
import {
  ARENA_MAX_STAKE,
  ARENA_STAKES,
  OUTCOME_LABEL,
  SETTLE_REASON_LABEL,
  arenaPickWindow,
} from "@/lib/arena/ledger-rules";
import { formatDateTime } from "@/lib/format";
import { arenaPickErrorMessage } from "@/lib/arena/card-action";
import { ARENA_STATUS_KEY, useArenaStatus } from "@/lib/use-arena-status";

type MatchLike = {
  id: string;
  status: string;
  scheduled_at: string | null;
  format?: string | null;
  team1_id: string | null;
  team2_id: string | null;
  team1?: { name: string } | null;
  team2?: { name: string } | null;
};

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : String(Date.now()) + "-" + Math.random().toString(36).slice(2, 12);

export function ArenaPickPanel({ match, tz }: { match: MatchLike; tz: string }) {
  const fetchPick = useServerFn(getMyArenaPickForMatch);
  const place = useServerFn(placeArenaPick);
  const qc = useQueryClient();
  const key = ["arena_pick", match.id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => fetchPick({ data: { matchId: match.id } }),
    staleTime: 30_000,
    retry: 1,
  });
  const [team, setTeam] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [stake, setStake] = useState<number>(10);
  const status = useArenaStatus();
  const balance = status.data?.coins ?? null;
  // One key per intended pick: retries of the same click reuse it (no duplicates).
  const [idem, setIdem] = useState(newKey);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const win = useMemo(() => arenaPickWindow(match, now), [match, now]);
  const m = useMutation({
    mutationFn: () =>
      place({
        data: { matchId: match.id, pickedTeamId: team!, stakeCoins: stake, idempotencyKey: idem },
      }),
    onSuccess: (r) => {
      qc.setQueryData(key, r.pick);
      void qc.invalidateQueries({ queryKey: ["arena_my_picks"] });
      void qc.invalidateQueries({ queryKey: ARENA_STATUS_KEY });
      setJustSaved(true);
      toast.success(r.replayed ? "Palpite já estava registrado." : "Palpite registrado.", {
        description: "Confira em Meus Palpites.",
      });
    },
    onError: (e) => toast.error(arenaPickErrorMessage(e)),
  });
  useEffect(() => {
    setIdem(newKey());
  }, [team, stake]);

  const teams = [
    { id: match.team1_id, name: match.team1?.name ?? "Equipe 1" },
    { id: match.team2_id, name: match.team2?.name ?? "Equipe 2" },
  ];
  const pick = q.data ?? null;

  return (
    <Card className="mt-4 p-4" aria-labelledby="arena-pick-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="arena-pick-title" className="flex items-center gap-2 text-sm font-bold">
          <Swords className="size-4 text-primary" aria-hidden="true" /> Seu palpite na Arena
        </h2>
        <span className="text-[11px] text-muted-foreground">
          Coins virtuais · sem dinheiro real
          {balance !== null ? " · saldo " + balance + " Coins" : ""}
        </span>
      </div>

      {q.isPending ? (
        <Skeleton className="mt-3 h-16 w-full" />
      ) : q.isError ? (
        <p role="alert" className="mt-3 text-xs text-destructive">
          Não foi possível carregar seu palpite.{" "}
          <button className="underline" onClick={() => void q.refetch()}>
            Tentar novamente
          </button>
        </p>
      ) : pick ? (
        <div className="mt-3 rounded-lg border border-border/70 p-3 text-sm">
          {justSaved && (
            <p role="status" className="mb-2 text-xs font-semibold text-success">
              Palpite confirmado pelo servidor.
            </p>
          )}
          <p>
            Você escolheu{" "}
            <span className="font-bold text-pick">
              {teams.find((t) => t.id === pick.pickedTeamId)?.name ?? "—"}
            </span>
            {" · "}
            {pick.stakeCoins ?? 0} Coins
            {" · "}
            {pick.odds
              ? "odd " +
                pick.odds.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                }) +
                " (Polymarket no registro)"
              : "sem odd (regra antiga: paga 2,00×)"}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Registrado em {formatDateTime(pick.createdAt, tz)} (horário do servidor) · {pick.format}
          </p>
          <p className="mt-1 text-xs">
            Situação:{" "}
            <span
              className={cn(
                "font-semibold",
                pick.outcome === "won" && "text-success",
                pick.outcome === "lost" && "text-destructive",
              )}
            >
              {OUTCOME_LABEL[pick.outcome]}
            </span>
            {pick.settleReason && (
              <span className="text-muted-foreground">
                {" "}
                · {SETTLE_REASON_LABEL[pick.settleReason] ?? pick.settleReason}
              </span>
            )}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
            <Lock className="size-3" aria-hidden="true" /> Palpite registrado não pode ser alterado.
          </p>
          <Link
            to="/meus-palpites"
            className="mt-2 inline-flex min-h-11 items-center text-xs font-semibold text-primary underline underline-offset-2 sm:min-h-0"
          >
            Ver em Meus Palpites →
          </Link>
        </div>
      ) : !win.open ? (
        <p role="note" className="mt-3 text-xs text-muted-foreground">
          {win.reason}
        </p>
      ) : (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (team && !m.isPending) m.mutate();
          }}
        >
          <div role="radiogroup" aria-label="Equipe vencedora" className="grid grid-cols-2 gap-2">
            {teams.map((t) => (
              <button
                key={t.id ?? t.name}
                type="button"
                role="radio"
                aria-checked={team === t.id}
                disabled={!t.id || m.isPending}
                onClick={() => setTeam(t.id)}
                className={cn(
                  "min-h-11 truncate rounded-lg border px-3 py-2 text-sm font-semibold transition-colors",
                  team === t.id
                    ? "border-pick bg-pick/15 text-pick"
                    : "border-border/70 hover:border-border",
                )}
              >
                {t.name}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span id="arena-stake-label" className="text-xs text-muted-foreground">
              Coins:
            </span>
            <div role="radiogroup" aria-labelledby="arena-stake-label" className="flex flex-wrap gap-1">
              {ARENA_STAKES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={stake === s}
                  onClick={() => setStake(s)}
                  disabled={m.isPending || (balance !== null && s > balance)}
                  className={cn(
                    "h-11 min-w-11 rounded-md border px-2 font-mono text-sm disabled:opacity-40 sm:h-9",
                    stake === s ? "border-primary bg-primary/15 text-primary" : "border-border/70",
                  )}
                >
                  {s}
                </button>
              ))}
              <button
                type="button"
                onClick={() => balance !== null && balance > 0 && setStake(Math.min(balance, ARENA_MAX_STAKE))}
                disabled={m.isPending || !balance}
                className={cn(
                  "h-11 rounded-md border px-2 text-xs font-extrabold uppercase tracking-wide disabled:opacity-40 sm:h-9",
                  balance !== null && stake === balance ? "border-warning bg-warning/15 text-warning" : "border-border/70",
                )}
              >
                All-in
              </button>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              Valor
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={balance ?? ARENA_MAX_STAKE}
                step={1}
                value={stake}
                disabled={m.isPending}
                onChange={(e) => {
                  const v = Math.floor(Number(e.target.value));
                  setStake(Number.isFinite(v) ? Math.max(1, Math.min(ARENA_MAX_STAKE, v)) : 1);
                }}
                aria-label="Quantidade de Coins da aposta"
                className="h-11 w-24 rounded-md border border-border/70 bg-background px-2 font-mono text-sm text-foreground sm:h-9"
              />
            </label>
            {balance !== null && (
              <span className="text-[11px] text-muted-foreground">Saldo: <b className="text-warning">{balance.toLocaleString("pt-BR")}</b></span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              {win.live ? "Jogo ao vivo: a odd é a do momento do registro" : "Aberto até o fim da partida"} · um palpite por
              partida, sem edição.
            </p>
            <Button
              type="submit"
              size="sm"
              disabled={!team || m.isPending || (balance !== null && stake > balance)}
            >
              {m.isPending ? "Registrando…" : "Registrar palpite"}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            A odd é lida pelo servidor na hora do registro; acerto paga Coins × odd e dá 20 × odd de
            XP. Jogo sem odd na Polymarket não aceita palpite; com o jogo ao vivo vale a odd daquele
            momento. Resultado só pelo placar oficial; cancelado ou adversário trocado devolve as Coins.{" "}
            O palpite é seu: não depende do 7x Bot ter palpite.{" "}
            {/* Underlined: a link inside text is not told apart by colour alone (axe link-in-text-block). */}
            <Link to="/meus-palpites" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2 sm:min-h-0">
              Meus Palpites
            </Link>
          </p>
        </form>
      )}
    </Card>
  );
}
