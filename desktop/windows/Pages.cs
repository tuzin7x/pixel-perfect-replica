using System;
using System.Globalization;
using System.Text.RegularExpressions;

internal static class Pages
{
    private const string MatchNames = "a:teams!matches_team1_id_fkey(name),b:teams!matches_team2_id_fkey(name)";
    private const string MatchColumns = "scheduled_at,status,team1_score,team2_score," + MatchNames;
    internal static readonly Page Bot = new Page("7x Intelligence", "rpc/sevenx_bot_app_feed",
        "Pré-match, Ao vivo e Fix. Selecione uma análise para ver as evidências.", "observed_at", "Atualizado em",
        "mode", "Modo", "team1", "Time 1", "team2", "Time 2", "category", "Decisão");
    internal static readonly Page BotFix = new Page("Análise do Bot 7x", "rpc/sevenx_bot_app_feed?p_mode=fix",
        "Sinais de integridade e fluxo analisados pelo 7x Intelligence.", "observed_at", "Atualizado em",
        "team1", "Time 1", "team2", "Time 2", "category", "Decisão");
    internal static readonly Page BotLab = new Page("Laboratório do 7x", "rpc/sevenx_bot_lab_board",
        "Pré-match e ao vivo · evidências do bot, veto, jogadores e fluxo da Polymarket.", "team1", "Time 1", "team2", "Time 2");
    internal static readonly Page BotDaily = new Page("Resultados do dia", "rpc/sevenx_bot_dashboard",
        "Trajetória, entradas e resultados da banca simulada do 7x.", "fixture", "Partida", "pick", "Palpite");
    internal static readonly Page BotFinished = new Page("Partidas encerradas", "rpc/sevenx_bot_result_matches?p_market=false",
        "Resultados do dia em horário de Brasília.", "team1", "Time 1", "team2", "Time 2");
    internal static readonly Page BotMarkets = new Page("Com mercado na Polymarket", "rpc/sevenx_bot_result_matches?p_market=true",
        "Partidas com mercado verificado e análise do 7x Intelligence.", "team1", "Time 1", "team2", "Time 2");
    internal static readonly Page SimilarWallets = new Page("Sugestões de carteiras", "rpc/sevenx_bot_similar_wallets",
        "Perfis semelhantes à lista elite. A inclusão é feita manualmente.", "name", "Nome", "address", "Carteira",
        "score", "Similaridade", "shared_markets", "Mercados em comum");
    internal static readonly Page Matches = new Page("Partidas",
        "matches?select=" + MatchColumns + "&source_id=eq.cito&order=scheduled_at.asc.nullslast,id.desc&limit=100",
        "Agenda CitoAPI de jogos com mercado na Polymarket", "scheduled_at", "Horário local", "a.name", "Time 1", "b.name", "Time 2",
        "status", "Estado", "team1_score", "Placar 1", "team2_score", "Placar 2");
    internal static readonly Page Results = new Page("Resultados",
        "matches?select=" + MatchColumns + "&status=eq.finished&order=scheduled_at.desc.nullslast,id.desc&limit=100",
        "Últimas partidas encerradas", "scheduled_at", "Horário local", "a.name", "Time 1", "b.name", "Time 2",
        "team1_score", "Placar 1", "team2_score", "Placar 2");
    internal static readonly Page Elo = new Page("Elo",
        "pregame_opinions?select=recorded_at,analysis_version,kind,outcome,reference_odds,a:teams!pregame_opinions_team1_id_fkey(name),b:teams!pregame_opinions_team2_id_fkey(name),pick:teams!pregame_opinions_picked_team_id_fkey(name)&order=recorded_at.desc,id.desc&limit=100",
        "Registro histórico de palpites", "recorded_at", "Publicado em", "a.name", "Time 1", "b.name", "Time 2",
        "pick.name", "Palpite", "analysis_version", "Versão", "reference_odds", "Odd", "outcome", "Resultado");
    internal static readonly Page EloEstimates = new Page("Estimativas Elo", "rpc/sevenx_elo_estimates",
        "Cálculo do motor Elo para partidas abertas", "scheduled_at", "Horário local", "team1", "Time 1",
        "team2", "Time 2", "probability", "Prob. time 1", "sufficient_data", "Amostra suficiente");
    internal static readonly Page ML = new Page("ML",
        "rpc/sevenx_ml_archive?research=false&order=created_at.desc,id.desc", "Histórico de previsões dos modelos cadastrados",
        "created_at", "Registrado em", "team1", "Time 1", "team2", "Time 2", "picked", "Selecionado",
        "probability", "Prob. time 1", "family", "Modelo", "outcome", "Resultado");
    internal static readonly Page EloArchive = new Page("Histórico Elo",
        "rpc/sevenx_elo_archive?order=created_at.desc,id.desc", "Previsões Elo registradas antes do jogo",
        "created_at", "Registrada em", "team1", "Time 1", "team2", "Time 2", "probability", "Prob. time 1",
        "winner", "Vencedor", "brier", "Brier", "status", "Estado");
    internal static readonly Page MLRegistry = new Page("Versões ML",
        "rpc/sevenx_ml_registry?order=trained_at.desc,version.asc", "Registro de modelos recuperado do backup",
        "trained_at", "Treinado em", "version", "Versão", "family", "Família", "status", "Estado", "data_cutoff_at", "Corte dos dados");
    internal static readonly Page MLResearch = new Page("Pesquisa ML",
        "rpc/sevenx_ml_archive?research=true&order=created_at.desc,id.desc", "Experimentos históricos acessíveis à equipe",
        "created_at", "Registrada em", "team1", "Time 1", "team2", "Time 2", "probability", "Prob. time 1",
        "version", "Experimento", "outcome", "Resultado");
    internal static readonly Page Fix = new Page("Índice de fix",
        "fix_snapshots?select=as_of,model_version,score,level,side,total_usd,reasons,match:matches(" + MatchNames + ")&order=as_of.desc,id.desc&limit=100",
        "Sinais do índice", "as_of", "Hora do sinal", "match.a.name", "Time 1", "match.b.name", "Time 2",
        "score", "Pontuação", "level", "Nível", "side", "Lado", "total_usd", "Volume (US$)");
    internal static readonly Page Simulation = new Page("Simulação fix",
        "rpc/sevenx_fix_simulation", "Últimas 20 entradas simuladas", "entered_at", "Entrada", "team1", "Time 1",
        "team2", "Time 2", "team", "Seleção", "price", "Preço", "result", "Resultado", "profit", "Saldo (US$)");
    internal static readonly Page Wallets = new Page("Carteiras",
        "wallet_addresses?select=alias,address,is_watched,last_activity_at&order=last_activity_at.desc.nullslast,id.desc&limit=100",
        "Carteiras acompanhadas pelo terminal", "alias", "Nome", "address", "Endereço",
        "is_watched", "Monitorada", "last_activity_at", "Última atividade");
    internal static readonly Page Elite = new Page("Carteira elite",
        "elite_wallets?select=address,note,created_at&order=created_at.desc,address.asc&limit=100",
        "Carteiras marcadas na lista compartilhada", "address", "Carteira", "note", "Nota", "created_at", "Adicionada em");
    internal static readonly Page Movements = new Page("Movimentações",
        "wallet_trades?select=timestamp,side,outcome,price,value_usd,wallet:wallet_addresses(alias)&order=timestamp.desc,id.desc&limit=100",
        "Histórico do terminal", "timestamp", "Horário local", "wallet.alias", "Carteira", "side", "Lado",
        "outcome", "Seleção", "price", "Preço", "value_usd", "Valor (US$)");
    internal static readonly Page Alerts = new Page("Notificações",
        "notifications?select=id,title,body,created_at,read_at&order=created_at.desc&limit=100",
        "Entradas, vendas, resultados e avisos do bot", "created_at", "Recebida em", "title", "Título",
        "body", "Mensagem", "read_at", "Lida em");
    internal static readonly Page Admin = new Page("Administração",
        "rpc/sevenx_list_approvals?order=requested_at.desc&limit=200", "Aprovação de contas",
        "email", "E-mail", "status", "Estado", "requested_at", "Solicitada em", "decided_at", "Decidida em");
    internal static readonly Page Teams = new Page("Times",
        "teams?select=name,short_name,country,updated_at&order=name.asc,id.asc", "Cadastro histórico de times",
        "name", "Nome", "short_name", "Sigla", "country", "País", "updated_at", "Atualizado em");
    internal static readonly Page Ranking = new Page("Ranking mundial", "rpc/sevenx_cito_ranking",
        "Edição mais recente do ranking mundial da CitoAPI", "rank_position", "Posição", "name", "Time", "ranking_date", "Edição");
    internal static readonly Page Tournaments = new Page("Campeonatos",
        "tournaments?select=name,tier,start_at,end_at,location,is_lan&order=start_at.desc.nullslast,id.desc", "Calendário e cadastro de campeonatos",
        "name", "Campeonato", "tier", "Categoria", "start_at", "Início", "end_at", "Fim", "location", "Local", "is_lan", "LAN");
    internal static readonly Page Maps = new Page("Mapas",
        "liquipedia_map_results?select=played_at,map_name,team1_name,team2_name,score1,score2,page_title,source_url&order=played_at.desc.nullslast,id.desc",
        "Histórico de mapas da Liquipedia", "played_at", "Data", "team1_name", "Time 1", "team2_name", "Time 2",
        "map_name", "Mapa", "score1", "Placar 1", "score2", "Placar 2", "page_title", "Fonte na Liquipedia");
    internal static readonly Page Positions = new Page("Posições",
        "wallet_positions?select=outcome,position_status,size,avg_price,realized_pnl,last_update_at&order=last_update_at.desc.nullslast,id.desc",
        "Posições registradas no terminal", "last_update_at", "Atualizado em", "outcome", "Seleção",
        "position_status", "Estado", "size", "Tamanho", "avg_price", "Preço médio", "realized_pnl", "Resultado realizado");
    internal static readonly Page DataStatus = new Page("Fontes e histórico", "rpc/sevenx_data_status",
        "Volume de dados e última execução registrada na VPS", "source", "Fonte ou arquivo", "status", "Estado",
        "checked_at", "Último registro", "records", "Registros");
    internal static readonly Page[] All = { Matches, BotDaily, BotFinished, BotMarkets, Bot, BotFix, BotLab,
        SimilarWallets, Elite, Wallets, Movements, Positions, Alerts, DataStatus, Admin };
    internal const int PageSize = 100;

    internal static bool AllowsPaging(Page page)
    {
        return page != Bot && page != BotFix && page != BotLab && page != BotDaily && page != BotFinished && page != BotMarkets && page != SimilarWallets && page != Simulation && page != EloEstimates && page != Admin && page != Alerts && page != DataStatus && page != Ranking;
    }

    internal static string QueryFor(Page page, int? offset = null)
    {
        string query = page.Query;
        if (page == Matches)
        {
            DateTime now = DateTime.UtcNow;
            query += "&or=(and(status.eq.live,scheduled_at.gte." + DateValue(now.AddHours(-6)) +
                "),and(status.eq.upcoming,scheduled_at.gte." + DateValue(now) + "))";
        }
        if (offset.HasValue && AllowsPaging(page))
        {
            query = Regex.Replace(query, @"&limit=\d+", "");
            query += "&limit=" + (PageSize + 1) + "&offset=" + offset.Value.ToString(CultureInfo.InvariantCulture);
        }
        return query;
    }

    private static string DateValue(DateTime date)
    {
        return Uri.EscapeDataString(date.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture));
    }
}
