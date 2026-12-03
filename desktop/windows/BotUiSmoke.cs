using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal static class BotUiSmoke
{
    private const BindingFlags Instance = BindingFlags.Instance | BindingFlags.NonPublic;
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        using (var app = new SevenXWindow(new Uri("https://localhost/")))
        using (var host = new Form { ClientSize = new Size(1180,760), ShowInTaskbar=false })
        {
            var area = new Panel { Dock=DockStyle.Fill };
            host.Controls.Add(area);
            host.CreateControl();
            area.CreateControl();
            string now=DateTimeOffset.UtcNow.ToString("o");
            var wallet = new Row {{"address","0x1111111111111111111111111111111111111111"},{"alias","Carteira de teste"},{"last_activity_at",now}};
            Call(app,"RenderBotWallets",area,new Row[]{wallet},0,false);
            Check(area,"Abrir perfil na Polymarket");
            var ticket = new Row {{"fixture","Equipe A × Equipe B"},{"pick","Equipe B"},{"market","Série"},{"odds",1.9m},{"mode","pre_match"},
                {"state","win"},{"profit",16.2m},{"opened_at",now},{"closed_at",now},{"reason","Evidência de teste"}};
            Call(app,"RenderBotDaily",area,new Row[]{ticket});
            Check(area,"Hoje"); Check(area,"Equipe A × Equipe B");
            var match=new Row {{"id","04263214-1253-49ef-b119-4d8997bb6021"},{"team1","Equipe A"},{"team2","Equipe B"},{"status","live"},
                {"format","BO3"},{"tournament","Torneio de teste"},{"score1",1},{"score2",0}};
            Call(app,"RenderBotMatches",area,new Row[]{match},true);
            Check(area,"Mercados verificados");
            Call(app,"RenderBotLab",area,null,new Row[]{match});
            Call(app,"DrawLab",match);
            Check(area,"MAPAS, VETO E JOGADORES"); Check(area,"Por que entrou?");
        }
        Console.WriteLine("Resultados, carteiras e laboratório renderizaram com controles acessíveis.");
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
