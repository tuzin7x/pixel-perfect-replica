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
        using (var host = new Form { ClientSize = new Size(1040,620), ShowInTaskbar=false,
            StartPosition=FormStartPosition.Manual,Location=new Point(-20000,-20000),BackColor=Color.FromArgb(12,13,19) })
        {
            var area = new Panel { Dock=DockStyle.Fill };
            host.Controls.Add(area);
            host.CreateControl();
            area.CreateControl();
            bool visual=Environment.GetEnvironmentVariable("SEVENX_VISUAL_CHECK")=="1";
            if(visual){host.Show();Application.DoEvents();}
            string now=DateTimeOffset.UtcNow.ToString("o");
            var wallet = new Row {{"address","0x1111111111111111111111111111111111111111"},{"alias","Carteira de teste"},{"last_activity_at",now}};
            Call(app,"RenderBotWallets",area,new Row[]{wallet},0,false);
            Check(area,"Abrir perfil na Polymarket");
            var ticket = new Row {{"fixture","Equipe A × Equipe B"},{"pick","Equipe B"},{"market","Série"},{"odds",2.0833333333333335},{"mode","pre_match"},
                {"state","win"},{"profit",16.2m},{"opened_at",now},{"closed_at",now},{"reason","Evidência de teste"}};
            Call(app,"RenderBotDaily",area,new Row[]{ticket});
            Check(area,"Hoje"); Check(area,"Equipe A × Equipe B");
            if (!Tree(area).Any(c=>(c.AccessibleName??"").Contains("odd 2.08 ·")))
                throw new InvalidOperationException("A odd deve ter duas casas decimais.");
            if(visual) Save(area,"resultados-visual-117");
            var match=new Row {{"id","04263214-1253-49ef-b119-4d8997bb6021"},{"team1","Equipe A"},{"team2","Equipe B"},{"status","live"},
                {"format","BO3"},{"tournament","Torneio de teste"},{"score1",1},{"score2",0},{"odds1",2.083333333},{"odds2",1.92},
                {"wallets",new[]{new Row{{"side","BUY"},{"outcome","Equipe A"},{"value_usd",1240.30},{"address","0x1111111111111111111111111111111111111111"}},
                    new Row{{"side","BUY"},{"outcome","Equipe B"},{"value_usd",843.90}}}}};
            Call(app,"RenderBotMatches",area,new Row[]{match},true);
            Check(area,"Mercados verificados");
            Call(app,"RenderBotLab",area,null,new Row[]{match});
            Call(app,"DrawLab",match);
            Check(area,"MAPAS, VETO E JOGADORES"); Check(area,"Por que entrou?");
            Check(area,"Fluxo recente");
            if(Tree(area).OfType<TextBox>().Any(text=>text.Multiline))
                throw new InvalidOperationException("O laboratório não deve usar rolagem dentro dos cartões.");
            if(visual) Save(area,"lab-visual-117");
        }
        Console.WriteLine("Resultados, carteiras e laboratório renderizaram com controles acessíveis.");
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
