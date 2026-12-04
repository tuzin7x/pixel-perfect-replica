using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal static class BotUiSmoke
{
    private const BindingFlags Instance = BindingFlags.Instance | BindingFlags.NonPublic;
    [STAThread]
    private static int Main()
    {
        try { Run(); return 0; }
        catch(Exception error) { Console.Error.WriteLine(error); return 1; }
    }
    private static void Run()
    {
        Application.EnableVisualStyles();
        using (var app = new SevenXWindow(new Uri("https://localhost/")))
        using (var host = new Form { ClientSize = new Size(1040,620), ShowInTaskbar=false,
            StartPosition=FormStartPosition.Manual,Location=new Point(-20000,-20000),BackColor=Color.FromArgb(12,13,19) })
        {
            var area = new Panel { Dock=DockStyle.Fill };
            host.Controls.Add(area);
            host.CreateControl();
            area.CreateControl();
            bool visual=Environment.GetEnvironmentVariable("SEVENX_VISUAL_CHECK")=="1";
            host.Show();Application.DoEvents();
            string now=DateTimeOffset.UtcNow.ToString("o");
            var wallet = new Row {{"address","0x1111111111111111111111111111111111111111"},{"alias","Carteira de teste"},{"last_activity_at",now}};
            Call(app,"RenderBotWallets",area,new Row[]{wallet},0,false);
            Check(area,"Abrir perfil na Polymarket");
            var ticket = new Row {{"fixture","Equipe A × Equipe B"},{"pick","Equipe B"},{"market","Série"},{"odds",2.0833333333333335},{"mode","pre_match"},
                {"state","win"},{"profit",16.2m},{"opened_at",now},{"closed_at",now},{"reason","Evidência de teste"}};
            var fix = new Row(ticket);
            fix["mode"]="fix"; fix["phase"]="live"; fix["state"]="loss"; fix["fixture"]="Equipe C × Equipe D";
            var sold = new Row(ticket);
            sold["state"]="sell"; sold["fixture"]="Equipe E × Equipe F";
            Call(app,"RenderBotDaily",area,new Row[]{ticket,fix,sold});
            Check(area,"Hoje"); Check(area,"Equipe A × Equipe B");
            Check(area,"Pré-match · 100% (1/1)"); Check(area,"Fix · 0% (0/1)");
            Click(area,"Fix · 0% (0/1)");
            Check(area,"Equipe C × Equipe D");
            if (Tree(area).Any(c=>c.Text=="Equipe A × Equipe B"))
                throw new InvalidOperationException("O filtro Fix deve usar o modo de entrada.");
            Click(area,"Todos · 50% (1/2)");
            if (!Tree(area).Any(c=>(c.AccessibleName??"").Contains("odd 2.08 ·")))
                throw new InvalidOperationException("A odd deve ter duas casas decimais.");
            if(visual) Save(area,"resultados-visual-117");
            var match=new Row {{"id","04263214-1253-49ef-b119-4d8997bb6021"},{"team1","Equipe A"},{"team2","Equipe B"},{"status","live"},
                {"format","BO3"},{"tournament","Torneio de teste"},{"score1",1},{"score2",0},{"odds1",2.083333333},{"odds2",1.92},
                {"series_flow",new Row{{"side1",1240.30},{"side2",843.90},{"count",2},{"mapped",2},{"wallets",2}}},
                {"wallets",new[]{new Row{{"side","BUY"},{"outcome","Equipe A"},{"value_usd",1240.30},{"address","0x1111111111111111111111111111111111111111"}},
                    new Row{{"side","BUY"},{"outcome","Equipe B"},{"value_usd",843.90}}}}};
            Call(app,"RenderBotMatches",area,new Row[]{match},true);
            Check(area,"Mercados verificados");
            Call(app,"RenderBotLab",area,null,new Row[]{match});
            Call(app,"DrawLab",match);
            Check(area,"MAPAS, VETO E JOGADORES"); Check(area,"Por que entrou?");
            Check(area,"Compras no mercado da série"); Check(area,"Indícios"); Check(area,"Elite");
            if(Tree(area).OfType<TextBox>().Any(text=>text.Multiline))
                throw new InvalidOperationException("O laboratório não deve usar rolagem dentro dos cartões.");
            var draft=new Row(match);
            draft["veto"]=new[]{
                new Row{{"order",2},{"action","pick"},{"teamName","Equipe A"},{"map","dust2"}},
                new Row{{"order",1},{"action","ban"},{"teamName","Equipe B"},{"map","inferno"}},
                new Row{{"order",3},{"action","decider"},{"map","cache"}}
            };
            draft["series_maps"]=new[]{new Row{{"slot",1},{"map","dust2"},{"status","finished"},{"score1",13},{"score2",9}}};
            string veto=(string)typeof(SevenXWindow).GetMethod("LabVeto",BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,new object[]{draft});
            if(!veto.StartsWith("1. Equipe B baniu Inferno.")||!veto.Contains("Equipe A escolheu Dust II")||!veto.Contains("Cache ficou como decisivo"))
                throw new InvalidOperationException("O veto oficial deve manter ordem, times e ações.");
            string maps=(string)typeof(SevenXWindow).GetMethod("LabMapList",BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,new object[]{draft});
            if(!maps.Contains("Mapa 1 · Dust II · Encerrado · 13–9"))
                throw new InvalidOperationException("A lista do Laboratório deve mostrar o placar do mapa oficial.");
            if(visual) Save(area,"lab-visual-117");
            var analyzed=new Row {{"id","fixture-predict"},{"team1","Equipe A"},{"team2","Equipe B"},{"mode","live"},
                {"category","modelo_indisponivel"},{"context",new Row{{"event","Copa de teste"},{"format","BO3"}}},
                {"reason","Round 1 · Placar 0–0"},{"observed_at",now}};
            var positioned=new Row(analyzed);
            positioned["mode"]="pre_match"; positioned["category"]="entrada_simulada";
            positioned["bank_position"]=new Row {{"pick","Equipe B"},{"market","Série"},{"odds",2.0833333333},{"state","open"},
                {"opened_at",now},{"reason","Chance do modelo acima do custo."}};
            var watching=new Row(analyzed);
            watching["id"]="fixture-watch"; watching["team1"]="Equipe C";
            Call(app,"RenderPredict",area,new Row[]{analyzed,positioned,watching});
            var fixtures=Tree(area).OfType<Button>().Count(control=>(control.AccessibleName??"").Contains("Equipe A contra Equipe B"));
            if(fixtures!=1)throw new InvalidOperationException("O Predict deve listar uma vez cada partida.");
            Check(area,"Detalhes da partida"); Check(area,"Evidências da posição");
            if(visual) Save(area,"predict-visual-119");
        }
        CheckNavigation();
        Console.WriteLine("Resultados, carteiras e laboratório renderizaram com controles acessíveis.");
    }
    private static void CheckNavigation()
    {
        AppDomain.CurrentDomain.FirstChanceException+=delegate(object sender,System.Runtime.ExceptionServices.FirstChanceExceptionEventArgs args)
        {
            if(args.Exception.StackTrace!=null&&args.Exception.StackTrace.Contains("SevenXWindow"))
                Console.Error.WriteLine(args.Exception);
        };
        var url=new Uri("https://7x.test/");
        using(var session=new SevenXApi(url,new NavigationBackend()))
        using(var window=new SevenXWindow(url))
        {
            Task.Run(()=>session.SignIn("navigation@example.test","fixture")).GetAwaiter().GetResult();
            typeof(SevenXWindow).GetField("api",Instance).SetValue(window,session);
            window.StartPosition=FormStartPosition.Manual; window.Location=new Point(-20000,-20000);
            window.ShowInTaskbar=false; window.Show();
            Call(window,"ShowDashboard","navigation@example.test",true);
            Click(window,"Operações");
            Pump(()=>Tree(window).Any(x=>x.Visible&&x.Text.Contains("Carteira Integrada 001")), "lista de carteiras com 100 registros");
            Click(window,"Próxima");
            Pump(()=>Tree(window).Any(x=>x.Visible&&x.Text.Contains("Carteira Integrada 016")), "página seguinte de carteiras");
            foreach(var name in new[]{"Movimentações","Posições","Ao vivo","Resultados","Partidas encerradas","Com mercado na Polymarket",
                "Fixers","Carteira elite","Sugestões de carteiras","7x Predict","Notificações","Ajustes","Operações"})
            {
                Click(window,name);
                Application.DoEvents();
                if(window.IsDisposed||!window.Visible)throw new InvalidOperationException("Navegação fechou o 7x em "+name);
            }
            try { Pump(()=>Tree(window).Any(x=>x.Visible&&x.Text.Contains("Carteira Integrada")), "retorno para Operações"); }
            catch
            {
                Console.Error.WriteLine(String.Join(" | ",Tree(window).Where(x=>x.Visible && !String.IsNullOrEmpty(x.Text)).Select(x=>x.Text).Take(30)));
                throw;
            }
        }
    }
    private static void Click(Control root,string name)
    {
        Tree(root).OfType<Button>().First(x=>x.Visible&&(x.AccessibleName==name||x.Text==name)).PerformClick();
    }
    private static void Pump(Func<bool> complete,string description)
    {
        var start=DateTime.UtcNow;
        while(!complete())
        {
            if(DateTime.UtcNow-start>TimeSpan.FromSeconds(5))throw new InvalidOperationException(description);
            Application.DoEvents();
            Thread.Sleep(10);
        }
    }
    private sealed class NavigationBackend : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken cancellationToken)
        {
            string path=request.RequestUri.AbsolutePath;
            string data="[]";
            if(path.EndsWith("/token",StringComparison.Ordinal))
                data="{\"access_token\":\"fixture\",\"refresh_token\":\"fixture\",\"expires_in\":3600}";
            else if(path.EndsWith("/wallet_addresses",StringComparison.Ordinal))
                data=new JavaScriptSerializer().Serialize(Enumerable.Range(1,100).Select(i=>new Row {
                    {"address","0x"+i.ToString("x40")},{"alias","Carteira Integrada "+i.ToString("000")},{"is_watched",i%2==0},
                    {"last_activity_at",DateTimeOffset.UtcNow.ToString("o")} }).ToArray());
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK){Content=new StringContent(data)});
        }
    }
    private static void Save(Control area,string name)
    {
        area.PerformLayout();
        Application.DoEvents();
        using(var image=new Bitmap(area.Width,area.Height))
        {
            area.DrawToBitmap(image,area.ClientRectangle);
            image.Save("work/"+name+".png");
        }
    }
    private static void Call(SevenXWindow app,string method,params object[] args) { typeof(SevenXWindow).GetMethod(method,Instance).Invoke(app,args); }
    private static void Check(Control parent,string find)
    {
        if (!Tree(parent).Any(c=>c.Text.IndexOf(find,StringComparison.OrdinalIgnoreCase)>=0))
            throw new InvalidOperationException("Controle ausente: "+find);
    }
    private static System.Collections.Generic.IEnumerable<Control> Tree(Control c)
    {
        yield return c;
        foreach(Control child in c.Controls) foreach(Control item in Tree(child)) yield return item;
    }
}
