using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed partial class SevenXWindow
{
    private const int PredictPageSize = 6;
    private Panel predictHost;
    private FlowLayoutPanel predictList, predictDetail;
    private Button predictActions, predictWatching, predictPrev, predictNext;
    private Label predictCount;
    private TextBox predictSearch;
    private Row[][] predictGroups = new Row[0][];
    private bool predictWatch;
    private int predictPage, predictEvidencePage;
    private string predictSelection, predictMode, predictListStamp, predictDetailStamp, predictQuery = "";

    private void RenderPredict(Panel area, Row[] rows)
    {
        predictGroups = rows.Where(row=>Cell(row,"id")!="–").GroupBy(row=>Cell(row,"id"))
            .Select(group=>group.OrderByDescending(row=>BoardDate(row,"observed_at")).ToArray()).ToArray();
        if(predictHost != area || predictList == null || predictList.IsDisposed)
        {
            Clear(area);
            predictHost = area;
            predictListStamp = predictDetailStamp = null;
            var layout = CreateLayout(2,1);
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,56));
            layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,44));
            var left = CreateLayout(1,4);
            left.Margin = new Padding(9,8,8,6);
            left.RowStyles.Add(new RowStyle(SizeType.Absolute,35));
            left.RowStyles.Add(new RowStyle(SizeType.Absolute,39));
            left.RowStyles.Add(new RowStyle(SizeType.Percent,100));
            left.RowStyles.Add(new RowStyle(SizeType.Absolute,32));
            var filters = CreateLayout(2,1);
            filters.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
            filters.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
            filters.RowStyles.Add(new RowStyle(SizeType.Percent,100));
            predictActions = Compact("Entradas e saídas", !predictWatch);
            predictWatching = Compact("Em análise", predictWatch);
            predictActions.Click += delegate { SelectPredictFilter(false); };
            predictWatching.Click += delegate { SelectPredictFilter(true); };
            predictActions.Dock = predictWatching.Dock = DockStyle.Fill;
            predictActions.AutoSize = predictWatching.AutoSize = false;
            predictActions.Margin = predictWatching.Margin = new Padding(2,1,5,4);
            filters.Controls.Add(predictActions,0,0);
            filters.Controls.Add(predictWatching,1,0);
            left.Controls.Add(filters,0,0);
            var field = new RoundPanel(9) { Dock=DockStyle.Top, Height=31, Surface=Raised, Outline=CardBorder, Padding=new Padding(10,7,9,2), Margin=new Padding(3,3,8,4) };
            predictSearch = new TextBox { Dock=DockStyle.Fill, BorderStyle=BorderStyle.None, BackColor=Raised,
                ForeColor=Ink, Font=regular, Text=predictQuery, AccessibleName="Buscar time no Predict" };
            field.Controls.Add(predictSearch);
            left.Controls.Add(field,0,1);
            SendMessage(predictSearch.Handle,0x1501,new IntPtr(1),"Buscar time ou campeonato…");
            predictSearch.TextChanged += delegate
            {
                predictQuery=predictSearch.Text.Trim(); predictPage=0; DrawPredict();
            };
            predictList=Flow(true); predictList.Padding=new Padding(2,0,2,0);
            left.Controls.Add(predictList,0,2);
            var pager = CreateLayout(3,1);
            pager.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,39));
            pager.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            pager.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,39));
            pager.RowStyles.Add(new RowStyle(SizeType.Percent,100));
            predictPrev=Compact("‹",false); predictNext=Compact("›",false);
            predictPrev.AccessibleName="Partidas anteriores"; predictNext.AccessibleName="Próximas partidas";
            predictPrev.Dock=predictNext.Dock=DockStyle.Fill;
            predictPrev.AutoSize=predictNext.AutoSize=false;
            predictPrev.Margin=predictNext.Margin=new Padding(2,1,2,1);
            predictCount=Caption("",small,Muted); predictCount.AutoSize=false;
            predictCount.Dock=DockStyle.Fill; predictCount.TextAlign=ContentAlignment.MiddleCenter;
            predictPrev.Click+=delegate{predictPage--;DrawPredict();};
            predictNext.Click+=delegate{predictPage++;DrawPredict();};
            pager.Controls.Add(predictPrev,0,0);pager.Controls.Add(predictCount,1,0);pager.Controls.Add(predictNext,2,0);
            left.Controls.Add(pager,0,3);
            predictDetail=Flow(true); predictDetail.Padding=new Padding(7,8,7,5); predictDetail.AutoScroll=true;
            layout.Controls.Add(left,0,0);layout.Controls.Add(predictDetail,1,0);area.Controls.Add(layout);
            predictList.SizeChanged+=delegate
            {
                if(predictHost==area&&!area.IsDisposed&&predictListStamp!=null)DrawPredict();
            };
        }
        DrawPredict();
    }

    private void SelectPredictFilter(bool watch)
    {
        if(predictWatch==watch)return;
        predictWatch=watch;predictPage=0;predictSelection=null;predictMode=null;predictEvidencePage=0;
        DrawPredict();
    }

    private static bool HasPredictAction(Row[] group)
    {
        return group.Any(row=>LabObject(row,"bank_position").Count>0||new[]{"entrada_simulada","venda_simulada","revisao_venda"}.Contains(Cell(row,"category")));
    }

    private static Row PredictPosition(Row[] group)
    {
        return group.Select(row=>LabObject(row,"bank_position")).FirstOrDefault(p=>p.Count>0)??new Row();
    }

    private static string PredictState(Row[] group)
    {
        var position=PredictPosition(group);
        if(position.Count>0)
        {
            switch(Cell(position,"state"))
            {
                case "win":return "Ganhou";
                case "loss":return "Perdeu";
                case "sell":return "Vendeu";
                case "void":return "Anulada";
                default:return "Entrada aberta";
            }
        }
        if(group.Any(row=>Cell(row,"category")=="venda_simulada"))return "Vendeu";
        if(HasPredictAction(group))return "Entrada registrada";
        if(group.Any(row=>Cell(row,"category")=="sinal_simulado"))return "Sinal em avaliação";
        return "Sem entrada";
    }

    private static Color PredictTone(string state)
    {
        if(state=="Ganhou"||state=="Entrada aberta"||state=="Entrada registrada")return Green;
        if(state=="Perdeu")return Red;
        if(state=="Vendeu")return Cyan;
        if(state=="Sinal em avaliação")return Amber;
        return Muted;
    }

    private static DateTimeOffset PredictTime(Row[] group)
    {
        var position=PredictPosition(group);
        return position.Count==0?BoardDate(group[0],"observed_at"):
            new[]{BoardDate(position,"closed_at"),BoardDate(position,"opened_at")}.Max();
    }

    private void DrawPredict()
    {
        PredictFilterLook(predictActions,!predictWatch);
        PredictFilterLook(predictWatching,predictWatch);
        var filtered=predictGroups.Where(group=>predictWatch!=HasPredictAction(group))
            .Where(group=>predictQuery.Length==0||PtBr.CompareInfo.IndexOf(
                Cell(group[0],"team1")+" "+Cell(group[0],"team2")+" "+Cell(LabObject(group[0],"context"),"event"),
                predictQuery,CompareOptions.IgnoreCase|CompareOptions.IgnoreNonSpace)>=0)
            .OrderByDescending(PredictTime).ToArray();
        int pageSize=Math.Max(1,Math.Min(PredictPageSize,predictList.Height/59));
        int last=Math.Max(0,(filtered.Length-1)/pageSize);
        predictPage=Math.Min(last,Math.Max(0,predictPage));
        var shown=filtered.Skip(predictPage*pageSize).Take(pageSize).ToArray();
        if(!shown.Any(group=>Cell(group[0],"id")==predictSelection))
        {
            predictSelection=shown.Length==0?null:Cell(shown[0][0],"id");
            predictMode=null;predictEvidencePage=0;
        }
        string stamp=snapshot.Serialize(shown.Select(g=>new[]{Cell(g[0],"id"),Cell(g[0],"team1"),Cell(g[0],"team2"),
            Cell(g[0],"logo1"),Cell(g[0],"logo2"),PredictState(g),PredictTime(g).ToString("o")}).ToArray())+"|"+predictSelection;
        if(stamp!=predictListStamp)
        {
            predictListStamp=stamp;
            RedrawTogether(predictList,delegate
            {
                Clear(predictList);
                foreach(var group in shown)
                {
                    var row=group[0];
                    string id=Cell(row,"id"),state=PredictState(group);
                    var card=new PredictFixture { A=Cell(row,"team1"),B=Cell(row,"team2"),State=state,Tone=PredictTone(state),
                        Timing=PredictTime(group)==DateTimeOffset.MinValue?"":PredictTime(group).ToOffset(TimeSpan.FromHours(-3)).ToString("HH:mm",PtBr),
                        Selected=id==predictSelection,Font=strong, InfoFont=small,Height=52,
                        Text=Cell(row,"team1")+" × "+Cell(row,"team2"), AccessibleName=Cell(row,"team1")+" contra "+Cell(row,"team2")+" · "+state };
                    card.Click+=delegate{if(predictSelection!=id){predictSelection=id;predictMode=null;predictEvidencePage=0;DrawPredict();}};
                    AddSized(predictList,card); card.Margin=new Padding(0,0,0,6);
                    LoadPredictLogos(card,row);
                }
                if(shown.Length==0)AddSized(predictList,Caption(predictWatch?"Nenhum jogo encontrado.":"Nenhuma entrada ou saída neste filtro.",small,Muted));
            });
        }
        predictPrev.Enabled=predictPage>0;predictNext.Enabled=predictPage<last;
        predictCount.Text=filtered.Length==0?"0 partidas":
            (predictPage*pageSize+1)+"–"+(predictPage*pageSize+shown.Length)+" de "+filtered.Length;
        DrawPredictDetail(shown.FirstOrDefault(g=>Cell(g[0],"id")==predictSelection));
    }

    private static void PredictFilterLook(Button control, bool active)
    {
        control.BackColor=active?Blend(Card,Accent,.14):Card;
        control.ForeColor=active?Color.White:Muted;
        control.FlatAppearance.MouseOverBackColor=Blend(Card,Accent,.20);
    }

    private void DrawPredictDetail(Row[] group)
    {
        var row=group==null?null:group.FirstOrDefault(r=>Cell(r,"mode")==predictMode)??group[0];
        var position=group==null?new Row():PredictPosition(group);
        string stamp=snapshot.Serialize(new object[]{row,position,predictEvidencePage,predictMode});
        if(stamp==predictDetailStamp)return;
        predictDetailStamp=stamp;
        RedrawTogether(predictDetail,delegate
        {
            Clear(predictDetail);
            if(row==null)
            {
                LabText(predictDetail,"Detalhes da partida",predictWatch?"Escolha uma partida para ver a análise do 7x.":"Abra Em análise para acompanhar jogos sem entrada.",Cyan);
                return;
            }
            var context=LabObject(row,"context");
            var title=string.Join(" · ",new[]{Cell(context,"event"),Cell(context,"stage"),Cell(context,"format")}.Where(value=>value!="–"));
            var state=PredictState(group);
            AddSized(predictDetail,Caption("Detalhes da partida",strong,Ink));
            var fixture=new PredictFixture { A=Cell(row,"team1"),B=Cell(row,"team2"),State="",Tone=Muted,
                Font=strong, InfoFont=small,Height=52,Text=Cell(row,"team1")+" × "+Cell(row,"team2"),TabStop=false };
            AddSized(predictDetail,fixture);LoadPredictLogos(fixture,row);
            if(title.Length>0) LabText(predictDetail,"Campeonato",title,Muted);
            if(position.Count>0)
            {
                string choice=Cell(position,"pick")+" · "+Cell(position,"market")+" · Odd "+DecimalOdd(position);
                if(Cell(position,"state")!="open")
                    choice+="\nResultado simulado: "+BotNumber(position,"profit").ToString("+0.00;-0.00;0.00",PtBr)+" USD";
                LabText(predictDetail,state,choice,PredictTone(state));
            }
            else
            {
                string summary=PredictExplanation(Cell(row,"category"),Cell(row,"mode"));
                LabText(predictDetail,HasPredictAction(group)?state:BotLabel(Cell(row,"mode")),summary,PredictTone(state));
            }
            if(group.Length>1||position.Count>0)
            {
                var tabs=Flow(false);tabs.Dock=DockStyle.None;tabs.Height=32;
                var evidence=position.Count>0?new[]{"position","pre_match","live","fix"}:new[]{"pre_match","live","fix"};
                foreach(var mode in evidence)
                {
                    if(mode!="position"&&!group.Any(r=>Cell(r,"mode")==mode))continue;
                    if(mode=="position"&&position.Count==0)continue;
                    var chip=Compact(mode=="position"?"Entrada / saída":BotLabel(mode),mode==(predictMode??(position.Count>0?"position":Cell(row,"mode"))));
                    chip.Click+=delegate{predictMode=mode;predictEvidencePage=0;DrawPredictDetail(group);};
                    tabs.Controls.Add(chip);
                }
                AddSized(predictDetail,tabs);
            }
            var source=position.Count>0&&(predictMode==null||predictMode=="position")?position:row;
            var reasons=PredictReasons(source);
            if(reasons.Length==0&&source==row&&Cell(row,"category")!="–")
                reasons=new[]{PredictExplanation(Cell(row,"category"),Cell(row,"mode"))};
            if(reasons.Length>0)
            {
                int page=Math.Min(Math.Max(0,predictEvidencePage),(reasons.Length-1)/3);
                string copy=string.Join("\n\n",reasons.Skip(page*3).Take(3).Select(line=>"• "+line));
                LabText(predictDetail,source==position?"Evidências da posição":"Evidências da análise",copy,Violet);
                if(reasons.Length>3)
                {
                    var pager=Flow(false);pager.Dock=DockStyle.None;pager.Height=30;
                    var previous=Compact("‹ Anteriores",false);var next=Compact("Mais evidências ›",false);
                    previous.Enabled=page>0;next.Enabled=(page+1)*3<reasons.Length;
                    previous.Click+=delegate{predictEvidencePage=page-1;DrawPredictDetail(group);};
                    next.Click+=delegate{predictEvidencePage=page+1;DrawPredictDetail(group);};
                    pager.Controls.AddRange(new Control[]{previous,next});AddSized(predictDetail,pager);
                }
            }
        });
    }

    private static string PredictExplanation(string category,string mode)
    {
        switch(category)
        {
            case "fix_sem_gatilho":return "O fluxo das carteiras não atingiu o critério de alerta Fix. Nenhuma entrada por esse modo.";
            case "modelo_indisponivel":return "Ainda faltam dados para estimar uma chance de vitória. O 7x acompanha a partida sem abrir entrada.";
            case "telemetria_indisponivel":return "O 7x aguarda um placar recente da CitoAPI para avaliar o jogo.";
            case "cotacao_indisponivel":return "Não havia preço ou liquidez suficiente para uma entrada na Polymarket.";
            case "sem_valor":return "A odd disponível não compensava o risco e as taxas segundo a análise do 7x.";
            case "divergencia_mercado":return "A diferença entre a estimativa e o preço do mercado ultrapassou o limite da estratégia.";
            case "sinais_divergentes":return "O fluxo e a análise esportiva apontaram para lados diferentes.";
            case "evidencia_indisponivel":return "O 7x ainda não registrou evidências suficientes para decidir.";
            case "sinal_simulado":return "O 7x identificou valor na odd. A entrada aparece quando é registrada na banca simulada.";
            default:return BotLabel(mode)+" · "+BotLabel(category);
        }
    }

    private static string[] PredictReasons(Row row)
    {
        return Cell(row,"reason").Replace("\r","").Split('\n').Select(line=>line.Trim().TrimStart('•',' '))
            .Where(line=>line.Length>0&&line!="–"&&line!="Aguardando dados suficientes para esta análise.")
            .Distinct().ToArray();
    }

    private async void LoadPredictLogos(PredictFixture card,Row row)
    {
        var assets=await Task.WhenAll(TeamImage(Cell(row,"logo1")),TeamImage(Cell(row,"logo2")));
        if(card.IsDisposed)return;
        card.LogoA=assets[0];card.LogoB=assets[1];card.Invalidate();
    }

    private sealed class PredictFixture : Button
    {
        internal string A,B,State,Timing;
        internal Font InfoFont;
        internal Color Tone;
        internal bool Selected;
        internal Image LogoA,LogoB;
        internal PredictFixture(){DoubleBuffered=true;Cursor=Cursors.Hand;}
        protected override void OnPaint(PaintEventArgs args)
        {
            var g=args.Graphics;
            g.Clear(Parent==null?Card:Parent.BackColor);
            if(Width<80||Height<30)return;
            bool hovering=ClientRectangle.Contains(PointToClient(Cursor.Position));
            Color fill=Selected?Blend(Card,Accent,.09):hovering?Raised:Card;
            LabSurface(g,ClientRectangle,fill,fill,Selected||Focused?Blend(CardBorder,Accent,.54):CardBorder);
            MatchTile.DrawLogo(g,LogoA,A,10,Height/2-9,18);
            MatchTile.DrawLogo(g,LogoB,B,34,Height/2-9,18);
            int badge=String.IsNullOrEmpty(State)?0:Math.Min(115,Width/3);
            TextRenderer.DrawText(g,A+" × "+B,Font,new Rectangle(61,0,Math.Max(1,Width-71-badge),Height),Ink,LabLine);
            if(badge>0)
            {
                int right=Width-badge-10;
                TextRenderer.DrawText(g,State,InfoFont,new Rectangle(right,5,badge,23),Tone,LabLine|TextFormatFlags.Right);
                TextRenderer.DrawText(g,Timing??"",InfoFont,new Rectangle(right,25,badge,19),Muted,LabLine|TextFormatFlags.Right);
            }
        }
    }
}
