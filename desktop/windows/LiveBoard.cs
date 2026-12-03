using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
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
    private string unavailableMatch;

    private async Task UpdateRanking(SevenXApi session, int version)
    {
        if (DateTime.UtcNow - rankingChecked < TimeSpan.FromMinutes(5)) return;
        try
        {
            Row[] ranks = await session.Read(Pages.Ranking.Query);
            if (version != requestVersion || IsDisposed) return;
            currentRanks = ranks.Where(row => Cell(row, "name") != "–" && Cell(row, "rank_position") != "–")
                .GroupBy(row => Cell(row, "name"), StringComparer.OrdinalIgnoreCase)
                .Where(group => group.Count() == 1)
                .ToDictionary(group => group.Key, group => Cell(group.First(), "rank_position"), StringComparer.OrdinalIgnoreCase);
        }
        catch (HttpRequestException) { }
        catch (TaskCanceledException) { }
        catch (InvalidOperationException) { }
        finally { if (version == requestVersion) rankingChecked = DateTime.UtcNow; }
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
        if (displayed != null && !displayed.IsDisposed)
        {
            Row[] live = await session.Read("rpc/sevenx_cito_match_board?id=eq." + displayed.Fixture);
            if (version != requestVersion || displayed != matchRoom || displayed.IsDisposed) return;
            if (live.Length > 0) await displayed.Update(RoomMatch(live[0]), session);
            else displayed.LiveUnavailable();
            return;
        }
        Task<Row[]> matches = session.Read("rpc/sevenx_cito_match_board");
        Task<Row[]> results = DateTime.UtcNow - recentChecked >= TimeSpan.FromSeconds(30)
            ? session.Read(Pages.Results.Query) : Task.FromResult(recentResults);
        Task rank = UpdateRanking(session, version);
        await Task.WhenAll(matches, results, rank);
        if (version != requestVersion || IsDisposed || area.IsDisposed) return;
        if (results.Result != recentResults) recentChecked = DateTime.UtcNow;
        liveBoard = matches.Result;
        recentResults = results.Result;
        if (Changed(new object[] { liveBoard, recentResults, currentRanks })) RenderLiveBoard(area);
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
        area.SuspendLayout();
        Clear(area);
        FlowLayoutPanel scroller = Flow(true);
        scroller.AutoScroll = true;
        scroller.Padding = new Padding(0, 0, 13, 12);
        area.Controls.Add(scroller);
        if (selection == null) BuildLobby(scroller, area);
        else BuildMatchDetail(scroller, area, selection);
        Action resize = () =>
        {
            int width = Math.Max(600, scroller.ClientSize.Width - 31);
            foreach (Control child in scroller.Controls) child.Width = width;
        };
        scroller.SizeChanged += delegate { resize(); };
        resize();
        area.ResumeLayout(true);
        scroller.AutoScrollPosition = new Point(0, scroll);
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
        Clear(area);
        var layout = CreateLayout(1, 2);
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 35));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var controls = Flow(false);
        Button back = Compact("‹  Todas as partidas", false);
        back.Click += async delegate { selectedMatch = ""; await Navigate(Home, null); };
        controls.Controls.Add(back);
        layout.Controls.Add(controls, 0, 0);
        var player = new MatchRoom(id.ToString("D"));
        matchRoom = player;
        player.PlaybackUnavailable += delegate
        {
            if (area.IsDisposed || matchRoom != player) return;
            unavailableMatch = selectedMatch;
            RenderLiveBoard(area);
        };
        layout.Controls.Add(player, 0, 1);
        area.Controls.Add(layout);
        SevenXApi session = api;
        await Task.WhenAll(player.Connect(), player.Update(RoomMatch(row), session));
    }

    private void BuildLobby(FlowLayoutPanel view, Panel area)
    {
        Row[] live = liveBoard.Where(row => Cell(row, "status") == "live").ToArray();
        Row[] upcoming = liveBoard.Where(row => Cell(row, "status") == "upcoming").ToArray();
        Row[] finishedToday = recentResults.Where(row => BoardDate(row, "scheduled_at").Date == DateTime.Today).ToArray();
        var filters = Flow(false);
        filters.Height = 38;
        filters.Controls.AddRange(new Control[] {
            Compact(live.Length + " ao vivo", true), Compact(upcoming.Count(row => BoardDate(row, "scheduled_at").Date == DateTime.Today) + " ainda hoje", false),
            Compact(finishedToday.Length + " encerrados hoje", false),
        });
        foreach (Control metricBadge in filters.Controls) { metricBadge.TabStop = false; metricBadge.Cursor = Cursors.Default; }
        view.Controls.Add(filters);
        var tournaments = new FlowLayoutPanel { Height = 37, WrapContents = false, AutoScroll = true, Margin = new Padding(0, 0, 0, 8) };
        foreach (string tournament in new[] { "" }.Concat(liveBoard.Select(row => Cell(row, "tournament")).Where(name => name != "–").Distinct()))
        {
            string display = tournament.Length > 27 ? tournament.Substring(0, 26) + "…" : tournament;
            Button chip = Compact(tournament == "" ? "Todos" : display, selectedTournament == tournament);
            chip.Click += delegate { selectedTournament = tournament; RenderLiveBoard(area); };
            tournaments.Controls.Add(chip);
        }
        view.Controls.Add(tournaments);

        Func<Row, bool> matches = row =>
            (selectedTournament.Length == 0 || Cell(row, "tournament") == selectedTournament) &&
            (Ranked(Cell(row, "team1")) + " " + Ranked(Cell(row, "team2")) + " " + Cell(row, "tournament"))
                .IndexOf(boardQuery, StringComparison.CurrentCultureIgnoreCase) >= 0;
        Row[] liveRows = live.Where(matches).ToArray();
        Row[] pending = upcoming.Where(matches).Take(30).ToArray();
        TableLayoutPanel columns = CreateLayout(2, 1);
        columns.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 72));
        columns.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 28));
        columns.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        columns.Dock = DockStyle.None;
        columns.Margin = new Padding(0);
        columns.Height = Math.Max(432, 126 + (liveRows.Length + 1) / 2 * 94 + (pending.Length + 1) / 2 * 62);
        var left = Flow(true);
        left.Margin = new Padding(0, 0, 12, 0);
        var right = Flow(true);
        columns.Controls.Add(left, 0, 0);
        columns.Controls.Add(right, 1, 0);
        view.Controls.Add(columns);
        AddBoardHeading(left, "●  Ao vivo agora", Accent);
        if (liveRows.Length == 0) AddBoardHeading(left, "Nenhuma partida ao vivo nesta seleção", Muted);
        else AddMatchCards(left, area, liveRows, true);
        AddBoardHeading(left, "A seguir", Muted);
        if (pending.Length == 0) AddBoardHeading(left, "Nenhuma partida agendada nesta seleção", Muted);
        else AddMatchCards(left, area, pending, false);

        Row featured = pending.FirstOrDefault(row => currentRanks.ContainsKey(Cell(row, "team1")) &&
            currentRanks.ContainsKey(Cell(row, "team2"))) ?? pending.FirstOrDefault();
        if (featured != null)
        {
            var feature = BoardCard(right, 118, Active, Color.FromArgb(106, 25, 45));
            AddBoardHeading(feature, "PRÓXIMO JOGO", Accent);
            feature.Controls.Add(Caption(Ranked(Cell(featured, "team1")) + "  ×  " + Ranked(Cell(featured, "team2")), strong, Ink));
            feature.Controls.Add(Caption(Schedule(featured), small, Muted));
            Button open = Compact("Ver partida", true);
            open.Click += delegate { OpenMatch(area, featured); };
            feature.Controls.Add(open);
        }
        var results = BoardCard(right, 259, Card, CardBorder);
        AddBoardHeading(results, "✓  RESULTADOS RECENTES", Green);
        foreach (Row row in recentResults.Take(6))
        {
            string result = FormatValue(row, "a.name") + "  ×  " + FormatValue(row, "b.name")
                + "    " + Cell(row, "team1_score") + "–" + Cell(row, "team2_score");
            Label line = Caption(result, small, Ink);
            line.AutoSize = false;
            line.AutoEllipsis = true;
            line.Size = new Size(200, 27);
            results.SizeChanged += delegate { line.Width = Math.Max(20, results.ClientSize.Width - 27); };
            results.Controls.Add(line);
        }
        if (recentResults.Length == 0) results.Controls.Add(Caption("Nenhum resultado disponível", small, Muted));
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
            pair.Height = live ? 92 : 62;
            pair.Margin = new Padding(0);
            for (int column = 0; column < 2 && i + column < rows.Length; column++)
            {
                Row match = rows[i + column];
                string title = Ranked(Cell(match, "team1")) + "  ×  " + Ranked(Cell(match, "team2"));
                string detail = live ? "● AO VIVO   " + RoundScore(match) : Schedule(match) + "   ·   " + Cell(match, "tournament");
                Button button = new MatchTile { Text = title, Detail = detail, Live = live, Cursor = Cursors.Hand };
                button.AutoSize = false;
                button.AutoEllipsis = true;
                button.TextAlign = ContentAlignment.MiddleLeft;
                button.Height = pair.Height - 8;
                button.Margin = new Padding(0, 0, 6, 0);
                button.AccessibleName = title + (live ? " ao vivo" : " agendada");
                button.Click += delegate { OpenMatch(area, match); };
                pair.Controls.Add(button);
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
                "team2_odds", Ranked(Cell(match, "team2")), "provider", "Fonte via Cito", "market_status", "Estado", "source_at", "Cotação");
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

    private sealed class MatchTile : Button
    {
        internal string Detail;
        internal bool Live;
        protected override void OnPaint(PaintEventArgs e)
        {
            Color fill = Live ? Active : Card;
            if (ClientRectangle.Contains(PointToClient(Cursor.Position))) fill = Raised;
            e.Graphics.Clear(Canvas);
            e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var edge = Rounded(bounds, 12))
            using (var brush = new SolidBrush(fill))
            using (var pen = new Pen(Live ? Color.FromArgb(112, 25, 48) : CardBorder))
            {
                e.Graphics.FillPath(brush, edge);
                e.Graphics.DrawPath(pen, edge);
            }
            TextFormatFlags flags = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
            TextRenderer.DrawText(e.Graphics, Text, Font, new Rectangle(12, Height / 2 - 23, Width - 24, 24), Ink, flags);
            TextRenderer.DrawText(e.Graphics, Detail, Font, new Rectangle(12, Height / 2, Width - 24, 21), Live ? Accent : Muted, flags);
            if (Focused && ShowFocusCues) ControlPaint.DrawFocusRectangle(e.Graphics, Rectangle.Inflate(bounds, -5, -5));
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
