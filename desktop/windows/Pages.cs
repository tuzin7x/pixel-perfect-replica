using System;
using System.Globalization;

internal static class Pages
{
    private const string MatchNames = "a:teams!matches_team1_id_fkey(name),b:teams!matches_team2_id_fkey(name)";
    private const string MatchColumns = "scheduled_at,status,team1_score,team2_score," + MatchNames;
    internal static readonly Page Matches = new Page("Partidas",
        "matches?select=" + MatchColumns + "&order=scheduled_at.asc.nullslast&limit=100",
        "Agenda e jogos ao vivo", "scheduled_at", "Horário local", "a.name", "Time 1", "b.name", "Time 2",
        "status", "Estado", "team1_score", "Placar 1", "team2_score", "Placar 2");
    internal static readonly Page Results = new Page("Resultados",
        "matches?select=" + MatchColumns + "&status=eq.finished&order=scheduled_at.desc.nullslast&limit=100",
        "Últimas partidas encerradas", "scheduled_at", "Horário local", "a.name", "Time 1", "b.name", "Time 2",
        "team1_score", "Placar 1", "team2_score", "Placar 2");
    internal static readonly Page Elo = new Page("Elo",
        "pregame_opinions?select=recorded_at,analysis_version,kind,outcome,reference_odds,a:teams!pregame_opinions_team1_id_fkey(name),b:teams!pregame_opinions_team2_id_fkey(name),pick:teams!pregame_opinions_picked_team_id_fkey(name)&order=recorded_at.desc&limit=100",
        "Registro histórico de palpites", "recorded_at", "Publicado em", "a.name", "Time 1", "b.name", "Time 2",
        "pick.name", "Palpite", "analysis_version", "Versão", "reference_odds", "Odd", "outcome", "Resultado");
    internal static readonly Page EloEstimates = new Page("Estimativas Elo", "rpc/sevenx_elo_estimates",
        "Cálculo do motor Elo para partidas abertas", "scheduled_at", "Horário local", "team1", "Time 1",
        "team2", "Time 2", "probability", "Prob. time 1", "sufficient_data", "Amostra suficiente");
    internal static readonly Page ML = new Page("ML",
        "rpc/sevenx_ml_forecasts?order=created_at.desc&limit=100", "Previsões de pesquisa",
        "created_at", "Registrado em", "team1", "Time 1", "team2", "Time 2", "picked", "Selecionado",
        "probability", "Prob. time 1", "family", "Modelo", "outcome", "Resultado");
    internal static readonly Page Fix = new Page("Índice de fix",
        "fix_snapshots?select=as_of,model_version,score,level,side,total_usd,match:matches(" + MatchNames + ")&order=as_of.desc&limit=100",
        "Sinais do índice", "as_of", "Hora do sinal", "match.a.name", "Time 1", "match.b.name", "Time 2",
        "score", "Pontuação", "level", "Nível", "side", "Lado", "total_usd", "Volume (US$)");
    internal static readonly Page Simulation = new Page("Simulação fix",
        "rpc/sevenx_fix_simulation", "Últimas 20 entradas simuladas", "entered_at", "Entrada", "team1", "Time 1",
        "team2", "Time 2", "team", "Seleção", "price", "Preço", "result", "Resultado", "profit", "Saldo (US$)");
    internal static readonly Page Wallets = new Page("Carteiras",
        "wallet_addresses?select=alias,address,is_watched,last_activity_at&order=last_activity_at.desc.nullslast&limit=100",
        "Carteiras acompanhadas pelo terminal", "alias", "Nome", "address", "Endereço",
        "is_watched", "Monitorada", "last_activity_at", "Última atividade");
    internal static readonly Page Movements = new Page("Movimentações",
        "wallet_trades?select=timestamp,side,outcome,price,value_usd,wallet:wallet_addresses(alias)&order=timestamp.desc&limit=100",
        "Histórico do terminal", "timestamp", "Horário local", "wallet.alias", "Carteira", "side", "Lado",
        "outcome", "Seleção", "price", "Preço", "value_usd", "Valor (US$)");
    internal static readonly Page Alerts = new Page("Notificações",
        "notifications?select=id,title,body,created_at,read_at&order=created_at.desc&limit=100",
        "Dê um duplo clique para marcar como lida", "created_at", "Recebida em", "title", "Título",
        "body", "Mensagem", "read_at", "Lida em");
    internal static readonly Page Admin = new Page("Administração",
        "rpc/sevenx_list_approvals?order=requested_at.desc&limit=200", "Aprovação de contas",
        "email", "E-mail", "status", "Estado", "requested_at", "Solicitada em", "decided_at", "Decidida em");
    internal static readonly Page[] All = { Matches, Results, Elo, EloEstimates, ML, Fix, Simulation, Wallets, Movements, Alerts, Admin };

    internal static string QueryFor(Page page)
    {
        if (page != Matches) return page.Query;
        DateTime now = DateTime.UtcNow;
        return page.Query + "&or=(and(status.eq.live,scheduled_at.gte." + DateValue(now.AddHours(-6)) +
            "),and(status.eq.upcoming,scheduled_at.gte." + DateValue(now) + "))";
    }

    private static string DateValue(DateTime date)
    {
        return Uri.EscapeDataString(date.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture));
    }
}
