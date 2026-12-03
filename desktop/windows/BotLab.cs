using System;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed partial class SevenXWindow
{
    private string labId, labQuestion = "Por que entrou?", labFilter = "Abertas", labSignature;
    private FlowLayoutPanel labDetail, labChat;
    private Panel labPanel;
    private Row labRecord;
    private bool labLoading;
    private DateTime labLastLoad;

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
        Clear(area);
        labPanel = area;
        labSignature = null;
        var board = CreateLayout(3, 1);
        board.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 26));
        board.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 45));
        board.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 29));
        board.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        var queue = LabColumn(); labDetail = LabColumn(); labChat = LabColumn();
        board.Controls.Add(queue, 0, 0); board.Controls.Add(labDetail, 1, 0); board.Controls.Add(labChat, 2, 0);
        area.Controls.Add(board);
        AddSized(queue, Caption("PARTIDAS", strong, Violet));
        var filters = Flow(false); filters.Dock = DockStyle.None; filters.Height = 32;
        foreach (string filterName in new[] { "Abertas", "Ao vivo", "Encerradas" })
        {
            string choice = filterName;
            Button filter = Compact(choice, choice == labFilter);
            filter.Margin = new Padding(0, 0, 3, 0);
            filter.Click += delegate { labFilter = choice; RenderBotLab(area, session, rows); };
            filters.Controls.Add(filter);
        }
        AddSized(queue, filters);
        Row[] listed = rows.Where(row => labFilter == "Ao vivo" ? Cell(row,"status")=="live" :
            labFilter == "Encerradas" ? Cell(row,"status")=="finished" : Cell(row,"status")!="finished").ToArray();
        if (!listed.Any(row => Cell(row,"id") == labId))
        {
            labId = listed.Length != 0 ? Cell(listed[0],"id") : null;
            labRecord = null;
            labLastLoad = DateTime.MinValue;
        }
        foreach (Row row in listed)
        {
            string id = Cell(row,"id"), a = Cell(row,"team1"), b = Cell(row,"team2");
            var tile = BotRow(a+" × "+b, FormatValue(row,"status")+"  ·  "+Cell(row,"format"), Cell(row,"tournament"));
            tile.ForeColor = id == labId ? Violet : Ink;
            tile.Click += delegate
            {
                labId = id; labRecord = null; labLastLoad = DateTime.MinValue;
                RenderBotLab(area, session, rows);
            };
            AddSized(queue,tile);
        }
        if (labId == null)
        {
            AddSized(labDetail, Caption("Nenhuma partida neste filtro.", small, Muted));
            return;
        }
        if (labRecord != null && Cell(labRecord,"id")==labId) DrawLab(labRecord);
        else AddSized(labDetail, Caption("Buscando dados e evidências da partida…", small, Muted));
        RefreshSelectedLab(session);
    }

    private async void RefreshSelectedLab(SevenXApi session)
    {
        Guid id;
        if (labLoading || labPanel == null || labPanel.IsDisposed || active != Fixers || current != Pages.BotLab ||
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
                if (currentSignature!=labSignature) { labSignature = currentSignature; DrawLab(labRecord); }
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
        var card = new RoundPanel(12) { Surface=Card,Outline=CardBorder,Padding=new Padding(12),Height=102 };
        var headingLabel=Caption(heading,strong,hue); headingLabel.Dock=DockStyle.Top; headingLabel.Height=25;
        var content=new TextBox { Multiline=true,ReadOnly=true,TabStop=false,BorderStyle=BorderStyle.None,Dock=DockStyle.Fill,
            BackColor=Card,ForeColor=Ink,Font=small,Text=text,ScrollBars=ScrollBars.Vertical };
        card.Controls.Add(content); card.Controls.Add(headingLabel);
        AddSized(parent,card);
    }

    private void DrawLab(Row row)
    {
        int scroll = Math.Max(0,-labDetail.AutoScrollPosition.Y);
        Clear(labDetail);
        string a=Cell(row,"team1"),b=Cell(row,"team2");
        var tile = new MatchTile { NameA=a,NameB=b,Height=62,Font=strong,Text=a+" × "+b,TabStop=false };
        tile.SetFinalScore(Cell(row,"score1"),Cell(row,"score2"));
        AddSized(labDetail,tile); LoadTileLogos(tile,Cell(row,"logo1"),Cell(row,"logo2"));
        LabText(labDetail,"CONTEXTO · CITO",Cell(row,"tournament")+"\n"+Cell(row,"stage")+" · "+Cell(row,"format")+" · "+FormatValue(row,"status"),Violet);
        var fix=LabObject(row,"fix"); var live=LabObject(row,"telemetry");
        LabText(labDetail,"ÍNDICE FIX",fix.Count==0?"Aguardando leitura do fluxo.":BotLabel(Cell(fix,"level"))+" · "+Cell(fix,"score")+" pts\nUS$ "+Cell(fix,"volume")+" observados",Accent);
        LabText(labDetail,"MAPAS, VETO E JOGADORES",(live.Count==0?"Telemetria ao vivo indisponível.":Cell(live,"map")+" · round "+Cell(live,"round")+" · "+Cell(live,"score1")+"–"+Cell(live,"score2"))+"\n"+
            LabVeto(row)+"\n"+LabPlayers(row,live),Violet);
        AddSized(labDetail,Caption("CARTEIRAS · POLYMARKET",strong,Green));
        foreach(Row trade in Children(row,"wallets").Take(14))
        {
            string address=Cell(trade,"address"), alias=Cell(trade,"alias");
            var wallet=BotRow(alias=="–"?address:alias+(Cell(trade,"elite")=="True"?" · Elite":""),
                Cell(trade,"side")+"  ·  "+Cell(trade,"outcome")+"  ·  "+Cell(trade,"market"),
                "US$ "+Cell(trade,"value_usd")+"  ·  a "+Cell(trade,"price")+"  ·  "+FormatValue(trade,"at"));
            wallet.Click+=delegate { if (System.Text.RegularExpressions.Regex.IsMatch(address,"^0x[0-9a-fA-F]{40}$"))
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("https://polymarket.com/profile/"+address){UseShellExecute=true}); };
            AddSized(labDetail,wallet);
        }
        if (Children(row,"wallets").Length==0) AddSized(labDetail,Caption("Sem movimentações registradas neste jogo.",small,Muted));
        if (scroll>0) labDetail.AutoScrollPosition=new Point(0,scroll);
        DrawLabChat(row);
    }

    private static string LabVeto(Row row)
    {
        var steps=Children(row,"veto");
        return steps.Length==0?"Veto ainda indisponível":string.Join("  ·  ",steps.Take(7).Select(step=>{
            string map=Cell(step,"mapName"); if(map=="–") map=Cell(step,"map");
            return Cell(step,"action")+" "+map;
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
        Clear(labChat);
        AddSized(labChat,Caption("7x Intelligence",strong,Violet));
        foreach (string prompt in new[] { "Por que entrou?", "O que mudou?", "Quem entrou?", "Mapas e jogadores" })
        {
            string question=prompt;
            var select=Compact(question,question==labQuestion);
            select.Click+=delegate { labQuestion=question; DrawLabChat(row); };
            AddSized(labChat,select);
        }
        var history=Children(row,"history");
        var latest=history.FirstOrDefault(r=>Cell(r,"category")=="entrada_simulada") ?? history.FirstOrDefault();
        string answer;
        switch(labQuestion)
        {
            case "Quem entrou?":
                answer=string.Join("\n",Children(row,"wallets").Take(7).Select(w=>Cell(w,"outcome")+" · US$ "+Cell(w,"value_usd")+(Cell(w,"elite")=="True"?" · Elite":"")));
                break;
            case "Mapas e jogadores": answer=LabVeto(row)+"\n"+LabPlayers(row,LabObject(row,"telemetry")); break;
            case "O que mudou?": answer=string.Join("\n",history.Take(7).Select(h=>FormatValue(h,"observed_at")+" · "+BotLabel(Cell(h,"mode"))+" · "+BotLabel(Cell(h,"category")))); break;
            default:
                answer=latest==null?"O bot ainda não registrou uma análise desta partida.":BotLabel(Cell(latest,"category"))+"\n"+
                    string.Join("\n",Children(LabObject(latest,"details"),"evidence").Select(e=>"• "+Cell(e,"description")));
                break;
        }
        LabText(labChat,labQuestion,string.IsNullOrWhiteSpace(answer)?"Sem evidências registradas para essa pergunta.":answer,Green);
    }
}
