using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed partial class SevenXWindow
{
    private Dictionary<string, string> currentRanks = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    private DateTime rankingChecked;
    private string selectedMatch = "";
    private string selectedTournament = "";
    private string boardQuery = "";
    private TextBox dashboardSearch;
    private Row[] liveBoard = new Row[0];
    private Row[] recentResults = new Row[0];
    private DateTime recentChecked;
    private string fixSelection;
    private MatchRoom matchRoom;
    private Panel roomParking;
    private bool loadingLobbyExtras;
    private string unavailableMatch;
    private int upcomingOffset;
    private readonly Dictionary<string, MatchTile> liveTiles = new Dictionary<string, MatchTile>(StringComparer.Ordinal);
    private readonly Dictionary<string, Task<Image>> teamImages = new Dictionary<string, Task<Image>>(StringComparer.Ordinal);
    private static readonly HttpClient LogoHttp = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })
    { Timeout = TimeSpan.FromSeconds(6) };
    private static readonly System.Threading.SemaphoreSlim LogoRequests = new System.Threading.SemaphoreSlim(5);

    private async Task UpdateRanking(SevenXApi session)
    {
        if (DateTime.UtcNow - rankingChecked < TimeSpan.FromMinutes(5)) return;
        try
        {
            Row[] ranks = await ReadPage(session, Pages.Ranking, 0);
            if (session != api || IsDisposed) return;
            currentRanks = ranks.Where(row => Cell(row, "name") != "–" && Cell(row, "rank_position") != "–")
                .GroupBy(row => Cell(row, "name"), StringComparer.OrdinalIgnoreCase)
                .Where(group => group.Count() == 1)
                .ToDictionary(group => group.Key, group => Cell(group.First(), "rank_position"), StringComparer.OrdinalIgnoreCase);
        }
        catch (HttpRequestException) { }
        catch (TaskCanceledException) { }
        catch (InvalidOperationException) { }
        finally { if (session == api) rankingChecked = DateTime.UtcNow; }
    }

    private string Ranked(string name)
    {
        string rank;
        return currentRanks.TryGetValue(name, out rank) ? "#" + rank + " " + name : name;
    }

    private static string Cell(Row row, string key)
    {
        object value;
        return row.TryGetValue(key, out value) && value != null ? Convert.ToString(value, PtBr) : "–";
    }

    private static Row[] Children(Row row, string key)
    {
        object value;
        IEnumerable items = row.TryGetValue(key, out value) ? value as IEnumerable : null;
        return items == null ? new Row[0] : items.Cast<object>().OfType<Row>().ToArray();
    }

    private static DateTimeOffset BoardDate(Row row, string key)
    {
        DateTimeOffset result;
        return DateTimeOffset.TryParse(Cell(row, key), CultureInfo.InvariantCulture, DateTimeStyles.None, out result)
            ? result.ToLocalTime() : DateTimeOffset.MinValue;
    }

    private static string FeedTime(Row row, string key)
    {
        DateTimeOffset time = BoardDate(row, key);
        if (time == DateTimeOffset.MinValue) return "Aguardando dados";
        string clock = time.ToString("HH:mm:ss", PtBr);
        return DateTimeOffset.Now - time > TimeSpan.FromMinutes(2) ? clock + " · sem atualização recente" : clock;
    }

    private async Task LoadLiveBoard(Panel area, SevenXApi session, int version)
    {
        MatchRoom displayed = matchRoom;
        if (IsShowingMatch(area))
        {
            string fixture = displayed.Fixture;
            Row[] live = await session.Read("rpc/sevenx_cito_match_board?id=eq." + fixture);
            if (version != requestVersion || !IsShowingMatch(area) || displayed != matchRoom || fixture != displayed.Fixture) return;
            if (live.Length > 0) await displayed.Update(RoomMatch(live[0]), session);
            else displayed.LiveUnavailable();
            return;
        }
        Row[] matches = await session.Read("rpc/sevenx_cito_match_board");
        if (version != requestVersion || IsDisposed || area.IsDisposed) return;
        liveBoard = matches;
        gotBoard = true;
        RefreshLobbyView(area);
        RefreshLobbyExtras(session);
    }

    private async void RefreshLobbyExtras(SevenXApi session)
    {
        if (loadingLobbyExtras || DateTime.UtcNow - recentChecked < TimeSpan.FromSeconds(30)) return;
        loadingLobbyExtras = true;
        try
        {
            Task rank = UpdateRanking(session);
            Row[] results = await session.Read("rpc/sevenx_cito_recent_results");
            if (session != api || IsDisposed) return;
            recentResults = results;
            recentChecked = DateTime.UtcNow;
            if (active == Home && visibleArea != null && !visibleArea.IsDisposed && !IsShowingMatch(visibleArea))
                RefreshLobbyView(visibleArea);
            await rank;
            if (session == api && active == Home && visibleArea != null && !visibleArea.IsDisposed && !IsShowingMatch(visibleArea))
                RefreshLobbyView(visibleArea);
        }
        catch (HttpRequestException) { }
        catch (TaskCanceledException) { }
        catch (InvalidOperationException) { }
        finally { if (session == api) loadingLobbyExtras = false; }
    }

    private void RefreshLobbyView(Panel area)
    {
        var scheduleView = liveBoard.Select(row => new[] { Cell(row, "id"), Cell(row, "status"), Cell(row, "tournament"),
            Cell(row, "scheduled_at"), Ranked(Cell(row, "team1")), Ranked(Cell(row, "team2")), Cell(row, "logo1"), Cell(row, "logo2") }).ToArray();
        if (Changed(new object[] { scheduleView, recentResults, currentRanks })) RenderLiveBoard(area);
        foreach (Row row in liveBoard)
        {
            MatchTile tile;
            if (liveTiles.TryGetValue(Cell(row, "id"), out tile) && !tile.IsDisposed) tile.UpdateScore(row);
        }
    }

    private bool IsShowingMatch(Panel area)
    {
        return area != null && matchRoom != null && !matchRoom.IsDisposed && area.Contains(matchRoom);
    }

    private void WarmMatchRoom()
    {
        if (roomParking == null || roomParking.IsDisposed)
        {
            roomParking = new Panel { Location = new Point(-4, -4), Size = new Size(2, 2) };
            Controls.Add(roomParking);
        }
        if (matchRoom == null || matchRoom.IsDisposed || matchRoom.InitializationError != null)
        {
            if (matchRoom != null) matchRoom.Dispose();
            matchRoom = new MatchRoom();
            matchRoom.PlaybackUnavailable += ShowRoomFallback;
            roomParking.Controls.Add(matchRoom);
        }
        matchRoom.Connect();
    }

    private void ParkMatchRoom()
    {
        if (matchRoom == null || matchRoom.IsDisposed || roomParking == null || roomParking.IsDisposed) return;
        matchRoom.SelectFixture(null);
        roomParking.Controls.Add(matchRoom);
    }

    private void ReleaseMatchRoom()
    {
        if (roomParking != null && !roomParking.IsDisposed) roomParking.Dispose();
        if (matchRoom != null && !matchRoom.IsDisposed) matchRoom.Dispose();
        roomParking = null;
        matchRoom = null;
        loadingLobbyExtras = false;
    }

    private void ShowRoomFallback()
    {
        if (!IsShowingMatch(visibleArea)) return;
        unavailableMatch = selectedMatch;
        RenderLiveBoard(visibleArea);
    }

    private void ShowMatchDelta(Row delta)
    {
        string id = Cell(delta, "id");
        Row row = liveBoard.FirstOrDefault(item => Cell(item, "id") == id);
        if (row == null && active == Home) liveDirty = true;
        if (row != null && MatchRoom.MergeDelta(row, delta))
        {
            MatchTile tile;
            if (active == Home && liveTiles.TryGetValue(id, out tile) && !tile.IsDisposed) tile.UpdateScore(row);
        }
        if (IsShowingMatch(visibleArea)) matchRoom.ApplyDelta(delta);
    }

    private static int ScrollOffset(Panel area)
    {
        return area.Controls.OfType<ScrollableControl>().Select(view => -view.AutoScrollPosition.Y).FirstOrDefault();
    }

    private void RenderLiveBoard(Panel area)
    {
        if (area.IsDisposed) return;
        Row selection = liveBoard.FirstOrDefault(row => Cell(row, "id") == selectedMatch);
        Guid id;
        if (selection != null && api != null && unavailableMatch != selectedMatch && Guid.TryParse(selectedMatch, out id))
        {
            ShowMatchRoom(area, selection, id);
            return;
        }
        int scroll = ScrollOffset(area);
        RedrawTogether(area, delegate
        {
            if (IsShowingMatch(area)) ParkMatchRoom();
            Clear(area);
            if (selection == null)
            {
                BuildLobby(area);
                return;
            }
            FlowLayoutPanel scroller = Flow(true);
            scroller.AutoScroll = true;
            area.Controls.Add(scroller);
            BuildMatchDetail(scroller, area, selection);
            Action resize = () =>
            {
                int width = Math.Max(600, scroller.ClientSize.Width - 23);
                foreach (Control child in scroller.Controls) child.Width = width;
            };
            scroller.SizeChanged += delegate { resize(); };
            resize();
            scroller.AutoScrollPosition = new Point(0, scroll);
        });
    }

    private void OpenMatch(Panel area, Row row)
    {
        selectedMatch = Cell(row, "id");
        RenderLiveBoard(area);
        var scroll = area.Controls.OfType<ScrollableControl>().FirstOrDefault();
        if (scroll != null) scroll.AutoScrollPosition = Point.Empty;
    }

    private Row RoomMatch(Row row)
    {
        return new Row(row) { { "label1", Ranked(Cell(row, "team1")) }, { "label2", Ranked(Cell(row, "team2")) } };
    }

    private async void ShowMatchRoom(Panel area, Row row, Guid id)
    {
        string fixture = id.ToString("D");
        if (IsShowingMatch(area) && matchRoom.Fixture == fixture) return;
        WarmMatchRoom();
        var player = matchRoom;
        player.SelectFixture(fixture);
        var layout = CreateLayout(1, 2);
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 35));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var controls = Flow(false);
        Button back = Compact("‹  Todas as partidas", false);
        back.Click += async delegate { selectedMatch = ""; await Navigate(Home, null); };
        controls.Controls.Add(back);
        layout.Controls.Add(controls, 0, 0);
        layout.Controls.Add(player, 0, 1);
        RedrawTogether(area, delegate
        {
            Clear(area);
            area.Controls.Add(layout);
        });
        SevenXApi session = api;
        Task fresh = player.Update(RoomMatch(row), session);
        await Task.WhenAll(fresh, player.Watch());
    }

    private void BuildLobby(Panel area)
    {
        liveTiles.Clear();
        Row[] live = liveBoard.Where(row => Cell(row, "status") == "live").ToArray();
        Row[] upcoming = liveBoard.Where(row => Cell(row, "status") == "upcoming").ToArray();
        Row[] finishedToday = recentResults.Where(row => BoardDate(row, "scheduled_at").Date == DateTime.Today).ToArray();
        var view = CreateLayout(1, 2);
        view.RowStyles.Add(new RowStyle(SizeType.Absolute, 47));
        view.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var filters = Flow(false);
        var leagues = new[] { "" }.Concat(liveBoard.Select(row => Cell(row, "tournament")).Where(name => name != "–")
            .Distinct().OrderBy(name => name, StringComparer.CurrentCultureIgnoreCase)).ToArray();
        string currentLeague = leagues.Contains(selectedTournament) ? selectedTournament : "";
        string leagueLabel = currentLeague.Length == 0 ? "Todos os campeonatos" : currentLeague;
        if (leagueLabel.Length > 28) leagueLabel = leagueLabel.Substring(0, 27) + "…";
        Button choose = Compact(leagueLabel + "   ▾", currentLeague.Length > 0);
        choose.AccessibleName = "Filtrar por campeonato";
        choose.Margin = new Padding(0, 0, 12, 0);
        var menu = new ContextMenuStrip { Renderer = new ToolStripProfessionalRenderer(new LeagueMenuColors()),
            ShowImageMargin = false, BackColor = Card, ForeColor = Ink, Font = small };
        foreach (string league in leagues)
        {
            string selected = league;
            var item = new ToolStripMenuItem(league.Length == 0 ? "Todos os campeonatos" : league)
            { ForeColor = league == currentLeague ? Accent : Ink };
            item.Click += delegate
            {
                selectedTournament = selected;
                upcomingOffset = 0;
                liveOffset = 0;
                BeginInvoke(new Action(() => { if (!area.IsDisposed) RenderLiveBoard(area); }));
            };
            menu.Items.Add(item);
        }
        choose.Disposed += delegate { menu.Dispose(); };
        choose.Click += delegate { menu.Show(choose, new Point(0, choose.Height)); };
        filters.Controls.Add(choose);
        Label counts = Caption(live.Length + " ao vivo     ·     " + upcoming.Count(row => BoardDate(row, "scheduled_at").Date == DateTime.Today)
            + " ainda hoje     ·     " + finishedToday.Length + " encerradas hoje", small, Muted);
        counts.Margin = new Padding(0, 7, 0, 0);
        filters.Controls.Add(counts);
        view.Controls.Add(filters, 0, 0);

        Func<Row, bool> matches = row =>
            (currentLeague.Length == 0 || Cell(row, "tournament") == currentLeague) &&
            (Ranked(Cell(row, "team1")) + " " + Ranked(Cell(row, "team2")) + " " + Cell(row, "tournament"))
                .IndexOf(boardQuery, StringComparison.CurrentCultureIgnoreCase) >= 0;
        Row[] liveRows = live.Where(matches).ToArray();
        Row[] pending = upcoming.Where(matches).ToArray();
        TableLayoutPanel columns = CreateLayout(2, 1);
        columns.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 67));
        columns.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 33));
        columns.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var left = Flow(true);
        left.Margin = new Padding(0, 0, 12, 0);
        var right = Flow(true);
        columns.Controls.Add(left, 0, 0);
        columns.Controls.Add(right, 1, 0);
        view.Controls.Add(columns, 0, 1);
        area.Controls.Add(view);

        liveOffset = PageStart(liveOffset, liveRows.Length, 6);
        upcomingOffset = PageStart(upcomingOffset, pending.Length, 6);
        AddLobbyHeading(left, "Em andamento", "●  " + liveRows.Length + " partidas", Accent);
        if (liveRows.Length == 0) AddBoardHeading(left, "Nenhuma partida ao vivo neste filtro.", Muted);
        else AddMatchCards(left, area, liveRows.Skip(liveOffset).Take(6).ToArray(), true);
        AddLobbyPager(left, liveRows.Length, liveOffset, delta => { liveOffset += delta; RenderLiveBoard(area); });

        AddLobbyHeading(right, "Agenda", "A seguir", Muted);
        foreach (Row row in pending.Skip(upcomingOffset).Take(6))
            AddAgendaRow(right, area, row);
        if (pending.Length == 0) AddBoardHeading(right, "Nenhuma partida agendada neste filtro.", Muted);
        AddLobbyPager(right, pending.Length, upcomingOffset, delta => { upcomingOffset += delta; RenderLiveBoard(area); });
        Row[] visibleResults = recentResults.Where(matchesResult => boardQuery.Length == 0 ||
            (FormatValue(matchesResult, "a.name") + " " + FormatValue(matchesResult, "b.name"))
                .IndexOf(boardQuery, StringComparison.CurrentCultureIgnoreCase) >= 0).Take(2).ToArray();
        var results = BoardCard(right, visibleResults.Length > 0 ? 41 + 69 * visibleResults.Length : 77, Card, CardBorder);
        AddBoardHeading(results, "Resultados recentes", Ink);
        foreach (Row row in visibleResults)
        {
            string nameA = FormatValue(row, "a.name"), nameB = FormatValue(row, "b.name");
            string scoreA = Cell(row, "team1_score"), scoreB = Cell(row, "team2_score");
            var line = new MatchTile { Text = nameA + " " + scoreA + " a " + scoreB + " " + nameB,
                NameA = nameA, NameB = nameB, Font = strong, Height = 61, TabStop = false, Margin = new Padding(0, 0, 0, 8) };
            line.SetFinalScore(scoreA, scoreB);
            Action fit = () => { line.Width = Math.Max(20, results.ClientSize.Width - results.Padding.Horizontal); };
            results.SizeChanged += delegate { fit(); };
            results.Controls.Add(line);
            fit();
            LoadTileLogos(line, Cell(row, "logo1"), Cell(row, "logo2"));
        }
        if (visibleResults.Length == 0) results.Controls.Add(Caption("Nenhum resultado disponível", small, Muted));
    }

    private int liveOffset;

    private sealed class LeagueMenuColors : ProfessionalColorTable
    {
        public override Color ToolStripDropDownBackground { get { return Card; } }
        public override Color MenuBorder { get { return CardBorder; } }
        public override Color MenuItemBorder { get { return Raised; } }
        public override Color MenuItemSelected { get { return Raised; } }
    }

    private static int PageStart(int offset, int count, int size)
    {
        return Math.Max(0, Math.Min(offset, Math.Max(0, count - 1) / size * size));
    }

    private void AddLobbyHeading(FlowLayoutPanel parent, string name, string note, Color accentColor)
    {
        var heading = Flow(false);
        heading.Dock = DockStyle.None;
        heading.Size = new Size(270, 32);
        heading.Controls.Add(Caption(name, strong, Ink));
        var meta = Caption(note, small, accentColor);
        meta.Margin = new Padding(9, 2, 0, 0);
        heading.Controls.Add(meta);
        parent.Controls.Add(heading);
    }

    private void AddLobbyPager(FlowLayoutPanel parent, int count, int offset, Action<int> move)
    {
        if (count <= 6) return;
        var pages = Flow(false);
        pages.Dock = DockStyle.None;
        pages.Size = new Size(218, 36);
        var previous = Compact("‹", false);
        var next = Compact("›", false);
        previous.AccessibleName = "Partidas anteriores";
        next.AccessibleName = "Mais partidas";
        previous.Enabled = offset > 0;
        next.Enabled = offset + 6 < count;
        previous.Click += delegate { move(-6); };
        next.Click += delegate { move(6); };
        var range = Caption((offset + 1) + "–" + Math.Min(count, offset + 6) + " de " + count, small, Muted);
        range.Margin = new Padding(2, 5, 8, 0);
        pages.Controls.AddRange(new Control[] { previous, range, next });
        parent.Controls.Add(pages);
    }

    private void AddAgendaRow(FlowLayoutPanel parent, Panel area, Row row)
    {
        var tile = new MatchTile { Text = Ranked(Cell(row, "team1")) + "  ×  " + Ranked(Cell(row, "team2")),
            NameA = Ranked(Cell(row, "team1")), NameB = Ranked(Cell(row, "team2")),
            Detail = Cell(row, "tournament"), Kickoff = BoardDate(row, "scheduled_at"), Font = small,
            Cursor = Cursors.Hand, Height = 50, Margin = new Padding(0, 0, 0, 5) };
        tile.AccessibleName = tile.Text + " · " + Schedule(row);
        EventHandler resize = delegate { tile.Width = Math.Max(40, parent.ClientSize.Width - 2); };
        parent.SizeChanged += resize;
        tile.Disposed += delegate { parent.SizeChanged -= resize; };
        tile.Click += delegate { OpenMatch(area, row); };
        parent.Controls.Add(tile);
        LoadTileLogos(tile, Cell(row, "logo1"), Cell(row, "logo2"));
        resize(this, EventArgs.Empty);
    }

    private Button Compact(string text, bool selected)
    {
        Button button = Action(text, selected);
        button.Font = small;
        button.Height = 29;
        button.Padding = new Padding(9, 0, 9, 0);
        return button;
    }

    private void AddBoardHeading(FlowLayoutPanel parent, string text, Color color)
    {
        Label label = Caption(text, strong, color);
        label.Margin = new Padding(0, 3, 0, 6);
        parent.Controls.Add(label);
    }

    private FlowLayoutPanel BoardCard(FlowLayoutPanel parent, int height, Color fill, Color outline)
    {
        var frame = new RoundPanel(13) { Height = height, Surface = fill, Outline = outline,
            Padding = new Padding(12, 9, 12, 8), Margin = new Padding(0, 0, 0, 8) };
        var content = Flow(true);
        frame.Controls.Add(content);
        parent.Controls.Add(frame);
        Action resize = () => frame.Width = Math.Max(20, parent.ClientSize.Width - parent.Padding.Horizontal - 2);
        EventHandler onSize = delegate { resize(); };
        parent.SizeChanged += onSize;
        frame.Disposed += delegate { parent.SizeChanged -= onSize; };
        resize();
        return content;
    }

    private static string Schedule(Row row)
    {
        DateTimeOffset start = BoardDate(row, "scheduled_at");
        return start == DateTimeOffset.MinValue ? "Horário a confirmar" : start.ToString("dd 'de' MMM., HH:mm", PtBr);
    }

    private void AddMatchCards(FlowLayoutPanel parent, Panel area, Row[] rows, bool live)
    {
        for (int i = 0; i < rows.Length; i += 2)
        {
            var pair = Flow(false);
            pair.Dock = DockStyle.None;
            pair.Height = live ? 103 : 62;
            pair.Margin = new Padding(0);
            for (int column = 0; column < 2 && i + column < rows.Length; column++)
            {
                Row match = rows[i + column];
                string title = Ranked(Cell(match, "team1")) + "  ×  " + Ranked(Cell(match, "team2"));
                string detail = live ? Cell(match, "tournament") : Schedule(match);
                var button = new MatchTile { Text = title, Detail = detail, Live = live, Cursor = Cursors.Hand,
                    Font = strong, NameA = Ranked(Cell(match, "team1")), NameB = Ranked(Cell(match, "team2")) };
                string id = Cell(match, "id");
                liveTiles[id] = button;
                button.UpdateScore(match);
                button.AutoSize = false;
                button.AutoEllipsis = true;
                button.TextAlign = ContentAlignment.MiddleLeft;
                button.Height = pair.Height - 8;
                button.Margin = new Padding(0, 0, 6, 0);
                button.AccessibleName = title + (live ? " ao vivo" : " agendada");
                button.Click += delegate { OpenMatch(area, liveBoard.FirstOrDefault(row => Cell(row, "id") == id) ?? match); };
                pair.Controls.Add(button);
                LoadTileLogos(button, Cell(match, "logo1"), Cell(match, "logo2"));
            }
            Action resize = () =>
            {
                pair.Width = Math.Max(20, parent.ClientSize.Width - 2);
                foreach (Control card in pair.Controls) card.Width = Math.Max(1, pair.Width / 2 - 7);
            };
            EventHandler onSize = delegate { resize(); };
            parent.SizeChanged += onSize;
            pair.Disposed += delegate { parent.SizeChanged -= onSize; };
            parent.Controls.Add(pair);
            resize();
        }
    }

    private static string RoundScore(Row match)
    {
        return Cell(match, "round1") == "–" ? "Aguardando placar do mapa"
            : Cell(match, "round1") + " : " + Cell(match, "round2") + "   ·   " + Cell(match, "map_name");
    }

    private void BuildMatchDetail(FlowLayoutPanel view, Panel area, Row match)
    {
        var toolbar = Flow(false);
        toolbar.Height = 38;
        Button back = Compact("‹  Todas as partidas", false);
        back.Click += delegate { selectedMatch = ""; RenderLiveBoard(area); };
        toolbar.Controls.Add(back);
        view.Controls.Add(toolbar);
        bool live = Cell(match, "status") == "live";
        var hero = BoardCard(view, 153, live ? Active : Card, live ? Color.FromArgb(106, 25, 45) : CardBorder);
        AddBoardHeading(hero, (live ? "●  AO VIVO" : "AGENDADA") + "   ·   " + Cell(match, "tournament"), live ? Accent : Muted);
        hero.Controls.Add(Caption(Ranked(Cell(match, "team1")) + "  ×  " + Ranked(Cell(match, "team2")), title, Ink));
        hero.Controls.Add(Caption(live ? RoundScore(match) + "   ·   round " + Cell(match, "current_round")
            + (Cell(match, "bomb_planted") == "True" ? "   ·   bomba plantada" : "") : Schedule(match), strong, Ink));
        if (live) hero.Controls.Add(Caption("Placar   ·   " + FeedTime(match, "captured_at"), small, Muted));

        Row[] players = Children(match, "players");
        Row[] allOdds = Children(match, "odds");
        Row[] odds = allOdds.GroupBy(row => Cell(row, "market")).Select(group => group
            .OrderByDescending(row => Cell(row, "provider") == "prediction_market")
            .ThenByDescending(row => BoardDate(row, "source_at")).First()).ToArray();
        var roster = BoardCard(view, Math.Max(101, 89 + players.Length * 37), Card, CardBorder);
        int alive = players.Count(player => Cell(player, "alive") == "True");
        int dead = players.Count(player => Cell(player, "alive") == "False");
        string life = alive + dead == 0 ? "" : "   ·   " + alive + " vivos / " + dead + " mortos";
        AddBoardHeading(roster, "Jogadores ao vivo" + life + "   ·   " + FeedTime(match, "players_at"), Ink);
        if (players.Length == 0)
            roster.Controls.Add(Caption("Aguardando cobertura de jogadores para este round.", regular, Muted));
        else
        {
            var playerPage = new Page("Jogadores", "", "", "team", "Time", "nickname", "Jogador", "side", "Lado", "hp", "HP",
                "alive", "Estado", "kills", "Abates", "deaths", "Mortes", "assists", "Assist.", "money", "$", "weapon", "Arma");
            AddLiveGrid(roster, playerPage, players);
        }
        var market = BoardCard(view, Math.Max(109, 89 + odds.Length * 37), Card, CardBorder);
        AddBoardHeading(market, "Odds da série e dos mapas", Ink);
        if (odds.Length == 0)
            market.Controls.Add(Caption("Aguardando cotações da Cito para esta partida.", regular, Muted));
        else
        {
            var marketPage = new Page("Odds", "", "", "market", "Mercado", "team1_odds", Ranked(Cell(match, "team1")),
                "team2_odds", Ranked(Cell(match, "team2")), "provider", "Fonte", "market_status", "Estado", "source_at", "Cotação");
            AddLiveGrid(market, marketPage, odds);
        }
    }

    private void AddLiveGrid(FlowLayoutPanel container, Page page, Row[] rows)
    {
        DataGridView grid = CreateGrid(page, rows);
        grid.Dock = DockStyle.None;
        grid.Height = Math.Min(600, 39 + rows.Length * 37);
        foreach (DataGridViewRow row in grid.Rows) row.Height = 37;
        grid.ClearSelection();
        if (grid.Columns.Contains("hp"))
        {
            grid.CellPainting += delegate(object sender, DataGridViewCellPaintingEventArgs e)
            {
                int hp;
                if (e.RowIndex < 0 || e.ColumnIndex != grid.Columns["hp"].Index ||
                    !Int32.TryParse(Convert.ToString(e.Value), out hp)) return;
                e.PaintBackground(e.ClipBounds, true);
                Rectangle track = new Rectangle(e.CellBounds.X + 8, e.CellBounds.Bottom - 9, e.CellBounds.Width - 16, 3);
                Color health = hp >= 55 ? Green : hp >= 25 ? Color.Gold : Red;
                using (var baseBrush = new SolidBrush(Line)) e.Graphics.FillRectangle(baseBrush, track);
                using (var fill = new SolidBrush(health))
                    e.Graphics.FillRectangle(fill, new Rectangle(track.X, track.Y, track.Width * hp / 100, track.Height));
                TextRenderer.DrawText(e.Graphics, hp.ToString(PtBr), small,
                    Rectangle.Inflate(new Rectangle(e.CellBounds.X + 3, e.CellBounds.Y, e.CellBounds.Width, 27), -5, 0),
                    health, TextFormatFlags.VerticalCenter);
                e.Handled = true;
            };
        }
        EventHandler resize = delegate { grid.Width = Math.Max(15, container.ClientSize.Width - 3); };
        container.SizeChanged += resize;
        grid.Disposed += delegate { container.SizeChanged -= resize; };
        container.Controls.Add(grid);
        resize(this, EventArgs.Empty);
    }

    private Task<Image> TeamImage(string file)
    {
        if (String.IsNullOrEmpty(file) || !System.Text.RegularExpressions.Regex.IsMatch(file, "^[a-f0-9]{64}[.]png$"))
            return Task.FromResult<Image>(null);
        Task<Image> request;
        if (teamImages.TryGetValue(file, out request) && (!request.IsCompleted || request.Result != null)) return request;
        request = DownloadTeamImage(file);
        if (teamImages.Count < 240 || teamImages.ContainsKey(file)) teamImages[file] = request;
        return request;
    }

    private static async Task<Image> DownloadTeamImage(string file)
    {
        await LogoRequests.WaitAsync();
        try
        {
            using (var response = await LogoHttp.GetAsync("https://7x.70-34-199-35.sslip.io/windows/team-logo/" + file))
            {
                if (!response.IsSuccessStatusCode || response.Content.Headers.ContentType == null ||
                    response.Content.Headers.ContentType.MediaType != "image/png") return null;
                byte[] bytes = await response.Content.ReadAsByteArrayAsync();
                if (bytes.Length > 120000) return null;
                using (var source = new MemoryStream(bytes))
                using (Image input = Image.FromStream(source,true,true)) return new Bitmap(input);
            }
        }
        catch (HttpRequestException) { return null; }
        catch (TaskCanceledException) { return null; }
        catch (ArgumentException) { return null; }
        finally { LogoRequests.Release(); }
    }

    private async void LoadTileLogos(MatchTile tile,string first,string second)
    {
        Image[] logos = await Task.WhenAll(TeamImage(first),TeamImage(second));
        if (tile.IsDisposed) return;
        tile.LogoA=logos[0];tile.LogoB=logos[1];tile.Invalidate();
    }

    private sealed class MatchTile : Button
    {
        private static readonly Font TileMono = SiteFonts.Mono(7.5F);
        internal string Detail;
        internal bool Live;
        private bool finalResult;
        internal Image LogoA,LogoB;
        internal string NameA, NameB;
        private string scoreA, scoreB, map, round;
        private int winningSide;
        internal DateTimeOffset Kickoff;
        internal void SetFinalScore(string first, string second)
        {
            finalResult = true;
            scoreA = first;
            scoreB = second;
            int a, b;
            winningSide = Int32.TryParse(first, out a) && Int32.TryParse(second, out b) ? a.CompareTo(b) : 0;
        }
        internal void UpdateScore(Row row)
        {
            string nextA = Cell(row, "series1"), nextB = Cell(row, "series2");
            string nextMap = Cell(row, "map_name").Replace("de_", ""), nextRound = Cell(row, "current_round");
            if (scoreA == nextA && scoreB == nextB && map == nextMap && round == nextRound) return;
            scoreA = nextA;
            scoreB = nextB;
            map = nextMap;
            round = nextRound;
            Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            Color fill = finalResult || ClientRectangle.Contains(PointToClient(Cursor.Position)) ? Raised : Card;
            e.Graphics.Clear(finalResult ? Card : Canvas);
            e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var edge = Rounded(bounds, 12))
            using (var brush = new SolidBrush(fill))
            using (var pen = new Pen(Focused && ShowFocusCues ? Accent : CardBorder))
            {
                e.Graphics.FillPath(brush, edge);
                e.Graphics.DrawPath(pen, edge);
            }
            TextFormatFlags flags = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
            if (finalResult)
            {
                DrawResultSide(e.Graphics, LogoA, NameA, scoreA, 7, winningSide > 0, flags);
                using (var line = new Pen(CardBorder)) e.Graphics.DrawLine(line, 39, 30, Width - 10, 30);
                DrawResultSide(e.Graphics, LogoB, NameB, scoreB, 33, winningSide < 0, flags);
            }
            else if (Live)
            {
                Color red = Glow;
                using (var dot = new SolidBrush(red)) e.Graphics.FillEllipse(dot, 12, 14, 6, 6);
                TextRenderer.DrawText(e.Graphics, "AO VIVO", TileMono, new Rectangle(23, 6, 60, 20), red, flags);
                TextRenderer.DrawText(e.Graphics, Detail, SystemFonts.CaptionFont, new Rectangle(86, 6, Width - 99, 20), Muted, flags);
                DrawLogo(e.Graphics,LogoA,NameA,12,28,18);
                DrawLogo(e.Graphics,LogoB,NameB,12,51,18);
                TextRenderer.DrawText(e.Graphics, NameA, Font, new Rectangle(35, 27, Width - 78, 21), Ink, flags);
                TextRenderer.DrawText(e.Graphics, NameB, Font, new Rectangle(35, 50, Width - 78, 21), Ink, flags);
                TextRenderer.DrawText(e.Graphics, scoreA, Font, new Rectangle(Width - 38, 27, 24, 21), Ink, flags | TextFormatFlags.Right);
                TextRenderer.DrawText(e.Graphics, scoreB, Font, new Rectangle(Width - 38, 50, 24, 21), Ink, flags | TextFormatFlags.Right);
                string info = map == "–" ? "Aguardando mapa" : map + (round == "–" ? "" : "  ·  Round " + round);
                TextRenderer.DrawText(e.Graphics, info, SystemFonts.CaptionFont, new Rectangle(12, 72, Width - 23, 20), Muted, flags);
            }
            else
            {
                string time = Kickoff == DateTimeOffset.MinValue ? "—" : Kickoff.ToString("HH:mm", PtBr);
                string date = Kickoff == DateTimeOffset.MinValue ? "" : Kickoff.ToString("dd/MM", PtBr);
                TextRenderer.DrawText(e.Graphics, time, Font, new Rectangle(10, 6, 45, 20), Accent, flags);
                TextRenderer.DrawText(e.Graphics, date, SystemFonts.CaptionFont, new Rectangle(10, 25, 45, 18), Muted, flags);
                DrawLogo(e.Graphics,LogoA,NameA,59,7,15);
                DrawLogo(e.Graphics,LogoB,NameB,59,27,15);
                TextRenderer.DrawText(e.Graphics, NameA, Font, new Rectangle(81, 3, Width - 92, 21), Ink, flags);
                TextRenderer.DrawText(e.Graphics, NameB, Font, new Rectangle(81, 23, Width - 92, 21), Ink, flags);
            }
        }

        private void DrawResultSide(Graphics graphics, Image logo, string name, string score, int top,
            bool winner, TextFormatFlags flags)
        {
            DrawLogo(graphics, logo, name, 11, top + 2, 17);
            TextRenderer.DrawText(graphics, name, Font, new Rectangle(36, top, Math.Max(0, Width - 83), 21),
                winner ? Ink : Muted, flags);
            var badge = new Rectangle(Width - 39, top, 28, 21);
            using (var shape = Rounded(badge, 6))
            using (var brush = new SolidBrush(winner ? Blend(Card, Green, .16) : Card))
                graphics.FillPath(brush, shape);
            TextRenderer.DrawText(graphics, score, Font, badge, winner ? Green : Muted,
                flags | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
        }

        internal static void DrawLogo(Graphics graphics,Image image,string name,int x,int y,int size)
        {
            var bounds=new Rectangle(x,y,size,size);
            if (image!=null)
            {
                graphics.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                graphics.DrawImage(image,bounds);
                return;
            }
            using (var background=new SolidBrush(Raised)) graphics.FillEllipse(background,bounds);
            string team=System.Text.RegularExpressions.Regex.Replace(name??"","^#\\d+\\s+","");
            string initials=new string(team.Where(Char.IsLetterOrDigit).Take(2).ToArray()).ToUpper(PtBr);
            TextRenderer.DrawText(graphics,initials,SystemFonts.SmallCaptionFont,bounds,Muted,
                TextFormatFlags.NoPadding|TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine);
        }
    }

    private void RenderFixWorkspace(Panel area, Row[] rows, int offset, bool hasNext)
    {
        string filter = visibleSearch == null || visibleSearch.IsDisposed ? "" : visibleSearch.Text;
        Clear(area);
        var layout = CreateLayout(2, 2);
        layout.Padding = new Padding(12);
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 35));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 65));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 38));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var search = new TextBox { Dock = DockStyle.Top, BackColor = Raised, ForeColor = Ink, BorderStyle = BorderStyle.FixedSingle,
            AccessibleName = "Buscar sinais por equipe", Text = filter };
        SendMessage(search.Handle, 0x1501, new IntPtr(1), "Buscar sinais por equipe…");
        visibleSearch = search;
        layout.Controls.Add(search, 0, 0);
        var commands = Flow(false);
        Button previous = Compact("‹  Anteriores", false);
        Button next = Compact("Mais sinais  ›", false);
        previous.Enabled = offset > 0;
        next.Enabled = hasNext;
        previous.Click += async delegate { await Navigate(Fixers, Pages.Fix, Math.Max(0, offset - Pages.PageSize)); };
        next.Click += async delegate { await Navigate(Fixers, Pages.Fix, offset + Pages.PageSize); };
        commands.Controls.AddRange(new Control[] { previous, next });
        layout.Controls.Add(commands, 1, 0);
        var list = new ListBox { Dock = DockStyle.Fill, BackColor = Card, ForeColor = Ink, BorderStyle = BorderStyle.None,
            DrawMode = DrawMode.OwnerDrawFixed, ItemHeight = 64, Margin = new Padding(0, 0, 10, 0) };
        var detail = Flow(true);
        detail.AutoScroll = true;
        layout.Controls.Add(list, 0, 1);
        layout.Controls.Add(detail, 1, 1);
        area.Controls.Add(layout);
        Func<Row, string> matchup = row => FormatValue(row, "match.a.name") + " × " + FormatValue(row, "match.b.name");
        list.DrawItem += delegate(object sender, DrawItemEventArgs e)
        {
            if (e.Index < 0) return;
            Row row = (Row)list.Items[e.Index];
            bool selected = (e.State & DrawItemState.Selected) != 0;
            using (var brush = new SolidBrush(selected ? Active : e.Index % 2 == 0 ? Card : Rail))
                e.Graphics.FillRectangle(brush, e.Bounds);
            TextFormatFlags flags = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;
            TextRenderer.DrawText(e.Graphics, matchup(row), strong, new Rectangle(e.Bounds.X + 10, e.Bounds.Y + 10, e.Bounds.Width - 18, 22), Ink, flags);
            TextRenderer.DrawText(e.Graphics, FormatValue(row, "level") + "   ·   " + Cell(row, "score") + " pts", small,
                new Rectangle(e.Bounds.X + 10, e.Bounds.Y + 34, e.Bounds.Width - 18, 22), selected ? Accent : Muted, flags);
            e.DrawFocusRectangle();
        };
        list.SelectedIndexChanged += delegate
        {
            Clear(detail);
            Row row = list.SelectedItem as Row;
            if (row == null) return;
            fixSelection = Cell(row, "as_of") + matchup(row);
            var summary = BoardCard(detail, 134, Active, Color.FromArgb(106, 25, 45));
            AddBoardHeading(summary, "RESUMO DO 7X   ·   " + Cell(row, "model_version"), Accent);
            summary.Controls.Add(Caption(matchup(row), strong, Ink));
            summary.Controls.Add(Caption(FormatValue(row, "level") + "   ·   " + Cell(row, "score") + " pts", metric, Red));
            summary.Controls.Add(Caption(FormatValue(row, "as_of") + "   ·   Volume US$ " + Cell(row, "total_usd"), small, Muted));
            var reasons = Children(row, "reasons").Select(reason => Cell(reason, "label") == "–"
                ? Cell(reason, "text") : Cell(reason, "label")).Where(reason => reason != "–").ToArray();
            if (reasons.Length == 0) return;
            var evidence = BoardCard(detail, 46 + reasons.Length * 57, Card, CardBorder);
            AddBoardHeading(evidence, "Evidências registradas", Ink);
            foreach (string reason in reasons)
            {
                Label line = Caption(reason, regular, Muted);
                line.AutoSize = false;
                line.AutoEllipsis = true;
                line.Size = new Size(Math.Max(20, evidence.Width - 25), 53);
                EventHandler resize = delegate { line.Width = Math.Max(20, evidence.Width - 25); };
                evidence.SizeChanged += resize;
                line.Disposed += delegate { evidence.SizeChanged -= resize; };
                evidence.Controls.Add(line);
            }
        };
        Action refill = () =>
        {
            string keep = fixSelection;
            string query = search.Text.Trim();
            list.BeginUpdate();
            list.Items.Clear();
            list.Items.AddRange(rows.Where(row => matchup(row).IndexOf(query, StringComparison.CurrentCultureIgnoreCase) >= 0).ToArray());
            int selected = list.Items.Cast<Row>().ToList().FindIndex(row => Cell(row, "as_of") + matchup(row) == keep);
            if (list.Items.Count > 0) list.SelectedIndex = Math.Max(0, selected);
            list.EndUpdate();
        };
        search.TextChanged += delegate { refill(); };
        refill();
    }
}
