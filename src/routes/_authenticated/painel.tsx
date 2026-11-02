import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Activity, CalendarClock, Radio, Sigma } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app-shell";
import { EmptyState, NoticeBar, SectionTitle, SourceStatusBadge } from "@/components/status";
import { MatchCard } from "@/components/match-card";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currentUserQuery, dataSourcesQuery, matchesQuery, predictionsQuery, backtestQuery, eloReportQuery, type MatchRow } from "@/lib/queries";
import { DEFAULT_TZ, dayKey, formatDateTime } from "@/lib/format";
import { useLiveStatus } from "@/lib/use-live-status";
import { readMatchPreferences } from "@/lib/use-favorites";
import { displayMatchStatus } from "@/lib/match-status";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title: "Painel — CS2 Intelligence" },
      { name: "description", content: "Partidas, previsões e qualidade dos dados de CS2." },
      { property: "og:title", content: "Painel — CS2 Intelligence" },
      { property: "og:description", content: "Partidas, previsões e qualidade dos dados de CS2." },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(matchesQuery),
      context.queryClient.ensureQueryData(dataSourcesQuery),
      context.queryClient.ensureQueryData(predictionsQuery),
      context.queryClient.ensureQueryData(backtestQuery),
      context.queryClient.ensureQueryData(eloReportQuery),
    ]),
  component: Dashboard,
});

function Dashboard() {
  const { data: matches } = useSuspenseQuery(matchesQuery);
  const { data: sources } = useSuspenseQuery(dataSourcesQuery);
  const { data: predictions } = useSuspenseQuery(predictionsQuery);
  const { data: backtests } = useSuspenseQuery(backtestQuery);
  const { data: elo } = useSuspenseQuery(eloReportQuery);
  const { data: me } = useQuery(currentUserQuery);
  const tz = me?.profile?.timezone ?? DEFAULT_TZ;
  const liveStatus = useLiveStatus(Boolean(me?.isAdmin));

  const [tournament, setTournament] = useState("all");
  const [format, setFormat] = useState("all");
  const [team, setTeam] = useState("");
  const [date, setDate] = useState("");

  const tournaments = useMemo(() => {
    const m = new Map<string, string>();
    matches.forEach((x) => x.tournament && m.set(x.tournament.id, x.tournament.name));
    return [...m.entries()];
  }, [matches]);

  const filtered = useMemo(
    () =>
      matches.filter((m) => {
        if (tournament !== "all" && m.tournament?.id !== tournament) return false;
        if (format !== "all" && m.format !== format) return false;
        if (team) {
          const q = team.toLowerCase();
          if (!`${m.team1?.name ?? ""} ${m.team2?.name ?? ""}`.toLowerCase().includes(q)) return false;
        }
        if (date && (!m.scheduled_at || dayKey(m.scheduled_at, tz) !== date)) return false;
        return true;
      }),
    [matches, tournament, format, team, date, tz],
  );

  const today = dayKey(new Date(), tz);
  const now = Date.now();
  const preferred = readMatchPreferences(me?.profile?.preferences);
  const favorites = filtered.filter((m) => preferred.favoriteMatchIds.includes(m.id) ||
    (m.team1_id !== null && preferred.favoriteTeamIds.includes(m.team1_id)) ||
    (m.team2_id !== null && preferred.favoriteTeamIds.includes(m.team2_id)));
  const live = filtered.filter((m) => displayMatchStatus(m,now) === "live");
  const unconfirmed = filtered.filter((m) => displayMatchStatus(m,now) === "unconfirmed");
  const todays = filtered.filter((m) => m.status === "upcoming" && m.scheduled_at && dayKey(m.scheduled_at, tz) === today);
  const upcoming = filtered.filter(
    (m) => m.status === "upcoming" && m.scheduled_at && new Date(m.scheduled_at).getTime() > now && dayKey(m.scheduled_at, tz) !== today,
  );

  const connected = sources.filter((s) => s.status === "connected");
  const noSource = connected.length === 0;

  return (
    <AppShell>
      <PageHeader eyebrow="Visão geral" title="Painel" description="Somente dados de fontes conectadas são exibidos. Horários no fuso configurado." />
      {me?.isAdmin && (
        <p className="mb-3 text-xs text-muted-foreground">
          {liveStatus.isFetching ? "Consultando jogos ao vivo na PandaScore…" : liveStatus.isError
            ? "Não foi possível atualizar o status ao vivo: " + (liveStatus.error instanceof Error ? liveStatus.error.message : "consulte a Administração")
            : "Status de partidas em andamento verificado automaticamente pela PandaScore enquanto o painel estiver aberto."}
        </p>
      )}
      <p className="mb-5 text-xs text-muted-foreground">
        O painel verifica atualizações a cada 30 segundos enquanto a aba está aberta.
        Dados de partidas ao vivo são publicados pela fonte e podem chegar com atraso.
      </p>

      {noSource && (
        <div className="mb-6">
          <NoticeBar tone="warning">
            Nenhuma fonte de dados está conectada. Partidas, estatísticas e previsões aparecem aqui assim que uma fonte autorizada for configurada.{" "}
            {me?.isAdmin && (
              <Link to="/admin" className="font-medium text-primary underline-offset-4 hover:underline">
                Ver integrações
              </Link>
            )}
          </NoticeBar>
        </div>
      )}

      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<CalendarClock />} label="Partidas registradas" value={matches.length} />
        <Stat icon={<Radio />} label="Ao vivo agora" value={live.length} />
        <Stat icon={<Sigma />} label="Previsões calculadas" value={predictions.length} />
        <Stat icon={<Activity />} label="Fontes conectadas" value={`${connected.length}/${sources.length}`} />
      </div>

      <Card className="mb-8 grid gap-3 p-4 md:grid-cols-4">
        <Select value={tournament} onValueChange={setTournament}>
          <SelectTrigger aria-label="Torneio"><SelectValue placeholder="Torneio" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os torneios</SelectItem>
            {tournaments.map(([id, name]) => (
              <SelectItem key={id} value={id}>{name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input placeholder="Equipe" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Equipe" />
        <Select value={format} onValueChange={setFormat}>
          <SelectTrigger aria-label="Formato"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os formatos</SelectItem>
            <SelectItem value="BO1">BO1</SelectItem>
            <SelectItem value="BO3">BO3</SelectItem>
            <SelectItem value="BO5">BO5</SelectItem>
          </SelectContent>
        </Select>
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data" />
      </Card>

      <div className="grid gap-8 lg:grid-cols-3">
        <div className="space-y-8 lg:col-span-2">
          {favorites.length > 0 && <MatchSection title="Meus favoritos e equipes seguidas ★" eyebrow="Acompanhando" items={favorites}
            tz={tz} empty="Nenhuma partida favorita." />}
          <MatchSection title="Ao vivo" eyebrow="Agora" items={live} tz={tz} empty="Nenhuma partida ao vivo — ou nenhuma fonte com dados ao vivo conectada." />
          {unconfirmed.length>0 && <MatchSection title="Status a confirmar" eyebrow="Verificação pendente" items={unconfirmed} tz={tz} empty="Aguardando confirmação da fonte." />}
          <MatchSection title="Partidas de hoje" eyebrow="Hoje" items={todays} tz={tz} empty="Nenhuma partida registrada para hoje." />
          <MatchSection title="Próximas partidas" eyebrow="Agenda" items={upcoming} tz={tz} empty="Nenhuma partida futura registrada." />
        </div>

        <div className="space-y-8">
          <section>
            <SectionTitle eyebrow="Fontes" title="Qualidade e disponibilidade dos dados" />
            <Card className="divide-y">
              {sources.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{s.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Última atualização: {s.last_sync_at ? formatDateTime(s.last_sync_at, tz) : "nunca"}
                    </p>
                  </div>
                  <SourceStatusBadge status={s.status} />
                </div>
              ))}
            </Card>
          </section>

          <section>
            <SectionTitle eyebrow="Elo v1" title="Inteligência quantitativa" />
            <Card className="space-y-3 p-4">
              <div className="grid grid-cols-2 gap-2">
                <div><p className="text-xl font-bold tabular-nums">{elo.finishedCount}</p><p className="text-[11px] text-muted-foreground">Séries encerradas</p></div>
                <div><p className="text-xl font-bold tabular-nums">{elo.evaluation.count}</p><p className="text-[11px] text-muted-foreground">Testes cronológicos</p></div>
              </div>
              <p className="text-xs text-muted-foreground">
                {elo.finishedCount >= 50
                  ? "Ranking Elo atualizado pelos resultados disponíveis, independente de odds."
                  : "Histórico insuficiente. Importe resultados anteriores para ativar estimativas com amostra mínima."}
              </p>
              <Link to="/ranking" className="text-sm font-semibold text-primary hover:underline">Abrir ranking Elo</Link>
            </Card>
          </section>

          <section>
            <SectionTitle eyebrow="Modelo" title="Últimas análises" />
            {predictions.length === 0 ? (
              <EmptyState title="Nenhuma previsão registrada" description="O modelo quantitativo será implementado na Etapa 4 e só roda com dados reais." />
            ) : (
              <Card className="divide-y">
                {predictions.slice(0, 5).map((p) => (
                  <Link key={p.id} to="/partidas/$matchId" params={{ matchId: p.match_id }} className="block p-4 text-sm hover:bg-accent">
                    {formatDateTime(p.created_at, tz)} · modelo {p.model_version_id}
                  </Link>
                ))}
              </Card>
            )}
          </section>

          <section>
            <SectionTitle eyebrow="Avaliação" title="Resultados anteriores do modelo" />
            {backtests.length === 0 ? (
              <EmptyState title="Sem avaliações" description="Brier Score, Log Loss e taxa de acerto aparecem após previsões serem comparadas com resultados reais." />
            ) : (
              <Link to="/historico" className="text-sm text-primary">Ver histórico completo</Link>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: number | string }) {
  return (
    <Card className="flex items-center gap-4 p-4">
      <div className="flex size-10 items-center justify-center rounded-md bg-primary/10 text-primary [&_svg]:size-5">{icon}</div>
      <div>
        <p className="tabular text-2xl font-semibold">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
    </Card>
  );
}

function MatchSection({ title, eyebrow, items, tz, empty }: { title: string; eyebrow: string; items: MatchRow[]; tz: string; empty: string }) {
  return (
    <section>
      <SectionTitle eyebrow={eyebrow} title={title} right={<span className="tabular text-xs text-muted-foreground">{items.length}</span>} />
      {items.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((m) => (
            <MatchCard key={m.id} match={m} tz={tz} />
          ))}
        </div>
      )}
    </section>
  );
}
