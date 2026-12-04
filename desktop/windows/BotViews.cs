using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed partial class SevenXWindow
{
    private int botPeriod = 1;
    private readonly Font heroMono = SiteFonts.Mono(21F);
    private string botWalletSearch = "";
    private int walletVisiblePage;
    private const int WalletCardsPerPage = 15;

    private static string BotLabel(string value)
    {
        switch (value)
        {
            case "pre_match": return "Pré-match";
            case "live": return "Ao vivo";
            case "fix": return "Fix";
            case "sinal_simulado": return "EV positivo em avaliação";
            case "entrada_simulada": return "Entrada simulada";
            case "venda_simulada": return "Venda simulada";
            case "revisao_venda": return "Revisão após o resultado";
            case "sem_valor": return "Sem valor na odd atual";
            case "modelo_indisponivel": return "Aguardando modelo";
            case "cotacao_indisponivel": return "Aguardando cotação";
            case "telemetria_indisponivel": return "Aguardando dados ao vivo";
            case "fix_sem_gatilho": return "Sem gatilho Fix";
            case "evidencia_indisponivel": return "Evidência insuficiente";
            case "sinais_divergentes": return "Sinais divergentes";
            case "divergencia_mercado": return "Divergência com o mercado";
            case "sem_mercado": return "Sem mercado verificado";
            case "fora_da_fase": return "Fora da fase";
            case "win": return "Win";
            case "loss": return "Loss";
            case "sell": return "Sold";
            case "open": return "Aberta";
            default: return value;
        }
    }

    private FlowLayoutPanel BotStack(Panel area)
    {
        Clear(area);
        visibleSearch = null;
        var stack = Flow(true);
        stack.AutoScroll = true;
        stack.Padding = new Padding(18, 12, 18, 8);
        area.Controls.Add(stack);
        return stack;
    }

    private static void AddSized(FlowLayoutPanel parent, Control item)
    {
        item.Margin = new Padding(0, 0, 0, 10);
        EventHandler fit = delegate { if (!item.IsDisposed) item.Width = Math.Max(100, parent.ClientSize.Width - parent.Padding.Horizontal - 22); };
        parent.SizeChanged += fit;
        item.Disposed += delegate { parent.SizeChanged -= fit; };
        parent.Controls.Add(item);
        fit(null, EventArgs.Empty);
    }

    private static double BotNumber(Row row, string key)
    {
        object value;
        return row.TryGetValue(key, out value) && value != null ? Convert.ToDouble(value, CultureInfo.InvariantCulture) : 0;
    }

    private async void LoadTicketLogos(DailyTicket ticket, Row row)
    {
        Image[] images = await System.Threading.Tasks.Task.WhenAll(TeamImage(Cell(row,"logo1")), TeamImage(Cell(row,"logo2")));
        if (ticket.IsDisposed) return;
        ticket.Logo1 = images[0];
        ticket.Logo2 = images[1];
        ticket.Invalidate();
    }

    private void RenderBotDaily(Panel area, Row[] rows)
    {
        var root = BotStack(area);
        var midnight = new DateTimeOffset(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(-3)).Date, TimeSpan.FromHours(-3));
        var since = midnight.AddDays(1 - botPeriod);
        var settled = rows.Where(row => BoardDate(row, "closed_at") >= since).OrderBy(row => BoardDate(row, "closed_at")).ToArray();
        var shown = rows.Where(row => BoardDate(row, "opened_at") >= since || BoardDate(row, "closed_at") >= since).ToArray();
        var gains = new List<double> { 0 };
        foreach (Row row in settled) gains.Add(gains[gains.Count - 1] + BotNumber(row, "profit"));
        double staked = settled.Where(r => Cell(r,"state") != "void").Sum(r => BotNumber(r, "stake"));
        int wins = settled.Count(r => Cell(r,"state") == "win"), decided = settled.Count(r => Cell(r,"state") == "win" || Cell(r,"state") == "loss");
        var chart = new EquityChart { Values = gains.ToArray(), LabelFont = tag, ValueFont = heroMono, MetricFont = strong, Height = 286,
            Metrics = new[] {
                new[] { "ROI", staked > 0 ? (gains.Last() / staked).ToString("+0%;-0%;0%", PtBr) : "–" },
                new[] { "ACERTOS", decided > 0 ? wins + "/" + decided : "–" },
                new[] { "PALPITES", shown.Length.ToString(PtBr) },
                new[] { "EM JOGO", shown.Count(r => Cell(r,"state") == "open").ToString(PtBr) } } };
        var modes = new List<Button>();
        foreach (int period in new[] { 1, 7, 30 })
        {
            int selected = period;
            Button choice = Compact(period == 1 ? "Hoje" : period + " dias", period == botPeriod);
            choice.Height = 26;
            choice.Margin = new Padding(0);
            if (period == botPeriod) { choice.BackColor = Accent; choice.ForeColor = Color.White; choice.FlatAppearance.BorderSize = 0; }
            choice.Click += delegate { botPeriod = selected; RenderBotDaily(area, rows); };
            modes.Add(choice);
            chart.Controls.Add(choice);
        }
        EventHandler place = delegate
        {
            int x = chart.Width - 18;
            for (int i = modes.Count - 1; i >= 0; i--) { x -= modes[i].Width; modes[i].Location = new Point(x, 18); x -= 4; }
        };
        chart.Resize += place;
        AddSized(root, chart);
        place(null, EventArgs.Empty);
        Label day = Caption((botPeriod == 1 ? "HOJE" : "ÚLTIMOS " + botPeriod + " DIAS") + " · " + midnight.ToString("dd/MM", PtBr), mono, Muted);
        AddSized(root, day);
        foreach (Row row in shown.OrderByDescending(r=>BoardDate(r,"opened_at")))
        {
            string state = Cell(row,"state"), a = Cell(row,"team1"), b = Cell(row,"team2");
            string[] teams = Cell(row,"fixture").Split(new[] { " × " }, StringSplitOptions.None);
            if (a == "–" && teams.Length > 0) a = teams[0];
            if (b == "–" && teams.Length == 2) b = teams[1];
            string odds = DecimalOdd(row);
            string phase = BotLabel(Cell(row,"phase"));
            if (phase == "–") phase = BotLabel(Cell(row,"mode"));
            var button = new DailyTicket {
                Team1 = a, Team2 = b, Pick = Cell(row,"pick"), Meta = phase + " · " + Cell(row,"market"),
                Odd = odds, Status = state=="win"?"Ganhou":state=="loss"?"Perdeu":state=="sell"?"Vendeu":state=="void"?"Anulada":"Aberta",
                Profit = state=="open"?"":BotNumber(row,"profit").ToString("+0.00;-0.00;0.00",PtBr)+" USD",
                Tone = state=="win"?Green:state=="loss"?Red:state=="sell"?Cyan:Muted,
                Font = strong, SecondaryFont = small, Height = 69,
                AccessibleName = a+" × "+b+" · "+Cell(row,"pick")+" · odd "+odds+" · "+BotLabel(state),
                Text = a+" × "+b
            };
            button.Click += delegate { ShowBotReasons(row); };
            AddSized(root, button);
            LoadTicketLogos(button, row);
        }
        if (!shown.Any()) AddSized(root, Caption("Nenhuma entrada da banca neste período.", small, Muted));
    }

    private static string DecimalOdd(Row row, string field="odds")
    {
        double odds = BotNumber(row, field);
        return odds > 1 && !Double.IsInfinity(odds) ? odds.ToString("0.00", CultureInfo.InvariantCulture) : "–";
    }

    private sealed class DailyTicket : Button
    {
        internal string Team1, Team2, Pick, Meta, Odd, Status, Profit;
        internal Color Tone;
        internal Font SecondaryFont;
        internal Image Logo1, Logo2;
        internal DailyTicket() { DoubleBuffered = true; Cursor = Cursors.Hand; }
        protected override void OnPaint(PaintEventArgs args)
        {
            Graphics g = args.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Canvas);
            using (var shape = Rounded(new Rectangle(0, 0, Width - 1, Height - 1), 10))
            using (var fill = new SolidBrush(ClientRectangle.Contains(PointToClient(Cursor.Position)) ? Raised : Card))
            using (var edge = new Pen(Focused ? Violet : CardBorder))
            {
                g.FillPath(fill, shape);
                g.DrawPath(edge, shape);
            }
            const TextFormatFlags text = TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
            int pickX = Math.Max(102, Width * 45 / 100);
            int stateX = Math.Max(pickX + 80, Width - 134);
            MatchTile.DrawLogo(g, Logo1, Team1, 11, 12, 17);
            MatchTile.DrawLogo(g, Logo2, Team2, 11, 39, 17);
            Draw(g, Team1, Font, Ink, 36, 8, pickX-46, text);
            Draw(g, Team2, Font, Ink, 36, 35, pickX-46, text);
            Draw(g, Pick, Font, Ink, pickX, 8, stateX-pickX-8, text);
            Draw(g, "Odd "+Odd+" · "+Meta, SecondaryFont, Muted, pickX, 35, stateX-pickX-8, text);
            Draw(g, Status, Font, Tone, stateX, Profit.Length==0?22:8, Width-stateX-21, text|TextFormatFlags.Right);
            Draw(g, Profit, SecondaryFont, Tone, stateX, 35, Width-stateX-21, text|TextFormatFlags.Right);
        }
        private static void Draw(Graphics canvas, string value, Font font, Color tone, int x, int y, int width, TextFormatFlags flags)
        {
            if (width > 0) TextRenderer.DrawText(canvas, value, font, new Rectangle(x,y,width,22), tone, flags);
        }
    }

    private sealed class EquityChart : Control
    {
        internal double[] Values;
        internal Font LabelFont, ValueFont, MetricFont;
        internal string[][] Metrics = new string[0][];
        internal EquityChart() { DoubleBuffered = true; }
        protected override void OnPaint(PaintEventArgs args)
        {
            Graphics g = args.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Canvas);
            LabSurface(g,ClientRectangle,Blend(Card,Accent,.10),Card,CardBorder);
            double net = Values.Last();
            Color color = net < 0 ? Red : net > 0 ? Green : Ink;
            Color line = net < 0 ? Accent : Green;
            TextRenderer.DrawText(g,"•  TRAJETÓRIA · BOT 7X",LabelFont,new Point(20,18),Glow);
            TextRenderer.DrawText(g,(net < 0 ? "-" : net > 0 ? "+" : "") + "US$ " + Math.Abs(net).ToString("N2",PtBr),ValueFont,new Point(18,36),color);
            int top = 88, cell = Math.Max(1, (Width - 2) / Math.Max(1, Metrics.Length));
            using (var rule = new Pen(CardBorder))
            {
                g.DrawLine(rule, 1, top, Width - 2, top);
                g.DrawLine(rule, 1, top + 50, Width - 2, top + 50);
                for (int i = 0; i < Metrics.Length; i++)
                {
                    if (i > 0) g.DrawLine(rule, 1 + i * cell, top, 1 + i * cell, top + 50);
                    TextRenderer.DrawText(g, Metrics[i][0], LabelFont, new Point(14 + i * cell, top + 8), Muted);
                    TextRenderer.DrawText(g, Metrics[i][1], MetricFont, new Point(13 + i * cell, top + 24), Ink);
                }
            }
            var bounds = new Rectangle(18, top + 66, Math.Max(1, Width - 46), Math.Max(1, Height - top - 82));
            using (Pen axis = new Pen(Color.FromArgb(28, 31, 38)))
                for (int i=0; i<=3; i++) g.DrawLine(axis,bounds.Left,bounds.Top+i*bounds.Height/3,bounds.Right,bounds.Top+i*bounds.Height/3);
            if (Values.Length < 2)
            {
                TextRenderer.DrawText(g,"Nenhuma entrada encerrada neste período.",LabelFont,bounds,Muted,
                    TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
                return;
            }
            double low = Math.Min(0, Values.Min()), high = Math.Max(0, Values.Max());
            if (high - low < 1) { high += .5; low -= .5; }
            Func<double,float> y = v => bounds.Bottom - (float)((v - low) / (high - low)) * bounds.Height;
            var points = new List<PointF>();
            for (int i=0;i<Values.Length;i++)
            {
                float x = bounds.Left + i * bounds.Width/(float)(Values.Length-1);
                if (i>0) points.Add(new PointF(x,points[points.Count-1].Y));
                points.Add(new PointF(x,y(Values[i])));
            }
            float zero = y(0);
            using (var dash = new Pen(Color.FromArgb(70, Muted)) { DashStyle = DashStyle.Dash })
                g.DrawLine(dash, bounds.Left, zero, bounds.Right, zero);
            TextRenderer.DrawText(g,"0",LabelFont,new Point(bounds.Right+6,(int)zero-6),Muted);
            using (var area = new GraphicsPath())
            {
                area.AddLines(points.ToArray());
                area.AddLine(points.Last().X, points.Last().Y, points.Last().X, zero);
                area.AddLine(points.Last().X, zero, points[0].X, zero);
                area.CloseFigure();
                using (var fill = new SolidBrush(Color.FromArgb(46, line))) g.FillPath(fill, area);
            }
            using (var glow = new Pen(Color.FromArgb(60, line), 6f)) g.DrawLines(glow, points.ToArray());
            using (var path = new Pen(line, 2f)) g.DrawLines(path, points.ToArray());
            using (var last = new SolidBrush(line)) g.FillEllipse(last, points.Last().X-4, points.Last().Y-4, 8, 8);
        }
    }

    private Button BotRow(string title, string subtitle, string detail)
    {
        Button item = Action(title + "\n" + subtitle + "\n" + detail, false);
        item.Height = 77;
        item.TextAlign = ContentAlignment.MiddleLeft;
        item.Padding = new Padding(14, 2, 8, 2);
        item.Font = regular;
        return item;
    }

    private void ShowBotReasons(Row row)
    {
        string evidence = Cell(row,"reason");
        MessageBox.Show(this, evidence == "–" ? "O 7x ainda está coletando evidências para esta partida." : evidence,
            "7x Intelligence · Evidências", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private void RenderBotMatches(Panel area, Row[] rows, bool market)
    {
        var root = BotStack(area);
        AddSized(root, Caption(market ? "Mercados verificados da Polymarket" : "Encerradas hoje · horário de Brasília", strong, Ink));
        foreach (Row row in rows)
        {
            string a=Cell(row,"team1"), b=Cell(row,"team2"), s1=Cell(row,"score1"), s2=Cell(row,"score2");
            var tile = new MatchTile { NameA=a,NameB=b,Height=60,Font=strong,Text=a+" × "+b };
            tile.SetFinalScore(s1,s2);
            tile.Click += delegate { ShowBotReasons(row); };
            AddSized(root,tile);
            LoadTileLogos(tile,Cell(row,"logo1"),Cell(row,"logo2"));
            string caption=Cell(row,"tournament")+"  ·  "+Cell(row,"format")+"  ·  "+FormatValue(row,"status");
            if (market) caption += "  ·  "+Cell(row,"market_count")+" mercado(s)  ·  "+BotLabel(Cell(row,"category"));
            AddSized(root,Caption(caption,small,Muted));
        }
        if (rows.Length==0) AddSized(root,Caption("Nenhuma partida disponível nesta lista.",small,Muted));
    }

    private void RenderSectionCards(Panel area, Section section, Page page, Row[] rows, SevenXApi session, int version, int offset)
    {
        if(rows.Length==0&&offset==0)
        {
            string empty=page==Pages.Alerts?"Nenhuma notificação":page==Pages.Positions?"Nenhuma posição registrada":page==Pages.Movements?"Nenhuma movimentação registrada":"Nenhum registro disponível";
            ShowMessage(area,empty,page.Detail);
            return;
        }
        var root=BotStack(area);
        var tools=Flow(false); tools.Height=34; tools.Dock=DockStyle.None;
        var find=new TextBox { Width=216,BorderStyle=BorderStyle.FixedSingle,BackColor=Raised,ForeColor=Ink,
            AccessibleName="Filtrar "+page.Title,Margin=new Padding(0,2,12,0) };
        var count=Caption("",small,Muted);
        tools.Controls.Add(find);
        if(Pages.AllowsPaging(page))
        {
            var before=Compact("Anterior",false); before.Enabled=offset>0;
            var after=Compact("Próxima",false); after.Enabled=rows.Length>Pages.PageSize;
            before.Click+=async delegate{await Navigate(section,page,Math.Max(0,offset-Pages.PageSize));};
            after.Click+=async delegate{await Navigate(section,page,offset+Pages.PageSize);};
            tools.Controls.AddRange(new Control[]{before,after});
            rows=rows.Take(Pages.PageSize).ToArray();
        }
        tools.Controls.Add(count);
        AddSized(root,tools);
        visibleSearch=find;
        var records=new List<Tuple<Control,string>>();
        foreach(Row row in rows)
        {
            Control item;
            {
                string title, body;
                Color hue=SectionColor(section);
                if(page==Pages.Alerts)
                {
                    title=(Unread(row)?"●  ":"")+Cell(row,"title");
                    body=FormatValue(row,"created_at")+"\n"+Cell(row,"body");
                    if(!Unread(row)) hue=Muted;
                }
                else if(page==Pages.DataStatus)
                {
                    title=Cell(row,"source");
                    body=FormatValue(row,"status")+"   ·   "+FormatValue(row,"records")+" registros\nÚltima atualização: "+FormatValue(row,"checked_at");
                }
                else
                {
                    bool trade=page==Pages.Movements;
                    title=Cell(row,"outcome");
                    string price=BotNumber(row,trade?"price":"avg_price").ToString("0.00",PtBr);
                    string value=trade?"US$ "+BotNumber(row,"value_usd").ToString("N2",PtBr):"Resultado US$ "+BotNumber(row,"realized_pnl").ToString("+0.00;-0.00;0.00",PtBr);
                    body=trade?Cell(row,"side")+"   ·   "+value+"   ·   Preço "+price+"\n"+FormatValue(row,"timestamp"):
                        Cell(row,"position_status")+"   ·   "+value+"   ·   Preço médio "+price+"\n"+FormatValue(row,"last_update_at");
                    if(!trade&&BotNumber(row,"realized_pnl")<0||trade&&Cell(row,"side").Equals("sell",StringComparison.OrdinalIgnoreCase))hue=Red;
                }
                var note=new LabNote { Text=title, Body=body, Hue=hue, Font=strong, BodyFont=regular, Height=85,
                    AccessibleName=title+" · "+body };
                if(page==Pages.Alerts&&Unread(row))
                {
                    var button=Compact("Marcar como lida",false);
                    button.Click+=async delegate
                    {
                        button.Enabled=false;
                        try { await session.MarkRead(Cell(row,"id")); if(version==requestVersion)await Task.WhenAll(Navigate(Alerts,Pages.Alerts),PollAlerts()); }
                        catch(Exception error) { if(!note.IsDisposed){note.Body=Explain(error);note.Invalidate();} if(!button.IsDisposed)button.Enabled=true; }
                    };
                    var group=Flow(true); group.Dock=DockStyle.None; group.Height=119;
                    note.Margin=new Padding(0,0,0,3); group.Controls.Add(note); group.Controls.Add(button);
                    Action fit=()=>{note.Width=group.Width;group.Height=note.Height+33;};
                    group.SizeChanged+=delegate{fit();};
                    AddSized(root,group); fit();
                    item=group;
                }
                else { item=note; AddSized(root,note); }
            }
            records.Add(Tuple.Create(item,string.Join(" ",page.Columns.Select(column=>FormatValue(row,column.Key)))));
        }
        Action filter=delegate
        {
            string term=find.Text.Trim();
            int shown=0;
            root.SuspendLayout();
            foreach(var result in records)
            {
                bool matches=term.Length==0||PtBr.CompareInfo.IndexOf(result.Item2,term,CompareOptions.IgnoreCase|CompareOptions.IgnoreNonSpace)>=0;
                result.Item1.Visible=matches;
                if(matches)shown++;
            }
            count.Text=shown+(shown==1?" registro":" registros");
            root.ResumeLayout(true);
        };
        find.TextChanged+=delegate{filter();};
        filter();
    }

    private void RenderBotWallets(Panel area, Row[] rows, int offset, bool more)
    {
        var root=BotStack(area);
        root.SuspendLayout();
        var controls=Flow(false); controls.Dock=DockStyle.None; controls.Height=40;
        var filter=new TextBox { Width=230,AccessibleName="Buscar carteira",BackColor=Raised,ForeColor=Ink,Margin=new Padding(0,8,12,0) };
        var previous=Compact("Anterior",false);
        var next=Compact("Próxima",false);
        var tally=Caption("",small,Muted); tally.Margin=new Padding(6,9,0,0);
        controls.Controls.AddRange(new Control[]{filter,previous,next,tally});
        AddSized(root,controls);
        AddSized(root,Caption("Carteiras por última atividade registrada",strong,Ink));
        var list=Flow(true);list.Dock=DockStyle.None;
        AddSized(root,list);
        var valid=rows.Where(row=>System.Text.RegularExpressions.Regex.IsMatch(Cell(row,"address"),"^0x[0-9a-fA-F]{40}$")).ToArray();
        Action draw=delegate
        {
            string term=filter.Text.Trim();
            var matching=valid.Where(row=>term.Length==0||(Cell(row,"address")+" "+Cell(row,"alias"))
                .IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
            int last=Math.Max(0,(matching.Length-1)/WalletCardsPerPage);
            walletVisiblePage=Math.Min(walletVisiblePage,last);
            previous.Enabled=walletVisiblePage>0||offset>0;
            next.Enabled=walletVisiblePage<last||more;
            tally.Text=matching.Length==0?"0 carteiras":(walletVisiblePage*WalletCardsPerPage+1)+"–"+
                Math.Min((walletVisiblePage+1)*WalletCardsPerPage,matching.Length)+" de "+matching.Length;
            list.SuspendLayout();
            Clear(list);
            foreach(Row row in matching.Skip(walletVisiblePage*WalletCardsPerPage).Take(WalletCardsPerPage))
            {
                string addr=Cell(row,"address"), alias=Cell(row,"alias");
                string shortAddr=addr.Substring(0,9)+"…"+addr.Substring(addr.Length-5);
                var card=BotRow(alias=="–"?shortAddr:alias+"  ·  "+shortAddr,
                    "Última atividade: "+FormatValue(row,"last_activity_at")+(Cell(row,"is_watched")=="True"?"  ·  Monitorada":""),"Abrir perfil na Polymarket ↗");
                card.Click+=delegate
                {
                    try { Process.Start(new ProcessStartInfo("https://polymarket.com/profile/"+addr){UseShellExecute=true}); }
                    catch { MessageBox.Show(this,"Não foi possível abrir o perfil.",Text); }
                };
                AddSized(list,card);
            }
            if(matching.Length==0) AddSized(list,Caption("Nenhuma carteira disponível.",small,Muted));
            list.Height=Math.Max(26, list.Controls.Cast<Control>().Sum(item=>item.Height+item.Margin.Vertical));
            list.ResumeLayout(true);
        };
        filter.Text=botWalletSearch;
        filter.TextChanged+=delegate{botWalletSearch=filter.Text;walletVisiblePage=0;draw();};
        previous.Click+=async delegate{
            if(walletVisiblePage>0){walletVisiblePage--;draw();}
            else if(offset>0){walletVisiblePage=0;await Navigate(Fixers,Pages.Wallets,Math.Max(0,offset-Pages.PageSize));}
        };
        next.Click+=async delegate{
            int current=walletVisiblePage;
            walletVisiblePage++;draw();
            if(walletVisiblePage==current&&more){walletVisiblePage=0;await Navigate(Fixers,Pages.Wallets,offset+Pages.PageSize);}
        };
        draw();
        root.ResumeLayout(true);
    }

    private void RenderEliteCards(Panel area,Page page,Row[] rows,SevenXApi session,int version,int offset)
    {
        bool suggestions=page==Pages.SimilarWallets;
        var root=BotStack(area);
        var message=Caption("",small,Muted);
        if(!suggestions)
        {
            var actions=Flow(false); actions.Dock=DockStyle.None; actions.Height=38;
            var addressFrame=new RoundPanel(10){ Size=new Size(260,34),Surface=Raised,Outline=Line,
                Padding=new Padding(11,9,11,4),Margin=new Padding(0,0,10,0) };
            var address=new TextBox { Dock=DockStyle.Fill,AccessibleName="Endereço 0x da carteira",BackColor=Raised,
                ForeColor=Ink,BorderStyle=BorderStyle.None,Font=regular };
            addressFrame.Controls.Add(address);
            address.Enter+=delegate{addressFrame.Outline=Glow;addressFrame.Invalidate();};
            address.Leave+=delegate{addressFrame.Outline=Line;addressFrame.Invalidate();};
            SendMessage(address.Handle,0x1501,new IntPtr(1),"Endereço 0x da carteira");
            var add=Compact("Adicionar carteira",true);
            add.Click+=async delegate {await AddEliteCard(session,version,add,address.Text.Trim(),message);};
            actions.Controls.AddRange(new Control[]{addressFrame,add});
            AddSized(root,actions); AddSized(root,message);
        }
        else AddSized(root,message);
        if(Pages.AllowsPaging(page)&&(offset>0||rows.Length>Pages.PageSize))
        {
            var pager=Flow(false);pager.Dock=DockStyle.None;pager.Height=34;
            var before=Compact("Anterior",false);before.Enabled=offset>0;
            var after=Compact("Próxima",false);after.Enabled=rows.Length>Pages.PageSize;
            before.Click+=async delegate{await Navigate(Fixers,page,Math.Max(0,offset-Pages.PageSize));};
            after.Click+=async delegate{await Navigate(Fixers,page,offset+Pages.PageSize);};
            pager.Controls.AddRange(new Control[]{before,after});AddSized(root,pager);
        }
        foreach(Row row in rows.Take(Pages.PageSize))
        {
            string address=Cell(row,"address");
            if(!System.Text.RegularExpressions.Regex.IsMatch(address,"^0x[0-9a-fA-F]{40}$"))continue;
            string nick=Cell(row,"name");
            string shortAddress=address.Substring(0,8)+"…"+address.Substring(address.Length-5);
            string body=suggestions?"Similaridade "+Cell(row,"score")+"/100 · "+Cell(row,"shared_markets")+" mercados em comum":
                (Cell(row,"note")=="–"?"Adicionada "+FormatValue(row,"created_at"):Cell(row,"note"));
            var card=BotRow(nick=="–"?shortAddress:nick+"  ·  "+shortAddress,body,"Ver perfil na Polymarket  ↗");
            card.ForeColor=Glow;
            card.Click+=delegate
            {
                try{Process.Start(new ProcessStartInfo("https://polymarket.com/profile/"+address){UseShellExecute=true});}
                catch{if(!message.IsDisposed)message.Text="Não foi possível abrir o perfil.";}
            };
            AddSized(root,card);
            if(suggestions)
            {
                var add=Compact("Adicionar à elite",false);
                add.Click+=async delegate{await AddEliteCard(session,version,add,address,message);};
                root.Controls.Add(add);
            }
        }
        if(rows.Length==0) AddSized(root,Caption("Nenhuma carteira nesta lista.",small,Muted));
    }

    private async Task AddEliteCard(SevenXApi session,int version,Button button,string address,Label message)
    {
        if(!System.Text.RegularExpressions.Regex.IsMatch(address,"^0x[0-9a-fA-F]{40}$"))
        { message.Text="Informe um endereço 0x válido.";return; }
        button.Enabled=false;
        try
        {
            await session.AddEliteWallet(address);
            pageCache.Clear();
            if(version==requestVersion)await Navigate(Fixers,Pages.Elite);
        }
        catch(Exception error){if(!message.IsDisposed)message.Text=Explain(error);}
        finally{if(!button.IsDisposed)button.Enabled=true;}
    }
}
