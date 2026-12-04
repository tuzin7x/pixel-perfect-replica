using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

// Fixers · Ao vivo: quadro de integridade calculado na VPS a cada 90 s (job "integrity").
// Três colunas: partidas com o índice de fix, leitura do 7x da partida escolhida e quem está comprando.
internal sealed partial class SevenXWindow
{
    private string fixSelected = "", fixFilter = "all";
    private readonly Dictionary<string, Row> fixDecisions = new Dictionary<string, Row>();
    private readonly Font fixTitle = SiteFonts.Strong(15F);
    private readonly Font fixScoreFont = SiteFonts.Strong(26F);

    private void RenderFixLive(Panel area, Row[] rows)
    {
        Row[] open = rows.Where(row => Cell(row, "status") != "finished").OrderByDescending(FixPoints)
            .ThenByDescending(row => BotNumber(row, "totalUsd")).ToArray();
        Row[] ended = rows.Where(row => Cell(row, "status") == "finished").OrderByDescending(row => BotNumber(row, "kickoffMs")).ToArray();
        Row[] ordered = open.Concat(ended).ToArray();
        Func<Row, bool> visible = row => fixFilter == "live" ? Cell(row, "status") == "live"
            : fixFilter == "alert" ? FixLevel(row) != "normal" : true;
        Row[] shown = ordered.Where(visible).ToArray();
        if (!shown.Any(row => Cell(row, "matchId") == fixSelected))
            fixSelected = shown.Length > 0 ? Cell(shown[0], "matchId") : "";

        var view = CreateLayout(3, 1);
        view.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 29));
        view.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 43));
        view.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 28));
        view.RowStyles.Add(new RowStyle(SizeType.Percent, 100));

        // Coluna 1: partidas.
        var listFrame = FixColumn();
        var listLayout = CreateLayout(1, 3);
        listLayout.BackColor = Card;
        listLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 30));
        listLayout.RowStyles.Add(new RowStyle(SizeType.Absolute, 40));
        listLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var head = Flow(false);
        head.BackColor = Card;
        head.Controls.Add(Caption("Partidas", lobbyHeading, Ink));
        long computed = rows.Length == 0 ? 0 : (long)BotNumber(rows[0], "computedAt");
        Label age = Caption(computed == 0 ? "" : "atualizado " + Ago(computed), small, Muted);
        age.Margin = new Padding(8, 4, 0, 0);
        head.Controls.Add(age);
        listLayout.Controls.Add(head, 0, 0);
        var filters = Flow(false);
        filters.BackColor = Card;
        int liveCount = rows.Count(row => Cell(row, "status") == "live"), alertCount = rows.Count(row => FixLevel(row) != "normal");
        foreach (var option in new[] { new[] { "all", "Todas " + rows.Length }, new[] { "live", "Ao vivo " + liveCount },
                     new[] { "alert", "Alerta " + alertCount } })
        {
            string key = option[0];
            Button chip = Compact(option[1], fixFilter == key);
            chip.Margin = new Padding(0, 4, 4, 0);
            chip.Click += delegate { fixFilter = key; RenderFixAgain(area, rows); };
            filters.Controls.Add(chip);
        }
        listLayout.Controls.Add(filters, 0, 1);
        var list = Flow(true);
        list.AutoScroll = true;
        list.BackColor = Card;
        listLayout.Controls.Add(list, 0, 2);
        listFrame.Controls.Add(listLayout);
        view.Controls.Add(listFrame, 0, 0);

        // Colunas 2 e 3: leitura e carteiras da partida escolhida.
        var detailFrame = FixColumn();
        var detail = Flow(true);
        detail.AutoScroll = true;
        detail.BackColor = Card;
        detailFrame.Controls.Add(detail);
        view.Controls.Add(detailFrame, 1, 0);
        var sideFrame = FixColumn();
        sideFrame.Margin = new Padding(0, 0, 0, 8);
        var side = Flow(true);
        side.AutoScroll = true;
        side.BackColor = Card;
        sideFrame.Controls.Add(side);
        view.Controls.Add(sideFrame, 2, 0);

        if (rows.Length == 0)
            AddSized(list, Caption("O 7x ainda não publicou o quadro. Ele é recalculado a cada 90 segundos.", small, Muted));
        else if (shown.Length == 0)
            AddSized(list, Caption(fixFilter == "live" ? "Nenhuma partida ao vivo agora." : "Nenhuma partida em alerta agora.", small, Muted));
        bool endedHeader = false;
        var cards = new List<FixRow>();
        foreach (Row row in shown)
        {
            if (Cell(row, "status") == "finished" && !endedHeader)
            {
                endedHeader = true;
                Label header = Caption("ENCERRADAS", mono, Muted);
                AddSized(list, header);
                header.Margin = new Padding(2, list.Controls.Count > 0 ? 10 : 2, 0, 6);
            }
            var card = new FixRow(row, FixPoints(row), FixLevel(row), strong, small, tag)
                { Selected = Cell(row, "matchId") == fixSelected, Cursor = Cursors.Hand, Height = 84 };
            card.AccessibleName = Cell(row, "teamA") + " contra " + Cell(row, "teamB") + ", índice " + FixPoints(row);
            Row picked = row;
            card.Click += delegate
            {
                fixSelected = Cell(picked, "matchId");
                foreach (FixRow other in cards) { other.Selected = other == card; other.Invalidate(); }
                ShowFixDetail(area, detail, side, picked);
            };
            cards.Add(card);
            AddSized(list, card);
            card.Margin = new Padding(0, 0, 0, 8);
        }
        area.Controls.Add(view);
        Row chosen = shown.FirstOrDefault(row => Cell(row, "matchId") == fixSelected);
        if (chosen != null) ShowFixDetail(area, detail, side, chosen);
        else AddSized(detail, Caption("Escolha uma partida na lista.", small, Muted));
        KeepFixFresh(area, view);
    }

    private RoundPanel FixColumn()
    {
        return new RoundPanel(14) { Dock = DockStyle.Fill, Surface = Card, Outline = CardBorder,
            Padding = new Padding(14, 12, 4, 10), Margin = new Padding(0, 0, 12, 8) };
    }

    private void RenderFixAgain(Panel area, Row[] rows)
    {
        if (area.IsDisposed) return;
        RedrawTogether(area, delegate
        {
            foreach (Control old in area.Controls.Cast<Control>().ToArray()) old.Dispose();
            RenderFixLive(area, rows);
        });
    }

    // Enquanto a aba estiver aberta, relê o quadro a cada 30 s; só redesenha se o 7x publicou algo novo.
    private void KeepFixFresh(Panel area, Control view)
    {
        var timer = new Timer { Interval = 30000 };
        timer.Tick += async delegate
        {
            if (view.IsDisposed || area.IsDisposed || active != Fixers || current != Pages.BotFix || api == null) return;
            SevenXApi session = api;
            int version = requestVersion;
            try
            {
                Row[] fresh = await ReadPage(session, Pages.BotFix, 0);
                fixDecisions.Remove(fixSelected);
                if (!view.IsDisposed && version == requestVersion && session == api)
                    RenderRecords(Fixers, Pages.BotFix, area, session, version, 0, fresh);
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { }
        };
        view.Disposed += delegate { timer.Stop(); timer.Dispose(); };
        timer.Start();
    }

    private async void ShowFixDetail(Panel area, FlowLayoutPanel detail, FlowLayoutPanel side, Row row)
    {
        string id = Cell(row, "matchId");
        Row decision;
        bool cached = fixDecisions.TryGetValue(id, out decision);
        PaintFixDetail(area, detail, side, row, decision, !cached);
        if (cached || api == null) return;
        SevenXApi session = api;
        try
        {
            Row[] read = await session.Read("rpc/sevenx_integrity_decision?p_match=" + Uri.EscapeDataString(id));
            decision = read.Length > 0 ? read[0] : new Row();
            fixDecisions[id] = decision;
            if (fixDecisions.Count > 40) fixDecisions.Remove(fixDecisions.Keys.First());
        }
        catch (HttpRequestException) { decision = new Row(); }
        catch (TaskCanceledException) { decision = new Row(); }
        catch (InvalidOperationException) { decision = new Row(); }
        if (detail.IsDisposed || side.IsDisposed || fixSelected != id) return;
        PaintFixDetail(area, detail, side, row, decision, false);
    }

    private void PaintFixDetail(Panel area, FlowLayoutPanel detail, FlowLayoutPanel side, Row row, Row decision, bool loading)
    {
        RedrawTogether(detail.Parent ?? detail, delegate
        {
            foreach (Control old in detail.Controls.Cast<Control>().ToArray()) old.Dispose();
            foreach (Control old in side.Controls.Cast<Control>().ToArray()) old.Dispose();
            detail.AutoScrollPosition = new Point(0, 0);
            string teamA = Cell(row, "teamA"), teamB = Cell(row, "teamB");
            Row fix = Obj(row, "fix");

            var hero = new FixHero { TeamA = teamA, TeamB = teamB, Points = FixPoints(row), Level = FixLevel(row),
                Side = FixSideName(row, Cell(fix, "side")), Meta = FixMeta(row), Height = 120,
                NameFont = fixTitle, ScoreFont = fixScoreFont, SmallFont = small, TagFont = tag };
            AddSized(detail, hero);
            LoadHeroLogos(hero, Cell(row, "logo1"), Cell(row, "logo2"));
            Row room = liveBoard.FirstOrDefault(match => Cell(match, "id") == Cell(row, "matchId"));
            if (room != null)
            {
                Button enter = Compact(Cell(row, "status") == "live" ? "Entrar na sala ao vivo  ›" : "Abrir partida  ›", true);
                enter.Click += delegate { OpenMatch(area, room); };
                enter.Margin = new Padding(0, 0, 0, 12);
                detail.Controls.Add(enter);
            }

            FixHeading(detail, "Resumo do 7x", "");
            Row[] reasons = Children(fix, "reasons");
            if (reasons.Length == 0)
                FixText(detail, "Nenhum sinal somou pontos nesta partida: o dinheiro está dentro do normal para o nível.", Muted);
            foreach (Row reason in reasons)
                AddSized(detail, new FixReason { Points = (int)BotNumber(reason, "points"), Kind = FixEvidence(Cell(reason, "evidence")),
                    Text = Cell(reason, "text"), Font = small, TagFont = tag });

            FixHeading(detail, "Dinheiro por mercado", Money(BotNumber(row, "totalUsd")) + " no total");
            Row directional = Obj(row, "directional");
            var bars = new List<string[]>();
            Row d = decision ?? new Row();
            Row[] byMarket = Children(d, "byMarket");
            if (byMarket.Length == 0)
                bars.Add(new[] { "Partida inteira", Num(directional, "A"), Num(directional, "B") });
            foreach (Row market in byMarket.Take(8)) bars.Add(new[] { Cell(market, "label"), Num(market, "A"), Num(market, "B") });
            Row last15 = Obj(d, "last15");
            if (last15.Count > 0) bars.Add(new[] { "Últimos 15 min", Num(last15, "A"), Num(last15, "B") });
            foreach (string[] bar in bars)
                AddSized(detail, new SplitBar { Label = bar[0], A = Parse(bar[1]), B = Parse(bar[2]), NameA = teamA, NameB = teamB,
                    Height = 46, Font = small, TagFont = tag });
            string prices = FixPrices(d, teamA);
            if (prices.Length > 0) FixText(detail, prices, Muted);

            Row[] steps = Children(d, "steps");
            if (steps.Length > 0)
            {
                FixHeading(detail, "Como o 7x pensou", "");
                foreach (Row step in steps)
                    AddSized(detail, new FixStep { Number = Cell(step, "n"), Title = Cell(step, "title"), Verdict = Cell(step, "verdict"),
                        Text = Cell(step, "text"), Font = small, TitleFont = strong, TagFont = tag });
            }
            Row[] signals = Children(d, "signals");
            if (signals.Length > 0)
            {
                FixHeading(detail, "Sinais do índice", "índice " + Cell(row, "score") + " · " + Verdict(Cell(row, "verdict")));
                foreach (Row signal in signals)
                    AddSized(detail, new FixReason { Points = 0, Up = Cell(signal, "up") == "True", Kind = Cell(signal, "label"),
                        Text = Cell(signal, "interpretation"), Font = small, TagFont = tag });
            }
            if (loading) FixText(detail, "Carregando a leitura completa do 7x…", Muted);

            // Coluna 3.
            Row counts = Obj(d, "sideCounts");
            FixHeading(side, "Comprando agora", counts.Count == 0 ? "" :
                Num(counts, "A") + " em " + Short(teamA) + " · " + Num(counts, "B") + " em " + Short(teamB));
            Row[] events = Children(d, "lastEvents");
            if (events.Length == 0) FixText(side, loading ? "Carregando…" : "Sem movimento registrado ainda.", Muted);
            foreach (Row ev in events)
            {
                string kind = Cell(ev, "kind");
                AddSized(side, new WalletLine { Who = WalletName(ev), Side = Cell(ev, "side"), Usd = BotNumber(ev, "usd"),
                    Note = kind + " · " + Cell(ev, "market") + " · " + Ago((long)BotNumber(ev, "ts")),
                    Flag = Cell(ev, "suspicious") == "True", Exit = kind == "saiu", Font = small, TagFont = tag, Height = 48 });
            }
            Row[] elite = Children(d, "eliteWallets");
            if (elite.Length > 0)
            {
                FixHeading(side, "Carteiras elite", elite.Length.ToString(PtBr));
                foreach (Row wallet in elite)
                    AddSized(side, new WalletLine { Who = WalletName(wallet), Side = Cell(wallet, "holding"), Usd = BotNumber(wallet, "usd"),
                        Note = "elite · segura " + SideName(Cell(wallet, "holding"), teamA, teamB), Elite = true,
                        Font = small, TagFont = tag, Height = 48 });
            }
            Row[] top = Children(d, "topWallets");
            FixHeading(side, "Maiores carteiras", Cell(d, "walletCount") == "–" ? Cell(row, "wallets") + " no jogo"
                : Cell(d, "walletCount") + " no jogo · " + Cell(d, "suspiciousCount") + " suspeitas");
            if (top.Length == 0) FixText(side, loading ? "Carregando…" : "Sem carteiras com posição.", Muted);
            foreach (Row wallet in top)
                AddSized(side, new WalletLine { Who = WalletName(wallet), Side = Cell(wallet, "holding"), Usd = BotNumber(wallet, "usd"),
                    Note = WalletTags(wallet, teamA, teamB), Flag = Cell(wallet, "suspicious") == "True",
                    Font = small, TagFont = tag, Height = 48 });
        });
    }

    private async void LoadHeroLogos(FixHero hero, string first, string second)
    {
        Image[] images = await Task.WhenAll(TeamImage(first), TeamImage(second));
        if (hero.IsDisposed) return;
        hero.LogoA = images[0];
        hero.LogoB = images[1];
        hero.Invalidate();
    }

    private void FixHeading(FlowLayoutPanel parent, string name, string note)
    {
        var row = new FixTitle { Text = name, Note = note, Font = lobbyHeading, TagFont = tag, Height = note.Length > 0 ? 44 : 28 };
        AddSized(parent, row);
        row.Margin = new Padding(0, parent.Controls.Count > 1 ? 10 : 0, 0, 4);
    }

    private void FixText(FlowLayoutPanel parent, string text, Color color)
    {
        var label = new WrapText { Text = text, Font = small, ForeColor = color, BackColor = Card };
        AddSized(parent, label);
        label.Margin = new Padding(0, 0, 0, 8);
    }

    private static Row Obj(Row row, string key)
    {
        object value;
        return row != null && row.TryGetValue(key, out value) && value is Row ? (Row)value : new Row();
    }

    private static int FixPoints(Row row)
    {
        Row fix = Obj(row, "fix");
        return (int)Math.Round(fix.Count > 0 ? BotNumber(fix, "score") : BotNumber(row, "score"));
    }

    private static string FixLevel(Row row)
    {
        string level = Cell(Obj(row, "fix"), "level");
        return level == "–" ? "normal" : level;
    }

    private static string FixSideName(Row row, string side)
    {
        return side == "A" ? Cell(row, "teamA") : side == "B" ? Cell(row, "teamB") : "";
    }

    private static string FixMeta(Row row)
    {
        string status = Cell(row, "status");
        var start = DateTimeOffset.FromUnixTimeMilliseconds((long)BotNumber(row, "kickoffMs")).ToLocalTime();
        string when = status == "live" ? "AO VIVO" : status == "finished" ? "ENCERRADA · " + start.ToString("dd/MM HH:mm", PtBr)
            : Countdown(start, DateTimeOffset.Now);
        return when + "   ·   " + Cell(row, "tournament");
    }

    private static string FixEvidence(string kind)
    {
        switch (kind)
        {
            case "quem": return "QUEM";
            case "dinheiro": return "DINHEIRO";
            case "quando": return "QUANDO";
            case "placar": return "PLACAR";
            default: return kind.ToUpper(PtBr);
        }
    }

    private static string Verdict(string verdict)
    {
        switch (verdict)
        {
            case "alta": return "suspeita alta";
            case "media": return "suspeita média";
            case "baixa": return "suspeita baixa";
            default: return verdict;
        }
    }

    private static string FixPrices(Row decision, string teamA)
    {
        double open = BotNumber(decision, "priceOpenA"), now = BotNumber(decision, "priceNowA");
        if (open <= 0 || now <= 0) return "";
        string text = "Preço de " + Short(teamA) + ": abriu em " + (open * 100).ToString("0", PtBr) + "% e está em " +
                      (now * 100).ToString("0", PtBr) + "%";
        double elo = BotNumber(decision, "eloA");
        if (elo > 0) text += " · Elo do 7x: " + (elo * 100).ToString("0", PtBr) + "%";
        return text + ".";
    }

    private static string WalletName(Row wallet)
    {
        string alias = Cell(wallet, "alias"), address = Cell(wallet, "wallet");
        if (alias != "–" && alias.Length > 0) return alias;
        return address.Length > 12 ? address.Substring(0, 6) + "…" + address.Substring(address.Length - 4) : address;
    }

    private static string WalletTags(Row wallet, string teamA, string teamB)
    {
        string text = "segura " + SideName(Cell(wallet, "holding"), teamA, teamB);
        object tags;
        if (wallet.TryGetValue("tags", out tags) && tags is System.Collections.IEnumerable && !(tags is string))
        {
            string[] list = ((System.Collections.IEnumerable)tags).Cast<object>().Select(item => Convert.ToString(item, PtBr)).Take(2).ToArray();
            if (list.Length > 0) text += " · " + string.Join(" · ", list);
        }
        return text;
    }

    private static string SideName(string side, string teamA, string teamB)
    {
        return side == "A" ? Short(teamA) : side == "B" ? Short(teamB) : "os dois lados";
    }

    private static string Short(string name)
    {
        return name.Length > 16 ? name.Substring(0, 15) + "…" : name;
    }

    private static string Num(Row row, string key)
    {
        return BotNumber(row, key).ToString(CultureInfo.InvariantCulture);
    }

    private static double Parse(string value)
    {
        double result;
        return double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out result) ? result : 0;
    }

    private static string Money(double usd)
    {
        if (usd >= 1000000) return "US$ " + (usd / 1000000).ToString("0.0", PtBr) + " mi";
        if (usd >= 10000) return "US$ " + (usd / 1000).ToString("0", PtBr) + " mil";
        return "US$ " + usd.ToString("N0", PtBr);
    }

    private static string Ago(long epochMs)
    {
        if (epochMs <= 0) return "";
        TimeSpan gap = DateTimeOffset.UtcNow - DateTimeOffset.FromUnixTimeMilliseconds(epochMs);
        if (gap < TimeSpan.FromMinutes(1)) return "agora";
        if (gap < TimeSpan.FromHours(1)) return "há " + (int)gap.TotalMinutes + " min";
        if (gap < TimeSpan.FromDays(1)) return "há " + (int)gap.TotalHours + " h";
        return "há " + (int)gap.TotalDays + " d";
    }

    private static Color LevelColor(string level)
    {
        return level == "alta" || level == "suspeita_alta" ? Red : level == "suspeita" ? Color.FromArgb(244, 128, 74) : level == "atencao" ? Amber : Green;
    }

    private static string LevelName(string level)
    {
        return level == "alta" || level == "suspeita_alta" ? "SUSPEITA ALTA" : level == "suspeita" ? "SUSPEITA" : level == "atencao" ? "ATENÇÃO" : "NORMAL";
    }

    private static void FillRound(Graphics g, Rectangle box, int radius, Color color)
    {
        if (box.Width < 2 || box.Height < 2) return;
        using (GraphicsPath shape = Rounded(box, Math.Min(radius, Math.Min(box.Width, box.Height) / 2)))
        using (var brush = new SolidBrush(color)) g.FillPath(brush, shape);
    }

    private abstract class Painted : Control
    {
        internal Font TagFont;
        protected const TextFormatFlags Line1 = TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding;
        protected static int TextWidth(string text, Font font)
        {
            return TextRenderer.MeasureText(text ?? "", font, new Size(4000, 200), TextFormatFlags.SingleLine | TextFormatFlags.NoPadding).Width;
        }
        protected const TextFormatFlags Wrap = TextFormatFlags.WordBreak | TextFormatFlags.NoPadding | TextFormatFlags.TextBoxControl;

        protected Painted()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                ControlStyles.ResizeRedraw, true);
            BackColor = Card;
        }

        protected int Measure(string text, Font font, int width)
        {
            return TextRenderer.MeasureText(text, font, new Size(Math.Max(40, width), int.MaxValue), Wrap).Height;
        }
    }

    private sealed class WrapText : Painted
    {
        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            int height = Measure(Text, Font, Width) + 2;
            if (Height != height) Height = height;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.Clear(BackColor);
            TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, ForeColor, Wrap);
        }
    }

    private sealed class FixRow : Painted
    {
        private readonly Row row;
        private readonly int points;
        private readonly string level;
        private readonly Font nameFont, smallFont;
        internal bool Selected;
        private bool hover;

        internal FixRow(Row row, int points, string level, Font nameFont, Font smallFont, Font tagFont)
        {
            this.row = row; this.points = points; this.level = level;
            this.nameFont = nameFont; this.smallFont = smallFont; TagFont = tagFont;
        }

        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hover = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hover = false; Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Card);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var box = new Rectangle(0, 0, Width - 1, Height - 1);
            Color tone = LevelColor(level);
            FillRound(g, box, 12, Selected ? Active : hover ? Raised : Color.FromArgb(20, 22, 27));
            using (GraphicsPath shape = Rounded(box, 12))
            using (var pen = new Pen(Selected ? Blend(CardBorder, Accent, .6) : CardBorder)) g.DrawPath(pen, shape);
            if (Selected) FillRound(g, new Rectangle(0, 14, 3, Height - 28), 1, Accent);
            string status = Cell(row, "status");
            int x = 14;
            if (status == "live")
            {
                using (var dot = new SolidBrush(Glow)) g.FillEllipse(dot, x, 15, 7, 7);
                TextRenderer.DrawText(g, "AO VIVO", TagFont, new Rectangle(x + 11, 12, 60, 14), Glow, Line1);
                x += 64;
            }
            else
            {
                var start = DateTimeOffset.FromUnixTimeMilliseconds((long)BotNumber(row, "kickoffMs")).ToLocalTime();
                string when = status == "finished" ? "ENCERRADA" : start.Date == DateTime.Today ? "HOJE " + start.ToString("HH:mm", PtBr)
                    : start.ToString("dd/MM HH:mm", PtBr);
                TextRenderer.DrawText(g, when, TagFont, new Rectangle(x, 12, TextWidth(when, TagFont) + 2, 14), status == "finished" ? Muted : Ink, Line1);
                x += TextWidth(when, TagFont) + 10;
            }
            TextRenderer.DrawText(g, Cell(row, "tournament"), TagFont, new Rectangle(x, 12, Width - x - 70, 14), Muted, Line1);
            TextRenderer.DrawText(g, Cell(row, "teamA") + "  ×  " + Cell(row, "teamB"), nameFont,
                new Rectangle(14, 30, Width - 84, 20), Ink, Line1);
            var pill = new Rectangle(Width - 60, 14, 46, 30);
            FillRound(g, pill, 9, Color.FromArgb(level == "normal" ? 34 : 52, tone));
            TextRenderer.DrawText(g, points.ToString(PtBr), nameFont, pill, tone,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            Row money = Obj(row, "directional");
            double a = BotNumber(money, "A"), b = BotNumber(money, "B"), total = a + b;
            var track = new Rectangle(14, 58, Width - 28, 5);
            FillRound(g, track, 2, Line);
            if (total > 0)
            {
                int split = (int)Math.Round(track.Width * a / total);
                if (split > 1) FillRound(g, new Rectangle(track.X, track.Y, split, track.Height), 2, SideA);
                if (track.Width - split > 1) FillRound(g, new Rectangle(track.X + split, track.Y, track.Width - split, track.Height), 2, SideB);
            }
            string info = Money(BotNumber(row, "totalUsd")) + " · " + Cell(row, "wallets") + " carteiras";
            int suspicious = (int)BotNumber(row, "suspicious");
            string flag = suspicious > 0 ? suspicious + (suspicious == 1 ? " suspeita" : " suspeitas") : "";
            int flagWidth = flag.Length > 0 ? TextWidth(flag, TagFont) + 2 : 0;
            TextRenderer.DrawText(g, info, TagFont, new Rectangle(14, 67, Width - 28 - flagWidth - 8, 14), Muted, Line1);
            if (flagWidth > 0)
                TextRenderer.DrawText(g, flag, TagFont, new Rectangle(Width - 14 - flagWidth, 67, flagWidth, 14), Red, Line1);
        }
    }

    private sealed class FixTitle : Painted
    {
        internal string Note = "";
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.Clear(Card);
            TextRenderer.DrawText(e.Graphics, Text, Font, new Rectangle(0, 2, Width - 4, 22), Ink, Line1);
            if (Note.Length > 0)
                TextRenderer.DrawText(e.Graphics, Note, TagFont, new Rectangle(0, 26, Width - 4, 14), Muted, Line1);
        }
    }

    private sealed class FixHero : Painted
    {
        internal string TeamA = "", TeamB = "", Level = "normal", Side = "", Meta = "";
        internal int Points;
        internal Image LogoA, LogoB;
        internal Font NameFont, ScoreFont, SmallFont;

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Card);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            Color tone = LevelColor(Level);
            var box = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath shape = Rounded(box, 14))
            {
                using (var fill = new LinearGradientBrush(box, Blend(Card, tone, .16), Color.FromArgb(20, 22, 27), 0F)) g.FillPath(fill, shape);
                using (var pen = new Pen(Blend(CardBorder, tone, .45))) g.DrawPath(pen, shape);
            }
            int ring = 84, rx = Width - ring - 20, ry = (Height - ring) / 2;
            using (var back = new Pen(Color.FromArgb(50, tone), 7F)) g.DrawArc(back, rx, ry, ring, ring, 0, 360);
            using (var arc = new Pen(tone, 7F) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                if (Points > 0) g.DrawArc(arc, rx, ry, ring, ring, -90, 360F * Math.Min(100, Points) / 100F);
            TextRenderer.DrawText(g, Points.ToString(PtBr), ScoreFont, new Rectangle(rx, ry + 14, ring, 40), Ink,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, "ÍNDICE FIX", TagFont, new Rectangle(rx, ry + 54, ring, 14), Muted,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
            int x = 18, logo = 30, room = rx - x - 14;
            string badge = LevelName(Level) + (Side.Length > 0 && Level != "normal" ? " · pressão em " + Short(Side) : "");
            var chip = new Rectangle(x, 12, Math.Min(room, TextWidth(badge, TagFont) + 16), 18);
            FillRound(g, chip, 6, Color.FromArgb(46, tone));
            TextRenderer.DrawText(g, badge, TagFont, chip, tone, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | Line1);
            TextRenderer.DrawText(g, Meta, TagFont, new Rectangle(chip.Right + 10, 14, Math.Max(0, rx - chip.Right - 22), 14),
                Meta.StartsWith("AO VIVO") ? Glow : Muted, Line1);
            DrawTeam(g, LogoA, TeamA, new Rectangle(x, 40, room, logo));
            DrawTeam(g, LogoB, TeamB, new Rectangle(x, 76, room, logo));
        }

        private void DrawTeam(Graphics g, Image image, string name, Rectangle box)
        {
            var mark = new Rectangle(box.X, box.Y, box.Height, box.Height);
            FillRound(g, mark, 8, Raised);
            if (image != null) g.DrawImage(image, Rectangle.Inflate(mark, -3, -3));
            else TextRenderer.DrawText(g, name.Length > 0 ? name.Substring(0, 1).ToUpper(PtBr) : "?", SmallFont, mark, Muted,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
            TextRenderer.DrawText(g, name, NameFont, new Rectangle(box.X + box.Height + 10, box.Y + 3, box.Width - box.Height - 10, box.Height),
                Ink, Line1);
        }
    }

    private sealed class FixReason : Painted
    {
        internal int Points;
        internal bool Up = true;
        internal string Kind = "";

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            int height = Math.Max(40, Measure(Text, Font, Width - 104) + 26);
            if (Height != height) Height = height;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Card);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            FillRound(g, new Rectangle(0, 0, Width - 1, Height - 1), 10, Color.FromArgb(20, 22, 27));
            Color tone = Points > 0 ? Amber : Up ? Amber : Green;
            var chip = new Rectangle(10, 10, 76, 20);
            FillRound(g, chip, 6, Color.FromArgb(40, tone));
            string label = Points > 0 ? "+" + Points + " pts" : Up ? "▲ sobe" : "▼ reduz";
            TextRenderer.DrawText(g, label, TagFont, chip, tone, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | Line1);
            TextRenderer.DrawText(g, Kind, TagFont, new Rectangle(96, 11, Width - 106, 14), Muted, Line1);
            TextRenderer.DrawText(g, Text, Font, new Rectangle(96, 27, Width - 106, Height - 30), Ink, Wrap);
        }
    }

    private sealed class FixStep : Painted
    {
        internal string Number = "", Title = "", Verdict = "";
        internal Font TitleFont;

        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            int height = Measure(Text, Font, Width - 52) + 38;
            if (Height != height) Height = height;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Card);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color tone = Verdict == "sinal" ? Amber : Verdict == "forte" || Verdict == "alta" ? Red : Verdict == "normal" ? Green : Muted;
            using (var dot = new SolidBrush(Color.FromArgb(46, tone))) g.FillEllipse(dot, 4, 6, 26, 26);
            TextRenderer.DrawText(g, Number, TagFont, new Rectangle(4, 6, 26, 26), tone,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            using (var rail = new Pen(Line)) g.DrawLine(rail, 17, 36, 17, Height);
            string verdict = Verdict == "sinal" ? "SINAL" : Verdict == "normal" ? "NORMAL" : Verdict == "sem_dados" ? "SEM DADOS" : Verdict.ToUpper(PtBr);
            int titleWidth = Math.Min(Width - 140, TextWidth(Title, TitleFont));
            TextRenderer.DrawText(g, Title, TitleFont, new Rectangle(42, 8, Width - 140, 18), Ink, Line1);
            TextRenderer.DrawText(g, verdict, TagFont, new Rectangle(Math.Min(42 + titleWidth + 10, Width - 90), 11, 90, 14), tone, Line1);
            TextRenderer.DrawText(g, Text, Font, new Rectangle(42, 30, Width - 52, Height - 32), Muted, Wrap);
        }
    }

    private sealed class SplitBar : Painted
    {
        internal string Label = "", NameA = "", NameB = "";
        internal double A, B;

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Card);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            double total = A + B;
            int share = total > 0 ? (int)Math.Round(100 * A / total) : 0;
            TextRenderer.DrawText(g, Label, Font, new Rectangle(0, 2, Width / 2, 18), Ink, Line1);
            string right = total > 0 ? Short(NameA) + " " + share + "%  ·  " + (100 - share) + "% " + Short(NameB) : "sem dinheiro";
            TextRenderer.DrawText(g, right, TagFont, new Rectangle(Width / 2, 5, Width / 2, 14), Muted, Line1 | TextFormatFlags.Right);
            var track = new Rectangle(0, 24, Width - 1, 8);
            FillRound(g, track, 4, Line);
            if (total > 0)
            {
                int split = (int)Math.Round(track.Width * A / total);
                if (split > 2) FillRound(g, new Rectangle(0, 24, split, 8), 4, SideA);
                if (track.Width - split > 2) FillRound(g, new Rectangle(split, 24, track.Width - split, 8), 4, SideB);
            }
            TextRenderer.DrawText(g, Money(A), TagFont, new Rectangle(0, 34, Width / 2, 12), SideA, Line1);
            TextRenderer.DrawText(g, Money(B), TagFont, new Rectangle(Width / 2, 34, Width / 2, 12), SideB, Line1 | TextFormatFlags.Right);
        }
    }

    private sealed class WalletLine : Painted
    {
        internal string Who = "", Side = "", Note = "";
        internal double Usd;
        internal bool Flag, Exit, Elite;

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.Clear(Card);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            FillRound(g, new Rectangle(0, 0, Width - 1, Height - 1), 10, Color.FromArgb(20, 22, 27));
            Color tone = Side == "A" ? SideA : Side == "B" ? SideB : Muted;
            FillRound(g, new Rectangle(0, 10, 3, Height - 20), 1, tone);
            string name = Who + (Flag ? "  ⚑" : "") + (Elite ? "  ★" : "");
            TextRenderer.DrawText(g, name, Font, new Rectangle(12, 7, Width - 110, 18), Flag ? Red : Elite ? Amber : Ink, Line1);
            TextRenderer.DrawText(g, (Exit ? "−" : "") + Money(Usd), Font, new Rectangle(Width - 100, 7, 90, 18),
                Exit ? Muted : tone, Line1 | TextFormatFlags.Right);
            TextRenderer.DrawText(g, Note, TagFont, new Rectangle(12, 28, Width - 22, 14), Muted, Line1);
        }
    }
}
