import { NEWS_ALERT_LABELS, type NewsAlert } from "@/lib/engine/news-alerts";
import { TEAM_NEWS_ATTRIBUTION, type TeamNews } from "@/lib/engine/team-news";
import { FactSource } from "@/components/fact-source";
import { DEFAULT_TZ, formatDate, formatDateTime } from "@/lib/format";

/**
 * News block of the match dossier (Analista Esportivo v1, 2026-11-10): the dated
 * interviews / articles / videos that Liquipedia tournament pages attribute to
 * the two teams, newest first, inside a declared window. Every item shows its
 * date, outlet, title, link and the Liquipedia attribution. No item = explicit
 * empty state. Display only: never changes the pick, a number or a gate.
 */
export function TeamNewsBlock({ news, alerts, team1Name, team2Name, tz = DEFAULT_TZ }: {
  news: TeamNews; alerts?: NewsAlert[]; team1Name: string; team2Name: string; tz?: string;
}) {
  const link = "inline-flex min-h-11 items-center underline underline-offset-4 sm:min-h-0";
  return (
    <div data-fact="news" data-news-status={news.status} className="rounded-md border border-border/60 p-3">
      <h4 className="text-xs font-semibold">Notícias e entrevistas dos times</h4>
      <p className="mt-1 text-[10px] leading-4 text-muted-foreground">
        Janela: {news.windowDays} dias antes do início do jogo ({formatDate(news.from, tz)} a {formatDate(news.to, tz)}).
        Só itens que a Liquipedia marca com {team1Name} ou {team2Name} nas páginas de torneio.
        Contexto descritivo: não altera o palpite, e uma manchete não confirma mudança de elenco, lesão ou escalação por si só.
      </p>
      {news.status === "loading" && <p role="status" className="mt-2 text-[11px] text-muted-foreground">Carregando notícias dos times…</p>}
      {news.status === "error" && <p role="alert" className="mt-2 text-[11px] text-warning">
        Não foi possível ler as notícias agora. Nada é presumido sobre os times; a lista volta sozinha quando a leitura funcionar.
      </p>}
      {news.status === "empty" && <p data-news-empty className="mt-2 text-[11px] text-muted-foreground">
        Nenhuma notícia ou entrevista de {team1Name} ou {team2Name} nas páginas de torneio da Liquipedia nesta janela.
        A Liquipedia lista esse conteúdo principalmente em torneios de tier alto: lista vazia não significa que nada aconteceu.
      </p>}
      {(alerts?.length ?? 0) > 0 &&
        <ul className="mt-2 space-y-1" aria-label="Alertas das notícias">
          {alerts!.map((a) => <li key={a.url} className={"rounded border px-2 py-1 text-[11px] " +
            (a.risk ? "border-warning/40 bg-warning/10 text-warning" : "border-sky-400/30 bg-sky-500/10 text-sky-200")}>
            <b>{a.risk ? "⚠ " : "ℹ "}{NEWS_ALERT_LABELS[a.kind]}{a.team ? ` · ${a.team}` : ""}:</b>{" "}
            <a href={a.url} target="_blank" rel="noopener noreferrer" className={link + " hover:underline"}>{a.title}</a>
          </li>)}
          <li className="text-[10px] text-muted-foreground">Alertas automáticos por palavras-chave da manchete: confira a fonte. Não alteram o palpite registrado; processo de integridade não é acusação.</li>
        </ul>}
      {news.items.length > 0 &&
        <ol className="mt-2 space-y-2" aria-label="Notícias dos times, da mais nova para a mais antiga">
          {news.items.map((item) => (
            <li key={item.url} data-news-item className="text-[11px] leading-4">
              <div className="text-[10px] text-muted-foreground">
                <time dateTime={item.date} className="font-semibold tabular-nums text-foreground">{formatDate(item.date, tz)}</time>
                {" · "}<span data-news-outlet className="font-medium text-foreground">{item.outlet}</span>
                {" · "}{[item.teamName, item.kind, item.player, item.author ? "por " + item.author : null, item.language ? "idioma: " + item.language : null]
                  .filter(Boolean).join(" · ")}
              </div>
              <a href={item.url} target="_blank" rel="noopener noreferrer" className={link + " font-medium text-primary"}>{item.title}</a>
              <div className="text-[10px] text-muted-foreground">
                <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className={link}>{TEAM_NEWS_ATTRIBUTION}</a>
                {" · página “"}{item.pageTitle}{"”, lida em "}{formatDateTime(item.fetchedAt, tz)}
              </div>
            </li>
          ))}
        </ol>}
      {news.total > news.items.length &&
        <p className="mt-2 text-[10px] text-muted-foreground">Mostrando os {news.items.length} itens mais recentes de {news.total} na janela.</p>}
      <FactSource className="mt-2" source={TEAM_NEWS_ATTRIBUTION + " · páginas de torneio, API oficial"}
        date={"consultado em " + formatDateTime(news.checkedAt, tz)} />
    </div>
  );
}
