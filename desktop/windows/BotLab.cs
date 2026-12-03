using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed partial class SevenXWindow
{
    private string labId, labQuestion = "Por que entrou?", labFilter = "Abertas", labSignature;
    private FlowLayoutPanel labDetail;
    private Panel labPanel;
    private Row labRecord;
    private bool labLoading;
    private DateTime labLastLoad;
    private int labPage;
    private string labWalletFilter="Todas";
    private const int LabPageSize = 5;

    private FlowLayoutPanel LabColumn()
    {
        var column = Flow(true);
        column.AutoScroll = true;
        column.Padding = new Padding(7, 8, 7, 8);
        column.BackColor = Canvas;
        return column;
    }

    private void RenderBotLab(Panel area, SevenXApi session, Row[] rows)
    {
        int scroll=labPanel==area&&labDetail!=null&&!labDetail.IsDisposed?Math.Max(0,-labDetail.AutoScrollPosition.Y):0;
        Clear(area);
        labPanel = area;
        labSignature = null;
        var board = CreateLayout(2, 1);
        board.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 28));
        board.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 72));
        board.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var queue = LabColumn(); labDetail = LabColumn();
        queue.AutoScroll = false;
        queue.BackColor = Rail;
        board.Controls.Add(queue, 0, 0); board.Controls.Add(labDetail, 1, 0);
        area.Controls.Add(board);
        AddSized(queue, Caption("Partidas", strong, Violet));
        var filters=CreateLayout(3,1); filters.Dock=DockStyle.None; filters.Height=26;
        foreach(string name in new[]{"Abertas","Ao vivo","Encerradas"})
        {
            var option=Compact(name,name==labFilter);
            option.Dock=DockStyle.Fill; option.Padding=new Padding(2,0,2,0); option.Margin=new Padding(0,0,3,0);
            option.Click+=delegate{labFilter=name;labPage=0;RenderBotLab(area,session,rows);};
            filters.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100f/3));
            filters.Controls.Add(option,filters.Controls.Count,0);
        }
        AddSized(queue,filters);
        Row[] listed = rows.Where(row => labFilter == "Ao vivo" ? Cell(row,"status")=="live" :
            labFilter == "Encerradas" ? Cell(row,"status")=="finished" : Cell(row,"status")!="finished").ToArray();
        if (!listed.Any(row => Cell(row,"id") == labId))
        {
            labId = listed.Length != 0 ? Cell(listed[0],"id") : null;
            labRecord = null;
            labLastLoad = DateTime.MinValue;
        }
        int lastPage = Math.Max(0,(listed.Length-1)/LabPageSize);
        labPage = Math.Min(labPage,lastPage);
        if(lastPage>0)
        {
            var pager=CreateLayout(3,1); pager.Dock=DockStyle.None; pager.Height=29;
            for(int i=0;i<3;i++) pager.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100f/3));
            var previous=Compact("‹",false); var next=Compact("›",false);
            previous.AccessibleName="Partidas anteriores"; next.AccessibleName="Mais partidas";
            previous.Enabled=labPage>0; next.Enabled=labPage<lastPage;
            previous.Click+=delegate { labPage--; RenderBotLab(area,session,rows); };
            next.Click+=delegate { labPage++; RenderBotLab(area,session,rows); };
            previous.Dock=next.Dock=DockStyle.Fill;
            pager.Controls.Add(previous,0,0); pager.Controls.Add(Caption((labPage+1)+" / "+(lastPage+1),small,Muted),1,0); pager.Controls.Add(next,2,0);
            AddSized(queue,pager);
        }
        foreach (Row row in listed.Skip(labPage*LabPageSize).Take(LabPageSize))
        {
            string id = Cell(row,"id"), a = Cell(row,"team1"), b = Cell(row,"team2");
            var tile = new LabMatchCard { TeamA=a,TeamB=b,OddsA=DecimalOdd(row,"odds1"),OddsB=DecimalOdd(row,"odds2"),
                Phase=FormatValue(row,"status"),Live=Cell(row,"status")=="live",Selected=id==labId,Font=strong,
                MetaFont=small,Height=63,Text=a+" × "+b,AccessibleName=a+" contra "+b };
            tile.Click += delegate
            {
                labId = id; labRecord = null; labLastLoad = DateTime.MinValue;
                RenderBotLab(area, session, rows);
            };
            AddSized(queue,tile);
            LoadLabLogos(tile,row);
        }
        if (labId == null)
        {
            AddSized(labDetail, Caption("Nenhuma partida neste filtro.", small, Muted));
            return;
        }
        if (labRecord != null && Cell(labRecord,"id")==labId)
        {
            DrawLab(labRecord);
            if(scroll>0) labDetail.AutoScrollPosition=new Point(0,scroll);
        }
        else AddSized(labDetail, Caption("Buscando dados e evidências da partida…", small, Muted));
        RefreshSelectedLab(session);
    }

    private async void RefreshSelectedLab(SevenXApi session)
    {
        Guid id;
        if (session == null || labLoading || labPanel == null || labPanel.IsDisposed || active != Fixers || current != Pages.BotLab ||
            session != api || !Guid.TryParse(labId,out id) || DateTime.UtcNow-labLastLoad<TimeSpan.FromSeconds(2)) return;
        labLoading = true;
        labLastLoad = DateTime.UtcNow;
        var panel = labPanel;
        try
        {
            var result = await session.Read("rpc/sevenx_bot_lab?p_fixture="+id.ToString("D"));
            if (!panel.IsDisposed && panel == labPanel && labId == id.ToString("D") && result.Length!=0)
            {
                labRecord = result[0];
                string currentSignature = snapshot.Serialize(labRecord);
                if (currentSignature!=labSignature)
                {
                    labSignature = currentSignature;
                    RedrawTogether(labDetail,delegate {DrawLab(labRecord);});
                }
            }
        }
        catch (Exception error)
        {
            if (!panel.IsDisposed && panel==labPanel && labRecord==null)
            {
                Clear(labDetail);
                AddSized(labDetail,Caption(Explain(error),small,Muted));
            }
        }
        finally
        {
            labLoading = false;
            if (!panel.IsDisposed && labPanel!=null && !labPanel.IsDisposed && labId != id.ToString("D")) RefreshSelectedLab(session);
        }
    }

    private static Row LabObject(Row row, string key)
    {
        object value;
        return row.TryGetValue(key,out value) ? value as Row ?? new Row() : new Row();
    }

    private void LabText(FlowLayoutPanel parent, string heading, string text, Color hue)
    {
        AddSized(parent,new LabNote { Text=heading, Body=text, Font=strong, BodyFont=regular, Hue=hue, Height=82 });
    }

    private void DrawLab(Row row)
    {
        int scroll = Math.Max(0,-labDetail.AutoScrollPosition.Y);
        labDetail.SuspendLayout();
        Clear(labDetail);
        string a=Cell(row,"team1"),b=Cell(row,"team2");
        string stage=string.Join(" · ",new[]{Cell(row,"tournament"),Cell(row,"stage"),Cell(row,"format")}.Where(value=>value!="–"));
        var hero = new LabMatchCard { TeamA=a,TeamB=b,OddsA=DecimalOdd(row,"odds1"),OddsB=DecimalOdd(row,"odds2"),
            Phase=FormatValue(row,"status"),Meta=stage,MetaFont=small,Font=strong,Height=129,Hero=true,
            Live=Cell(row,"status")=="live",Text=a+" × "+b,TabStop=false };
        AddSized(labDetail,hero); LoadLabLogos(hero,row);
        DrawLabChat(row);

        var fix=LabObject(row,"fix"); var live=LabObject(row,"telemetry");
        var trades=Children(row,"wallets");
        var totals=LabObject(row,"series_flow");
        double totalA=BotNumber(totals,"side1"),totalB=BotNumber(totals,"side2");
        int observed=(int)BotNumber(totals,"count"),wallets=(int)BotNumber(totals,"wallets");
        var flow=new LabFlowChart { Text="Compras no mercado da série · últimas 6 h", TeamA=a,TeamB=b,A=totalA,B=totalB,
            Summary=observed>0?observed.ToString("N0",PtBr)+" operações observadas · "+wallets.ToString("N0",PtBr)+" carteiras":"Aguardando operações da série",
            Unmapped=observed>0&&observed>(int)BotNumber(totals,"mapped"),Height=108,Font=strong,MetaFont=small };
        AddSized(labDetail,flow);
        if(fix.Count>0)
        {
            string reasons=String.Join("\n",LabFixReasons(fix));
            string score=BotLabel(Cell(fix,"level"))+" · "+Cell(fix,"score")+" pts";
            LabText(labDetail,"Índice Fix",score+"\n"+(reasons.Length>0?reasons+"\n":"")+"Sinal de mercado. Não comprova manipulação.",Accent);
        }
        else LabText(labDetail,"Índice Fix",observed>0?"Fluxo disponível. Aguardando a rodada do Índice Fix.":"Aguardando operações suficientes para calcular o índice.",Accent);
        if(labQuestion!="Mapas e jogadores")
            LabText(labDetail,"Mapas, veto e jogadores",LabMatchStatus(live)+"\n"+LabMapList(row)+
                (Children(row,"veto").Length>0?"\nVeto oficial disponível em Mapas e jogadores.":"\n"+LabVeto(row)),Cyan);
        AddSized(labDetail,Caption("Movimentações recentes · todos os mercados",strong,Green));
        var options=Flow(false);options.Dock=DockStyle.None;options.Height=31;
        foreach(string filter in new[]{"Todas","Indícios","Elite"})
        {
            var button=Compact(filter,labWalletFilter==filter);
            button.Click+=delegate{labWalletFilter=filter;RedrawTogether(labDetail,delegate{DrawLab(labRecord??row);});};
            options.Controls.Add(button);
        }
        AddSized(labDetail,options);
        Row[] shown=FilteredLabWallets(row);
        foreach(Row trade in shown.Take(12))
        {
            string address=Cell(trade,"address"), alias=Cell(trade,"alias");
            string shortAddr=address.Length>13?address.Substring(0,6)+"…"+address.Substring(address.Length-4):address;
            string action=Cell(trade,"side")=="SELL"?"Vendeu":Cell(trade,"side")=="BUY"?"Comprou":"Movimentou";
            string caption=(alias=="–"?shortAddr:alias)+WalletFlag(trade);
            var wallet=BotRow(caption+"  ↗",action+" · "+Cell(trade,"outcome")+" · US$ "+
                BotNumber(trade,"value_usd").ToString("N2",PtBr),ShortMarket(Cell(trade,"market"))+
                (Cell(trade,"onchain")=="True"?" · Polygon":"")+" · "+FormatValue(trade,"at"));
            wallet.ForeColor=WalletFlag(trade).Length>0?Amber:Ink;
            wallet.TextAlign=ContentAlignment.MiddleLeft;
            wallet.Click+=delegate
            {
                if (!System.Text.RegularExpressions.Regex.IsMatch(address,"^0x[0-9a-fA-F]{40}$")) return;
                try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://polymarket.com/profile/"+address){UseShellExecute=true}); }
                catch { MessageBox.Show(this,"Não foi possível abrir o perfil.",Text); }
            };
            AddSized(labDetail,wallet);
        }
        if (shown.Length==0) AddSized(labDetail,Caption(trades.Length==0?"O 7x ainda não recebeu movimentações desta partida.":
            "Nenhuma operação observada com o filtro selecionado.",small,Muted));
        labDetail.ResumeLayout(true);
        if (scroll>0) labDetail.AutoScrollPosition=new Point(0,scroll);
    }

    private Row[] FilteredLabWallets(Row row)
    {
        Row[] trades=Children(row,"wallets");
        if(labWalletFilter=="Elite")return trades.Where(trade=>Cell(trade,"elite")=="True").ToArray();
        if(labWalletFilter!="Indícios")return trades;
        return trades.Where(trade=>WalletFlag(trade).Length>0&&Cell(trade,"elite")!="True")
            .Concat(Children(row,"wallet_flags")).GroupBy(trade=>Cell(trade,"address")+"|"+Cell(trade,"at"))
            .Select(group=>group.First()).OrderByDescending(trade=>BoardDate(trade,"at")).ToArray();
    }

    private static string WalletFlag(Row row)
    {
        if(Cell(row,"elite")=="True")return " · Elite";
        if(Cell(row,"marked")=="True")return " · Marcada";
        string anomaly=Cell(row,"anomaly");
        if(anomaly=="large_trade")return " · Operação grande";
        if(anomaly=="position_change")return " · Mudança de posição";
        if(anomaly!="–")return " · Indício";
        object raw;
        var tags=row.TryGetValue("tags",out raw)?raw as System.Collections.IEnumerable:null;
        if(tags!=null&&!(raw is string))
        {
            var values=tags.Cast<object>().OfType<string>().ToArray();
            if(values.Contains("reincidente"))return " · Reincidente";
            if(values.Contains("marcada"))return " · Marcada";
            if(values.Contains("seguida"))return " · Monitorada";
        }
        return "";
    }

    private static string ShortMarket(string name)
    {
        if(name=="–")return "Mercado";
        return name.Length>78?name.Substring(0,77)+"…":name;
    }

    private static string LabMatchStatus(Row live)
    {
        if (live.Count==0) return "Aguardando placar e jogadores da CitoAPI.";
        return Cell(live,"map").Replace("de_","")+"  ·  Round "+Cell(live,"round")+"  ·  "+Cell(live,"score1")+"–"+Cell(live,"score2");
    }

    private static string[] LabFixReasons(Row fix)
    {
        object value;
        var reasons=fix.TryGetValue("reasons",out value)?value as System.Collections.IEnumerable:null;
        return reasons==null||reasons is string?new string[0]:reasons.Cast<object>()
            .Select(reason=>reason as string??Cell(reason as Row??new Row(),"text")).Where(reason=>reason!="–"&&reason.Length>0)
            .Take(4).Select(reason=>"• "+reason).ToArray();
    }

    private static string LabVeto(Row row)
    {
        var steps=Children(row,"veto");
        if(steps.Length==0)
        {
            switch(Cell(row,"veto_status"))
            {
                case "pending":return "O veto ainda não foi publicado pela CitoAPI.";
                case "unavailable":return "A CitoAPI não publicou o veto desta partida.";
                case "forfeit_no_veto":return "Partida decidida por W.O. sem veto.";
                case "unconfirmed":return "A CitoAPI ainda não confirmou a sequência completa do veto.";
                default:return "Aguardando a consulta do veto na CitoAPI.";
            }
        }
        return string.Join("\n",steps.OrderBy(s=>BotNumber(s,"order")).Select(step=>{
            string map=Cell(step,"mapName"); if(map=="–") map=Cell(step,"map");
            string team=Cell(step,"teamName");
            string number=Cell(step,"order")+". ";
            string action=Cell(step,"action");
            string title=LabMapName(map);
            if(action=="decider")return number+title+" ficou como decisivo.";
            return number+(team=="–"?"":team+" ")+(action=="ban"?(team=="–"?"Banimento de ":"baniu "):
                (team=="–"?"Escolha de ":"escolheu "))+title+".";
        }));
    }

    private static string LabMapName(string value)
    {
        if(value=="–")return value;
        string name=value.StartsWith("de_",StringComparison.OrdinalIgnoreCase)?value.Substring(3):value;
        return name.Equals("dust2",StringComparison.OrdinalIgnoreCase)?"Dust II":PtBr.TextInfo.ToTitleCase(name.ToLower(PtBr));
    }

    private static string LabMapList(Row row)
    {
        var maps=Children(row,"series_maps").OrderBy(m=>BotNumber(m,"slot")).ToArray();
        if(maps.Length==0)return "A CitoAPI ainda não informou os mapas da série.";
        return string.Join("\n",maps.Select(map=>{
            string score1=Cell(map,"score1"),score2=Cell(map,"score2");
            string status=Cell(map,"status");
            string label=Cell(map,"forfeit")=="True"?"W.O.":status=="live"?"Ao vivo":status=="not_played"?"Não disputado":
                status=="finished"||status=="–"&&score1!="–"&&score2!="–"?"Encerrado":"A iniciar";
            bool showScore=(status=="live"||label=="Encerrado"||label=="W.O.")&&score1!="–"&&score2!="–";
            return "Mapa "+Cell(map,"slot")+" · "+LabMapName(Cell(map,"map"))+" · "+label+(showScore?" · "+score1+"–"+score2:"");
        }));
    }

    private static string LabPlayers(Row row,Row live)
    {
        var players=Children(live,"players");
        if (players.Length>0) return string.Join(" · ",players.Select(player=>Cell(player,"nickname")).Where(name=>name!="–").Take(10));
        int records=Children(row,"players").Length;
        return records==0?"Escalações ainda não confirmadas pela fonte.":records+" registros Cito de jogadores por mapa.";
    }

    private void DrawLabChat(Row row)
    {
        var actions = CreateLayout(4,1); actions.Height=34; actions.Dock=DockStyle.None;
        foreach (string prompt in new[] { "Por que entrou?", "O que mudou?", "Quem entrou?", "Mapas e jogadores" })
        {
            string question=prompt;
            var select=Compact(question,question==labQuestion);
            select.Dock=DockStyle.Fill; select.Margin=new Padding(0,0,4,0);
            select.Click+=delegate { labQuestion=question; RedrawTogether(labDetail,delegate {DrawLab(labRecord??row);}); };
            actions.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,25));
            actions.Controls.Add(select,actions.Controls.Count,0);
        }
        AddSized(labDetail,actions);
        if(labQuestion=="Mapas e jogadores")
        {
            LabText(labDetail,"Mapas da série",LabMapList(row),Cyan);
            LabText(labDetail,"Veto oficial · CitoAPI",LabVeto(row),Violet);
            LabText(labDetail,"Jogadores",LabPlayers(row,LabObject(row,"telemetry")),Green);
            return;
        }
        var history=Children(row,"history");
        var latest=history.FirstOrDefault(r=>Cell(r,"category")=="entrada_simulada") ?? history.FirstOrDefault();
        string answer;
        switch(labQuestion)
        {
            case "Quem entrou?":
                answer=string.Join("\n",FilteredLabWallets(row).Take(5).Select(w=>{
                    string alias=Cell(w,"alias"),address=Cell(w,"address");
                    if(alias=="–")alias=address.Length>13?address.Substring(0,6)+"…"+address.Substring(address.Length-4):address;
                    return alias+WalletFlag(w)+" · "+Cell(w,"outcome")+" · US$ "+BotNumber(w,"value_usd").ToString("N2",PtBr);
                }));
                if(answer.Length==0)answer="Nenhuma operação recebida com o filtro "+labWalletFilter.ToLower(PtBr)+".";
                break;
            case "O que mudou?": answer=string.Join("\n",history.Take(7).Select(h=>FormatValue(h,"observed_at")+" · "+BotLabel(Cell(h,"mode"))+" · "+BotLabel(Cell(h,"category")))); break;
            default:
                answer=latest==null?"O bot ainda não registrou uma análise desta partida.":BotLabel(Cell(latest,"category"))+"\n"+
                    string.Join("\n",Children(LabObject(latest,"details"),"evidence").Select(e=>"• "+Cell(e,"description")));
                break;
        }
        answer=String.Join("\n",answer.Split('\n').Where(line=>line.IndexOf("Simulação experimental · referência de modelo em avaliação.",StringComparison.Ordinal)<0));
        LabText(labDetail,labQuestion,string.IsNullOrWhiteSpace(answer)?"Sem evidências registradas para essa pergunta.":answer,Green);
    }

    private async void LoadLabLogos(LabMatchCard tile, Row row)
    {
        Image[] images=await Task.WhenAll(TeamImage(Cell(row,"logo1")),TeamImage(Cell(row,"logo2")));
        if(tile.IsDisposed) return;
        tile.LogoA=images[0]; tile.LogoB=images[1]; tile.Invalidate();
    }

    private const TextFormatFlags LabLine = TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis |
        TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding;

    private static void LabSurface(Graphics graphics, Rectangle bounds, Color top, Color bottom, Color outline)
    {
        if(bounds.Width<2||bounds.Height<2) return;
        graphics.SmoothingMode=SmoothingMode.AntiAlias;
        bounds.Inflate(-1,-1);
        using(var shape=Rounded(bounds,12))
        using(var gradient=new LinearGradientBrush(bounds,top,bottom,15F))
        using(var pen=new Pen(outline))
        {
            graphics.FillPath(gradient,shape);
            graphics.DrawPath(pen,shape);
        }
    }

    private sealed class LabMatchCard : Button
    {
        internal string TeamA, TeamB, OddsA, OddsB, Phase, Meta;
        internal bool Live, Selected, Hero;
        internal Font MetaFont;
        internal Image LogoA, LogoB;
        internal LabMatchCard(){ DoubleBuffered=true; Cursor=Cursors.Hand; }
        protected override void OnPaint(PaintEventArgs args)
        {
            var g=args.Graphics;
            g.Clear(Hero?Canvas:Rail);
            bool hot=ClientRectangle.Contains(PointToClient(Cursor.Position));
            LabSurface(g,ClientRectangle,Hero?Color.FromArgb(29,35,59):Selected?Active:hot?Raised:Card,
                Hero?Color.FromArgb(43,23,44):Card,Selected||Focused?Violet:CardBorder);
            if(Width<75) return;
            if(Hero)
            {
                TextRenderer.DrawText(g,(Live?"● ":"")+Phase,MetaFont,new Rectangle(15,9,Width-30,21),Live?Accent:Violet,LabLine);
                TextRenderer.DrawText(g,Meta??"",MetaFont,new Rectangle(15,31,Width-30,19),Muted,LabLine);
                int half=(Width-42)/2;
                HeroSide(g,TeamA,OddsA,LogoA,Cyan,15,half);
                HeroSide(g,TeamB,OddsB,LogoB,Amber,half+27,half);
                TextRenderer.DrawText(g,"Odds da série · Polymarket",MetaFont,new Rectangle(15,102,Width-30,18),Muted,LabLine);
            }
            else
            {
                QueueSide(g,TeamA,OddsA,LogoA,8,Cyan);
                QueueSide(g,TeamB,OddsB,LogoB,34,Amber);
            }
        }
        private void HeroSide(Graphics g,string team,string odd,Image logo,Color hue,int x,int width)
        {
            MatchTile.DrawLogo(g,logo,team,x,64,30);
            TextRenderer.DrawText(g,team,Font,new Rectangle(x+38,55,Math.Max(20,width-90),43),Ink,LabLine);
            TextRenderer.DrawText(g,odd,Font,new Rectangle(x+width-48,55,48,43),hue,LabLine|TextFormatFlags.Right);
        }
        private void QueueSide(Graphics g,string team,string odd,Image logo,int y,Color hue)
        {
            MatchTile.DrawLogo(g,logo,team,10,y+3,16);
            TextRenderer.DrawText(g,team,MetaFont,new Rectangle(33,y,Math.Max(1,Width-78),22),Ink,LabLine);
            TextRenderer.DrawText(g,odd,MetaFont,new Rectangle(Width-43,y,34,22),hue,LabLine|TextFormatFlags.Right);
        }
    }

    private sealed class LabNote : Control
    {
        internal string Body;
        internal Font BodyFont;
        internal Color Hue;
        private const TextFormatFlags Wrapped=TextFormatFlags.WordBreak|TextFormatFlags.TextBoxControl|TextFormatFlags.NoPadding;
        internal LabNote(){ DoubleBuffered=true; }
        protected override void OnSizeChanged(EventArgs e)
        {
            base.OnSizeChanged(e);
            if(BodyFont==null||Width<=60) return;
            int height=TextRenderer.MeasureText(Body,BodyFont,new Size(Width-40,Int32.MaxValue),Wrapped).Height+58;
            if(Height!=height) Height=height;
        }
        protected override void OnPaint(PaintEventArgs args)
        {
            var g=args.Graphics;
            g.Clear(Canvas);
            LabSurface(g,ClientRectangle,Raised,Card,CardBorder);
            TextRenderer.DrawText(g,Text,Font,new Rectangle(17,9,Math.Max(1,Width-34),25),Hue,LabLine);
            TextRenderer.DrawText(g,Body,BodyFont,new Rectangle(17,42,Math.Max(1,Width-34),Math.Max(1,Height-52)),Ink,Wrapped);
        }
    }

    private sealed class LabFlowChart : Control
    {
        internal string TeamA,TeamB,Summary;
        internal bool Unmapped;
        internal double A,B;
        internal Font MetaFont;
        internal LabFlowChart(){ DoubleBuffered=true; }
        protected override void OnPaint(PaintEventArgs args)
        {
            var g=args.Graphics;
            g.Clear(Canvas);
            LabSurface(g,ClientRectangle,Color.FromArgb(21,35,44),Card,CardBorder);
            if(Width<80) return;
            TextRenderer.DrawText(g,Text,Font,new Rectangle(16,9,Width-32,25),Cyan,LabLine);
            if(A+B<=0)
            {
                TextRenderer.DrawText(g,Unmapped?"Há operações sem vínculo confirmado com um dos times.":Summary,MetaFont,
                    new Rectangle(16,44,Width-32,30),Muted,LabLine);
                return;
            }
            int usable=Width-34, first=(int)Math.Round(usable*A/(A+B));
            using(var a=new SolidBrush(Cyan)) using(var b=new SolidBrush(Amber))
            {
                g.FillRectangle(a,17,43,first,8);
                g.FillRectangle(b,17+first,43,usable-first,8);
            }
            int half=usable/2;
            TextRenderer.DrawText(g,TeamA+" · US$ "+A.ToString("N2",PtBr),MetaFont,new Rectangle(17,58,half,26),Cyan,LabLine);
            TextRenderer.DrawText(g,TeamB+" · US$ "+B.ToString("N2",PtBr),MetaFont,new Rectangle(17+half,58,half,26),Amber,LabLine|TextFormatFlags.Right);
            TextRenderer.DrawText(g,Summary,MetaFont,new Rectangle(17,85,usable,15),Muted,LabLine);
        }
    }
}
