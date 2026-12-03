using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Linq;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed partial class SevenXWindow
{
    private int botPeriod = 1;
    private string botWalletSearch = "";

    private static string BotLabel(string value)
    {
        switch (value)
        {
            case "pre_match": return "Pré-match";
            case "live": return "Ao vivo";
            case "fix": return "Fix";
            case "sinal_simulado": return "EV positivo em avaliação";
            case "entrada_simulada": return "Entrada simulada";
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

    private void RenderBotDaily(Panel area, Row[] rows)
    {
        var root = BotStack(area);
        var modes = Flow(false);
        modes.Dock = DockStyle.None;
        modes.Height = 40;
        foreach (int period in new[] { 1, 7, 30 })
        {
            int selected = period;
            Button choice = Compact(period == 1 ? "Hoje" : period + " dias", period == botPeriod);
            choice.Click += delegate { botPeriod = selected; RenderBotDaily(area, rows); };
            modes.Controls.Add(choice);
        }
        AddSized(root, modes);
        var midnight = new DateTimeOffset(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(-3)).Date, TimeSpan.FromHours(-3));
        var since = midnight.AddDays(1 - botPeriod);
        var settled = rows.Where(row => BoardDate(row, "closed_at") >= since).OrderBy(row => BoardDate(row, "closed_at")).ToArray();
        var shown = rows.Where(row => BoardDate(row, "opened_at") >= since || BoardDate(row, "closed_at") >= since).ToArray();
        var gains = new List<double> { 0 };
        foreach (Row row in settled) gains.Add(gains[gains.Count - 1] + BotNumber(row, "profit"));
        var chart = new EquityChart { Values = gains.ToArray(), LabelFont = small, ValueFont = metric, Height = 222,
            Caption = string.Format(PtBr, "{0} WIN  ·  {1} LOSS  ·  {2} SOLD  ·  {3} EM ABERTO", settled.Count(r=>Cell(r,"state")=="win"),
              settled.Count(r=>Cell(r,"state")=="loss"),settled.Count(r=>Cell(r,"state")=="sell"),shown.Count(r=>Cell(r,"state")=="open")) };
        AddSized(root, chart);
        foreach (Row row in shown)
        {
            string result = BotLabel(Cell(row,"state"));
            string subtitle = BotLabel(Cell(row,"mode")) + "  ·  " + Cell(row,"market") + " → " + Cell(row,"pick") + "  ·  odd " + Cell(row,"odds");
            var button = BotRow(Cell(row,"fixture"), subtitle, result + (Cell(row,"state")=="open"?"":" · "+BotNumber(row,"profit").ToString("+0.00;-0.00;0.00",PtBr)+" USD"));
            button.Click += delegate { ShowBotReasons(row); };
            AddSized(root, button);
        }
        if (!shown.Any()) AddSized(root, Caption("Nenhuma entrada da banca neste período.", small, Muted));
    }

    private sealed class EquityChart : Control
    {
        internal double[] Values;
        internal Font LabelFont, ValueFont;
        internal string Caption;
        internal EquityChart() { DoubleBuffered = true; }
        protected override void OnPaint(PaintEventArgs args)
        {
            Graphics g = args.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Card);
            double net = Values.Last();
            Color color = net < 0 ? Red : Green;
            using (Pen axis = new Pen(Line)) using(Pen path = new Pen(color, 2.5f))
            {
                var bounds = new Rectangle(20, 108, Math.Max(1, Width - 40), Math.Max(1, Height - 128));
                for (int i=0; i<=4; i++) g.DrawLine(axis,bounds.Left,bounds.Top+i*bounds.Height/4,bounds.Right,bounds.Top+i*bounds.Height/4);
                if (Values.Length>=2)
                {
                    double low = Math.Min(-1, Values.Min()), high = Math.Max(1, Values.Max());
                    var points = new List<PointF>();
                    for (int i=0;i<Values.Length;i++)
                    {
                        float x = bounds.Left + i * bounds.Width/(float)(Values.Length-1);
                        float y = bounds.Bottom-(float)((Values[i]-low)/(high-low))*bounds.Height;
                        if (i>0) points.Add(new PointF(x,points[points.Count-1].Y));
                        points.Add(new PointF(x,y));
                    }
                    g.DrawLines(path,points.ToArray());
                    using(var last = new SolidBrush(color)) g.FillEllipse(last,points.Last().X-4,points.Last().Y-4,8,8);
                }
            }
            TextRenderer.DrawText(g,"RESULTADO REALIZADO · BANCA SIMULADA",LabelFont,new Point(22,14),Violet);
            TextRenderer.DrawText(g,net.ToString("+0.00;-0.00;0.00",PtBr)+" USD",ValueFont,new Point(20,36),color);
            TextRenderer.DrawText(g,Caption,LabelFont,new Point(22,82),Muted);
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

    private void RenderBotWallets(Panel area, Row[] rows, int offset, bool more)
    {
        var root=BotStack(area);
        var controls=Flow(false); controls.Dock=DockStyle.None; controls.Height=40;
        var filter=new TextBox { Width=230,AccessibleName="Buscar carteira",BackColor=Raised,ForeColor=Ink,Margin=new Padding(0,8,12,0) };
        var previous=Compact("Anterior",false); previous.Enabled=offset>0;
        var next=Compact("Próxima",false); next.Enabled=more;
        previous.Click+=async delegate { await Navigate(Operations,Pages.Wallets,Math.Max(0,offset-Pages.PageSize)); };
        next.Click+=async delegate { await Navigate(Operations,Pages.Wallets,offset+Pages.PageSize); };
        controls.Controls.AddRange(new Control[]{filter,previous,next});
        AddSized(root,controls);
        AddSized(root,Caption("Carteiras por última atividade registrada",strong,Ink));
        var cards=new List<Tuple<Button,string>>();
        foreach(Row row in rows)
        {
            string addr=Cell(row,"address"), alias=Cell(row,"alias");
            if (!System.Text.RegularExpressions.Regex.IsMatch(addr,"^0x[0-9a-fA-F]{40}$")) continue;
            string shortAddr=addr.Substring(0,9)+"…"+addr.Substring(addr.Length-5);
            var card=BotRow(alias=="–"?shortAddr:alias+"  ·  "+shortAddr,
                "Última atividade: "+FormatValue(row,"last_activity_at")+(Cell(row,"is_watched")=="True"?"  ·  Monitorada":""),"Abrir perfil na Polymarket ↗");
            card.Click+=delegate
            {
                try { Process.Start(new ProcessStartInfo("https://polymarket.com/profile/"+addr){UseShellExecute=true}); }
                catch { MessageBox.Show(this,"Não foi possível abrir o perfil.",Text); }
            };
            cards.Add(Tuple.Create(card,addr+" "+alias));
            AddSized(root,card);
        }
        filter.TextChanged+=delegate {
            botWalletSearch=filter.Text;
            foreach(var item in cards) item.Item1.Visible=item.Item2.IndexOf(filter.Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0;
        };
        filter.Text=botWalletSearch;
        if (cards.Count==0) AddSized(root,Caption("Nenhuma carteira disponível.",small,Muted));
    }
}
