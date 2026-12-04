using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

// Lobby do Ao vivo: faixa de indicadores (com o Bot 7x), partidas em andamento em grade responsiva,
// encerradas do dia e agenda rolável agrupada por dia. Tudo desenhado à mão para abrir sem piscar.
internal sealed partial class SevenXWindow
{
    private readonly Font lobbyHeading = SiteFonts.Strong(12.5F);
    private readonly Font statValue = SiteFonts.Strong(17F);

    private void BuildLobby(Panel area)
    {
        liveTiles.Clear();
        Row[] live = liveBoard.Where(row => Cell(row, "status") == "live").ToArray();
        Row[] upcoming = liveBoard.Where(row => Cell(row, "status") == "upcoming")
            .OrderBy(row => BoardDate(row, "scheduled_at")).ToArray();
        Row[] finishedToday = recentResults.Where(row => BoardDate(row, "scheduled_at").Date == DateTime.Today).ToArray();
        var leagues = new[] { "" }.Concat(liveBoard.Select(row => Cell(row, "tournament")).Where(name => name != "–")
            .Distinct().OrderBy(name => name, StringComparer.CurrentCultureIgnoreCase)).ToArray();
        string currentLeague = leagues.Contains(selectedTournament) ? selectedTournament : "";
        Func<Row, bool> matches = row =>
            (currentLeague.Length == 0 || Cell(row, "tournament") == currentLeague) &&
            (Ranked(Cell(row, "team1")) + " " + Ranked(Cell(row, "team2")) + " " + Cell(row, "tournament"))
                .IndexOf(boardQuery, StringComparison.CurrentCultureIgnoreCase) >= 0;
        Row[] liveRows = live.Where(matches).ToArray();
        Row[] pending = upcoming.Where(matches).ToArray();
        Row[] results = (finishedToday.Length > 0 ? finishedToday : recentResults).Where(row => boardQuery.Length == 0 ||
            (FormatValue(row, "a.name") + " " + FormatValue(row, "b.name"))
                .IndexOf(boardQuery, StringComparison.CurrentCultureIgnoreCase) >= 0).Take(9).ToArray();

        var view = CreateLayout(1, 2);
        view.RowStyles.Add(new RowStyle(SizeType.Absolute, 98));
        view.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

        var stats = CreateLayout(3, 1);
        for (int i = 0; i < 3; i++) stats.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 33.34F));
        stats.Margin = new Padding(0, 0, 0, 12);
        int laterToday = upcoming.Count(row => BoardDate(row, "scheduled_at").Date == DateTime.Today);
        stats.Controls.Add(Stat("AO VIVO", live.Length.ToString(PtBr),
            live.Length == 1 ? "partida rolando agora" : live.Length > 1 ? "partidas rolando agora" : "nenhuma partida agora",
            live.Length > 0 ? Glow : Muted, live.Length > 0), 0, 0);
        stats.Controls.Add(Stat("AINDA HOJE", laterToday.ToString(PtBr),
            upcoming.Length + " na agenda no total", Amber, false), 1, 0);
        stats.Controls.Add(Stat("ENCERRADAS HOJE", finishedToday.Length.ToString(PtBr), "resultados confirmados", Cyan, false), 2, 0);
        view.Controls.Add(stats, 0, 0);

        var columns = CreateLayout(2, 1);
        columns.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 64));
        columns.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 36));
        columns.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        view.Controls.Add(columns, 0, 1);

        var left = Flow(true);
        left.AutoScroll = true;
        left.Margin = new Padding(0, 0, 14, 0);
        columns.Controls.Add(left, 0, 0);

        Button choose = LeagueFilter(area, leagues, currentLeague);
        AddLobbySection(left, "Em andamento", liveRows.Length > 0 ? "●  " + liveRows.Length : "", Glow, choose);
        if (liveRows.Length > 0)
        {
            var tiles = new List<Control>();
            foreach (Row match in liveRows)
            {
                string id = Cell(match, "id");
                string label = Ranked(Cell(match, "team1")) + "  ×  " + Ranked(Cell(match, "team2"));
                var tile = new MatchTile { Text = label, Detail = Cell(match, "tournament"), Live = true, Cursor = Cursors.Hand,
                    Font = strong, NameA = Ranked(Cell(match, "team1")), NameB = Ranked(Cell(match, "team2")), Height = 95,
                    AccessibleName = label + " ao vivo" };
                tile.UpdateScore(match);
                tile.Click += delegate { OpenMatch(area, liveBoard.FirstOrDefault(row => Cell(row, "id") == id) ?? match); };
                liveTiles[id] = tile;
                tiles.Add(tile);
                LoadTileLogos(tile, Cell(match, "logo1"), Cell(match, "logo2"));
            }
            AddTileGrid(left, tiles, 95, 250);
        }
        else AddNoLive(left, area, pending, currentLeague.Length > 0 || boardQuery.Length > 0);

        AddLobbySection(left, finishedToday.Length > 0 ? "Encerradas hoje" : "Resultados recentes", "", Muted, null);
        if (results.Length == 0) AddSized(left, Caption("Nenhum resultado disponível ainda.", small, Muted));
        else
        {
            var tiles = new List<Control>();
            foreach (Row row in results)
            {
                string nameA = FormatValue(row, "a.name"), nameB = FormatValue(row, "b.name");
                string scoreA = Cell(row, "team1_score"), scoreB = Cell(row, "team2_score");
                var tile = new MatchTile { Text = nameA + " " + scoreA + " a " + scoreB + " " + nameB,
                    NameA = nameA, NameB = nameB, Font = strong, Height = 61, TabStop = false };
                tile.SetFinalScore(scoreA, scoreB);
                tiles.Add(tile);
                LoadTileLogos(tile, Cell(row, "logo1"), Cell(row, "logo2"));
            }
            AddTileGrid(left, tiles, 61, 230);
        }

        var agendaFrame = new RoundPanel(14) { Dock = DockStyle.Fill, Surface = Card, Outline = CardBorder,
            Padding = new Padding(14, 12, 4, 10), Margin = new Padding(0, 0, 0, 8) };
        var agendaLayout = CreateLayout(1, 2);
        agendaLayout.BackColor = Card;
        agendaLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 34));
        agendaLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var agendaTitle = Flow(false);
        agendaTitle.Controls.Add(Caption("Agenda", lobbyHeading, Ink));
        Label agendaCount = Caption(pending.Length == 0 ? "" : pending.Length + (pending.Length == 1 ? " partida" : " partidas"), small, Muted);
        agendaCount.Margin = new Padding(8, 4, 0, 0);
        agendaTitle.Controls.Add(agendaCount);
        agendaLayout.Controls.Add(agendaTitle, 0, 0);
        var agenda = Flow(true);
        agenda.AutoScroll = true;
        agenda.BackColor = Card;
        agendaLayout.Controls.Add(agenda, 0, 1);
        agendaFrame.Controls.Add(agendaLayout);
        columns.Controls.Add(agendaFrame, 1, 0);
        if (pending.Length == 0)
            AddSized(agenda, Caption(currentLeague.Length > 0 || boardQuery.Length > 0
                ? "Nenhuma partida agendada neste filtro." : "Nenhuma partida agendada.", small, Muted));
        DateTime day = DateTime.MinValue;
        foreach (Row row in pending.Take(80))
        {
            DateTimeOffset start = BoardDate(row, "scheduled_at");
            DateTime date = start == DateTimeOffset.MinValue ? DateTime.MaxValue : start.Date;
            if (date != day)
            {
                day = date;
                Label header = Caption(DayName(start), mono, Muted);
                AddSized(agenda, header);
                header.Margin = new Padding(2, agenda.Controls.Count > 1 ? 10 : 2, 0, 6);
            }
            var tile = new MatchTile { Text = Ranked(Cell(row, "team1")) + "  ×  " + Ranked(Cell(row, "team2")),
                NameA = Ranked(Cell(row, "team1")), NameB = Ranked(Cell(row, "team2")),
                Detail = Cell(row, "tournament"), Kickoff = start, Font = small, Cursor = Cursors.Hand, Height = 50 };
            tile.AccessibleName = tile.Text + " · " + Schedule(row);
            Row selected = row;
            tile.Click += delegate { OpenMatch(area, selected); };
            AddSized(agenda, tile);
            tile.Margin = new Padding(0, 0, 0, 6);
            LoadTileLogos(tile, Cell(row, "logo1"), Cell(row, "logo2"));
        }
        area.Controls.Add(view);
    }

    private StatTile Stat(string label, string value, string note, Color tone, bool pulse)
    {
        return new StatTile { Label = label, Value = value, Note = note, Tone = tone, Pulse = pulse, Dock = DockStyle.Fill,
            LabelFont = tag, ValueFont = statValue, NoteFont = small, Margin = new Padding(0, 0, 10, 0),
            AccessibleName = label + ": " + value + ", " + note };
    }

    // Lucro do Bot 7x no dia (meia-noite de Brasília), lido do mesmo cache da aba Resultados.
    private string[] BotToday()
    {
        Row[] rows;
        if (!pageCache.TryGetValue(CacheKey(Pages.BotDaily, 0), out rows)) return new[] { "…", "carregando palpites", "" };
        var midnight = new DateTimeOffset(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(-3)).Date, TimeSpan.FromHours(-3));
        Row[] settled = rows.Where(row => BoardDate(row, "closed_at") >= midnight).ToArray();
        int open = rows.Count(row => Cell(row, "state") == "open");
        if (settled.Length == 0 && open == 0) return new[] { "–", "sem palpites hoje", "" };
        double profit = settled.Sum(row => BotNumber(row, "profit"));
        int wins = settled.Count(row => Cell(row, "state") == "win");
        int decided = settled.Count(row => Cell(row, "state") == "win" || Cell(row, "state") == "loss");
        string note = (decided > 0 ? wins + "/" + decided + " acertos" : settled.Length + (settled.Length == 1 ? " encerrado" : " encerrados")) + "  ·  " + open + " em jogo";
        if (settled.Length == 0) return new[] { open.ToString(PtBr), open == 1 ? "palpite em jogo" : "palpites em jogo", "" };
        return new[] { profit.ToString("+0.00;-0.00;0.00", PtBr) + " USD", note, profit > 0 ? "+" : profit < 0 ? "-" : "" };
    }

    private Button LeagueFilter(Panel area, string[] leagues, string currentLeague)
    {
        string text = currentLeague.Length == 0 ? "Todos os campeonatos" : currentLeague;
        if (text.Length > 28) text = text.Substring(0, 27) + "…";
        Button choose = Compact(text + "   ▾", currentLeague.Length > 0);
        choose.AccessibleName = "Filtrar por campeonato";
        choose.Margin = new Padding(0, 2, 0, 0);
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
                BeginInvoke(new Action(() => { if (!area.IsDisposed) RenderLiveBoard(area); }));
            };
            menu.Items.Add(item);
        }
        choose.Disposed += delegate { menu.Dispose(); };
        choose.Click += delegate { menu.Show(choose, new Point(0, choose.Height)); };
        return choose;
    }

    private void AddLobbySection(FlowLayoutPanel parent, string name, string note, Color tone, Control trailing)
    {
        var row = CreateLayout(2, 1);
        row.Dock = DockStyle.None;
        row.Height = 38;
        row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        row.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        var title = Flow(false);
        title.Controls.Add(Caption(name, lobbyHeading, Ink));
        if (note.Length > 0)
        {
            Label meta = Caption(note, small, tone);
            meta.Margin = new Padding(9, 4, 0, 0);
            title.Controls.Add(meta);
        }
        row.Controls.Add(title, 0, 0);
        if (trailing != null) row.Controls.Add(trailing, 1, 0);
        AddSized(parent, row);
        row.Margin = new Padding(0, parent.Controls.Count > 1 ? 8 : 0, 0, 4);
    }

    private void AddTileGrid(FlowLayoutPanel parent, List<Control> tiles, int tileHeight, int minWidth)
    {
        var grid = new FlowLayoutPanel { WrapContents = true, FlowDirection = FlowDirection.LeftToRight,
            Margin = new Padding(0, 0, 0, 6), Padding = new Padding(0) };
        foreach (Control tile in tiles) tile.Margin = new Padding(0, 0, 10, 10);
        grid.Controls.AddRange(tiles.ToArray());
        EventHandler fit = delegate
        {
            if (grid.IsDisposed) return;
            int width = Math.Max(120, parent.ClientSize.Width - parent.Padding.Horizontal - 22);
            int count = Math.Max(1, Math.Min(3, (width + 10) / (minWidth + 10)));
            int tile = Math.Max(60, (width + 10) / count - 10);
            grid.SuspendLayout();
            grid.Width = width + 10;
            foreach (Control child in grid.Controls) { child.Width = tile; child.Height = tileHeight; }
            grid.Height = (grid.Controls.Count + count - 1) / count * (tileHeight + 10);
            grid.ResumeLayout();
        };
        parent.SizeChanged += fit;
        grid.Disposed += delegate { parent.SizeChanged -= fit; };
        parent.Controls.Add(grid);
        fit(null, EventArgs.Empty);
    }

    private void AddNoLive(FlowLayoutPanel parent, Panel area, Row[] pending, bool filtered)
    {
        DateTimeOffset now = DateTimeOffset.Now;
        Row next = pending.FirstOrDefault(row => BoardDate(row, "scheduled_at") > now.AddMinutes(-30)) ?? pending.FirstOrDefault();
        var card = new RoundPanel(14) { Height = next == null ? 86 : 132, Surface = Card, Outline = CardBorder,
            Padding = new Padding(18, 15, 18, 12) };
        var stack = Flow(true);
        stack.BackColor = Card;
        stack.Controls.Add(Caption(filtered ? "Nenhuma partida ao vivo neste filtro" : "Nenhuma partida ao vivo agora", strong, Ink));
        Label detail = Caption(next == null ? "Assim que uma partida começar ela aparece aqui sozinha."
            : "Próxima:  " + Ranked(Cell(next, "team1")) + "  ×  " + Ranked(Cell(next, "team2")) + "   ·   "
              + Cell(next, "tournament") + "   ·   " + Countdown(BoardDate(next, "scheduled_at"), now), small, Muted);
        detail.Margin = new Padding(0, 6, 0, 0);
        stack.Controls.Add(detail);
        if (next != null)
        {
            Button open = Compact("Abrir próxima partida  ›", true);
            open.Margin = new Padding(0, 14, 0, 0);
            open.Click += delegate { OpenMatch(area, next); };
            stack.Controls.Add(open);
        }
        card.Controls.Add(stack);
        AddSized(parent, card);
        card.Margin = new Padding(0, 0, 0, 12);
    }

    private static string Countdown(DateTimeOffset start, DateTimeOffset now)
    {
        if (start == DateTimeOffset.MinValue) return "horário a confirmar";
        TimeSpan wait = start - now;
        string clock = start.Date == now.Date ? "hoje, " + start.ToString("HH:mm", PtBr) : start.ToString("dd/MM, HH:mm", PtBr);
        if (wait <= TimeSpan.FromMinutes(1)) return clock + " (começando)";
        if (wait < TimeSpan.FromHours(1)) return clock + " (em " + (int)wait.TotalMinutes + " min)";
        if (wait < TimeSpan.FromHours(24)) return clock + " (em " + (int)wait.TotalHours + "h" + wait.Minutes.ToString("00", PtBr) + ")";
        return clock;
    }

    private static string DayName(DateTimeOffset start)
    {
        if (start == DateTimeOffset.MinValue) return "A CONFIRMAR";
        if (start.Date == DateTime.Today) return "HOJE · " + start.ToString("dd/MM", PtBr);
        if (start.Date == DateTime.Today.AddDays(1)) return "AMANHÃ · " + start.ToString("dd/MM", PtBr);
        return start.ToString("dddd · dd/MM", PtBr).ToUpper(PtBr);
    }

    private sealed class StatTile : Control
    {
        internal string Label = "", Value = "", Note = "";
        internal Color Tone;
        internal bool Pulse;
        internal Font LabelFont, ValueFont, NoteFont;
        private bool hover;

        internal StatTile()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            BackColor = Canvas;
        }

        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); if (Cursor == Cursors.Hand) { hover = true; Invalidate(); } }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); if (hover) { hover = false; Invalidate(); } }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Canvas);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var box = new Rectangle(0, 0, Width - 1, Height - 1);
            if (box.Width < 10 || box.Height < 10) return;
            using (GraphicsPath shape = Rounded(box, 14))
            {
                using (var fill = new SolidBrush(hover ? Raised : Card)) g.FillPath(fill, shape);
                using (var pen = new Pen(CardBorder)) g.DrawPath(pen, shape);
            }
            using (var dot = new SolidBrush(Tone)) g.FillEllipse(dot, 16, 17, 7, 7);
            if (Pulse)
                using (var halo = new Pen(Color.FromArgb(90, Tone), 2F)) g.DrawEllipse(halo, 13, 14, 13, 13);
            const TextFormatFlags flags = TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding;
            TextRenderer.DrawText(g, Label, LabelFont, new Rectangle(31, 14, Width - 44, 16), Muted, flags);
            TextRenderer.DrawText(g, Value, ValueFont, new Rectangle(15, 33, Width - 28, 28), Ink, flags);
            TextRenderer.DrawText(g, Note, NoteFont, new Rectangle(16, Height - 25, Width - 28, 18), Muted, flags);
        }
    }
}
