using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed class SevenXApi : IDisposable
{
    private readonly HttpClient http;
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private string access;
    private string refresh;
    private DateTime expires;
    private readonly System.Threading.SemaphoreSlim renewal = new System.Threading.SemaphoreSlim(1);

    internal SevenXApi(Uri address)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false });
        http.BaseAddress = address;
        http.Timeout = TimeSpan.FromSeconds(20);
    }

    private async Task<string> Send(HttpMethod method, string path, Row body, string bearer)
    {
        using (HttpRequestMessage request = new HttpRequestMessage(method, path))
        {
            if (!String.IsNullOrEmpty(bearer))
                request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", bearer);
            if (body != null)
                request.Content = new StringContent(json.Serialize(body), System.Text.Encoding.UTF8, "application/json");
            using (HttpResponseMessage response = await http.SendAsync(request))
            {
                if (!response.IsSuccessStatusCode)
                {
                    if (response.StatusCode == HttpStatusCode.Unauthorized)
                        throw new InvalidOperationException("Sessão inválida. Entre novamente.");
                    if (response.StatusCode == HttpStatusCode.Forbidden)
                        throw new InvalidOperationException("Sua conta não tem acesso a esta área.");
                    if (response.StatusCode == HttpStatusCode.BadRequest && path.Contains("grant_type=password"))
                        throw new InvalidOperationException("Confira o e-mail e a senha da conta 7x.");
                    throw new InvalidOperationException("O servidor retornou o código " + (int)response.StatusCode + ".");
                }
                return await response.Content.ReadAsStringAsync();
            }
        }
    }

    private async Task StartSession(string grant, Row body)
    {
        Row token = json.Deserialize<Row>(await Send(HttpMethod.Post, "auth/v1/token?grant_type=" + grant, body, null));
        access = Convert.ToString(token["access_token"]);
        refresh = Convert.ToString(token["refresh_token"]);
        expires = DateTime.UtcNow.AddSeconds(Convert.ToDouble(token["expires_in"]) - 45);
    }

    internal Task SignIn(string email, string password)
    {
        return StartSession("password", new Row { { "email", email }, { "password", password } });
    }

    internal async Task<Row[]> Read(string path)
    {
        string token = await AccessToken();
        return json.Deserialize<Row[]>(await Send(HttpMethod.Get, "rest/v1/" + path, null, token));
    }

    internal async Task MarkRead(string id)
    {
        string token = await AccessToken();
        await Send(HttpMethod.Post, "rest/v1/rpc/sevenx_mark_notification_read", new Row { { "notice", id } }, token);
    }

    internal async Task DecideApproval(string id, bool approve)
    {
        string token = await AccessToken();
        await Send(HttpMethod.Post, "rest/v1/rpc/sevenx_decide_approval",
            new Row { { "account", id }, { "approved", approve } }, token);
    }

    internal async Task SignOut()
    {
        string token = await AccessToken();
        await Send(HttpMethod.Post, "auth/v1/logout?scope=local", null, token);
    }

    private async Task<string> AccessToken()
    {
        await renewal.WaitAsync();
        try
        {
            if (String.IsNullOrEmpty(access)) throw new InvalidOperationException("Entre com sua conta 7x.");
            if (DateTime.UtcNow >= expires)
                await StartSession("refresh_token", new Row { { "refresh_token", refresh } });
            return access;
        }
        finally { renewal.Release(); }
    }

    public void Dispose() { http.Dispose(); }
}

internal sealed class SevenXWindow : Form
{
    private static readonly Color Background = Color.FromArgb(15, 19, 29);
    private static readonly Color Surface = Color.FromArgb(23, 30, 44);
    private static readonly Color Ink = Color.FromArgb(235, 240, 250);
    private static readonly Color Subtle = Color.FromArgb(164, 177, 200);
    private static readonly Color Accent = Color.FromArgb(101, 224, 182);
    private readonly Uri address;
    private SevenXApi api;
    private readonly Panel content = new Panel();
    private ToolStripStatusLabel status;
    private readonly NotifyIcon tray = new NotifyIcon();
    private readonly Timer alerts = new Timer { Interval = 30000 };
    private readonly HashSet<string> known = new HashSet<string>();
    private bool primed;
    private bool polling;
    private int requestVersion;

    internal SevenXWindow(Uri address)
    {
        this.address = address;
        Text = "7x Intelligence";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10F);
        MinimumSize = new Size(940, 625);
        Size = new Size(1220, 770);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Background;
        ForeColor = Ink;
        tray.Icon = Icon;
        tray.Text = Text;
        tray.BalloonTipClicked += async delegate { Activate(); await ShowPage(Pages.Alerts); };
        alerts.Tick += async delegate { await PollAlerts(); };
        ShowLogin();
    }

    private static Label Label(string value, float size, Color color, bool bold)
    {
        return new Label { Text = value, ForeColor = color, AutoSize = true,
            Font = new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular),
            Margin = new Padding(0, 0, 0, 8) };
    }

    private static Button Button(string value, bool primary)
    {
        return new Button { Text = value, AutoSize = true, Height = 36, FlatStyle = FlatStyle.Flat,
            ForeColor = primary ? Background : Ink, BackColor = primary ? Accent : Surface,
            Cursor = Cursors.Hand, Padding = new Padding(10, 0, 10, 0), UseVisualStyleBackColor = false };
    }

    private void ClearControls()
    {
        if (content.Parent != null) content.Parent.Controls.Remove(content);
        while (Controls.Count > 0) Controls[0].Dispose();
        while (content.Controls.Count > 0) content.Controls[0].Dispose();
    }

    private void ShowLogin()
    {
        requestVersion++;
        alerts.Stop();
        tray.Visible = false;
        if (api != null) api.Dispose();
        api = null;
        known.Clear();
        primed = false;
        AcceptButton = null;
        ClearControls();
        TableLayoutPanel canvas = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 3, RowCount = 3 };
        canvas.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        canvas.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 440));
        canvas.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
        canvas.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        canvas.RowStyles.Add(new RowStyle(SizeType.Absolute, 370));
        canvas.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        FlowLayoutPanel card = new FlowLayoutPanel { Dock = DockStyle.Fill, BackColor = Surface,
            FlowDirection = FlowDirection.TopDown, WrapContents = false, Padding = new Padding(32) };
        Color field = Color.FromArgb(33, 43, 60);
        TextBox email = new TextBox { Width = 370, Margin = new Padding(0, 0, 0, 14), AccessibleName = "E-mail",
            BackColor = field, ForeColor = Ink, BorderStyle = BorderStyle.FixedSingle };
        TextBox password = new TextBox { Width = 370, Margin = new Padding(0, 0, 0, 14),
            AccessibleName = "Senha", UseSystemPasswordChar = true, BackColor = field, ForeColor = Ink,
            BorderStyle = BorderStyle.FixedSingle };
        Label message = Label("", 10, Subtle, false);
        Button signIn = Button("Entrar", true);
        card.Controls.AddRange(new Control[] { Label("7x Intelligence", 27, Ink, true),
            Label("Entre com sua conta 7x", 10, Subtle, false), Label("E-mail", 10, Ink, false), email,
            Label("Senha", 10, Ink, false), password, signIn, message });
        canvas.Controls.Add(card, 1, 1);
        Controls.Add(canvas);
        AcceptButton = signIn;
        email.Select();
        signIn.Click += async delegate
        {
            if (String.IsNullOrWhiteSpace(email.Text) || password.Text.Length == 0)
            {
                message.Text = "Preencha seu e-mail e sua senha.";
                return;
            }
            signIn.Enabled = false;
            message.Text = "Entrando…";
            SevenXApi session = new SevenXApi(address);
            try
            {
                await session.SignIn(email.Text.Trim(), password.Text);
                await session.Read("account_approvals?select=status&limit=1");
                if (IsDisposed) { session.Dispose(); return; }
                string account = email.Text.Trim();
                password.Clear();
                api = session;
                ShowDashboard(account);
                await Task.WhenAll(ShowPage(Pages.Matches), PollAlerts());
            }
            catch (Exception error)
            {
                session.Dispose();
                if (api == session) ShowLogin();
                if (!message.IsDisposed) message.Text = Explain(error);
            }
            finally { if (!signIn.IsDisposed) signIn.Enabled = true; }
        };
    }

    private static string Explain(Exception error)
    {
        if (error is HttpRequestException || error is TaskCanceledException)
            return "Não foi possível conectar ao 7x. Tente novamente.";
        return error is InvalidOperationException ? error.Message : "Não foi possível carregar os dados.";
    }

    private void ShowDashboard(string account)
    {
        AcceptButton = null;
        ClearControls();
        TableLayoutPanel layout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 4, ColumnCount = 1,
            Padding = new Padding(20, 16, 20, 10) };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 58));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 58));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 25));
        FlowLayoutPanel header = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
        Button exit = Button("Sair", false);
        exit.Click += async delegate
        {
            exit.Enabled = false;
            alerts.Stop();
            try { await api.SignOut(); }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { }
            catch (InvalidOperationException) { }
            if (!IsDisposed) ShowLogin();
        };
        Label accountLabel = Label(account, 10, Subtle, false);
        accountLabel.Margin = new Padding(18, 12, 10, 0);
        header.Controls.AddRange(new Control[] { Label("7x Intelligence", 24, Ink, true), accountLabel, exit });
        FlowLayoutPanel navigation = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false, AutoScroll = true };
        foreach (Page page in Pages.All)
        {
            Button item = Button(page.Title, false);
            item.Click += async delegate { await ShowPage(page); };
            navigation.Controls.Add(item);
        }
        content.Dock = DockStyle.Fill;
        StatusStrip footer = new StatusStrip { Dock = DockStyle.Fill, BackColor = Background, ForeColor = Subtle,
            SizingGrip = false };
        // The previous status strip owns its items, so each session gets a fresh item.
        status = new ToolStripStatusLabel { Text = "Conectado" };
        footer.Items.Add(status);
        layout.Controls.Add(header, 0, 0);
        layout.Controls.Add(navigation, 0, 1);
        layout.Controls.Add(content, 0, 2);
        layout.Controls.Add(footer, 0, 3);
        Controls.Add(layout);
        tray.Visible = true;
        alerts.Start();
    }

    private async Task ShowPage(Page page)
    {
        if (api == null || IsDisposed) return;
        SevenXApi session = api;
        int version = ++requestVersion;
        while (content.Controls.Count > 0) content.Controls[0].Dispose();
        TableLayoutPanel layout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 3, ColumnCount = 1 };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 49));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 33));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        FlowLayoutPanel heading = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false };
        Button reload = Button("Atualizar", false);
        reload.Click += async delegate { await ShowPage(page); };
        heading.Controls.AddRange(new Control[] { Label(page.Title, 22, Ink, true), reload });
        Label state = Label("Carregando…", 10, Subtle, false);
        layout.Controls.Add(heading, 0, 0);
        layout.Controls.Add(state, 0, 1);
        content.Controls.Add(layout);
        try
        {
            Row[] rows = await session.Read(Pages.QueryFor(page));
            if (version != requestVersion || IsDisposed) return;
            state.Text = rows.Length == 0 ? "Nenhum registro disponível para sua conta." : page.Detail + "  •  " + rows.Length;
            if (page == Pages.Matches && rows.Length == 0) state.Text = "Nenhuma próxima partida disponível no banco da VPS.";
            if (page == Pages.Simulation && rows.Length > 0)
            {
                int won = rows.Count(row => Equals(row["result"], "won"));
                int settled = won + rows.Count(row => Equals(row["result"], "lost"));
                decimal profit = rows.Where(row => row["profit"] != null).Sum(row => Convert.ToDecimal(row["profit"]));
                state.Text = String.Format(CultureInfo.GetCultureInfo("pt-BR"),
                    "{0} entradas simuladas · {1}/{2} acertos nas resolvidas · Saldo US$ {3:N2}", rows.Length, won, settled, profit);
            }
            DataGridView grid = CreateGrid(page, rows);
            layout.Controls.Add(grid, 0, 2);
            if (page == Pages.Admin)
            {
                foreach (bool approve in new[] { true, false })
                {
                    Button decide = Button(approve ? "Aprovar" : "Recusar", approve);
                    heading.Controls.Add(decide);
                    decide.Click += async delegate
                    {
                        if (grid.CurrentRow == null) return;
                        Row selected = rows[grid.CurrentRow.Index];
                        string name = Convert.ToString(selected["email"]);
                        if (MessageBox.Show(this, decide.Text + " o acesso de " + name + "?", Text,
                            MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
                        decide.Enabled = false;
                        try
                        {
                            await session.DecideApproval(Convert.ToString(selected["user_id"]), approve);
                            if (version == requestVersion) await ShowPage(page);
                        }
                        catch (Exception error) { if (!state.IsDisposed) state.Text = Explain(error); }
                        finally { if (!decide.IsDisposed) decide.Enabled = true; }
                    };
                }
            }
            if (page == Pages.Alerts)
                grid.CellDoubleClick += async delegate(object sender, DataGridViewCellEventArgs args)
                {
                    if (args.RowIndex < 0 || rows[args.RowIndex]["read_at"] != null) return;
                    try
                    {
                        await session.MarkRead(Convert.ToString(rows[args.RowIndex]["id"]));
                        if (version == requestVersion) await ShowPage(page);
                    }
                    catch (Exception error) { if (!state.IsDisposed) state.Text = Explain(error); }
                };
        }
        catch (Exception error) { if (!state.IsDisposed) state.Text = Explain(error); }
    }

    private static DataGridView CreateGrid(Page page, Row[] rows)
    {
        DataGridView grid = new DataGridView { Dock = DockStyle.Fill, ReadOnly = true, AllowUserToAddRows = false,
            AllowUserToDeleteRows = false, RowHeadersVisible = false, BackgroundColor = Surface, BorderStyle = BorderStyle.None,
            GridColor = Background, AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill,
            SelectionMode = DataGridViewSelectionMode.FullRowSelect, MultiSelect = false, EnableHeadersVisualStyles = false };
        grid.ColumnHeadersDefaultCellStyle.BackColor = Surface;
        grid.ColumnHeadersDefaultCellStyle.ForeColor = Accent;
        grid.ColumnHeadersHeight = 34;
        grid.DefaultCellStyle.BackColor = Surface;
        grid.DefaultCellStyle.ForeColor = Ink;
        grid.DefaultCellStyle.SelectionBackColor = Color.FromArgb(37, 62, 78);
        grid.DefaultCellStyle.SelectionForeColor = Ink;
        grid.AlternatingRowsDefaultCellStyle.BackColor = Color.FromArgb(27, 36, 52);
        grid.RowTemplate.Height = 33;
        foreach (Column column in page.Columns)
        {
            int index = grid.Columns.Add(column.Key, column.Label);
            grid.Columns[index].SortMode = DataGridViewColumnSortMode.NotSortable;
            grid.Columns[index].MinimumWidth = 75;
        }
        foreach (Row row in rows)
            grid.Rows.Add(page.Columns.Select(column => (object)FormatValue(row, column.Key)).ToArray());
        return grid;
    }

    private static string FormatValue(Row row, string key)
    {
        object value = row;
        foreach (string name in key.Split('.'))
        {
            Row child = value as Row;
            if (child == null || !child.TryGetValue(name, out value) || value == null) return "–";
        }
        string text = Convert.ToString(value, CultureInfo.GetCultureInfo("pt-BR"));
        DateTimeOffset date;
        if (text.Contains("T") && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out date))
            return date.ToLocalTime().ToString("dd/MM/yyyy HH:mm");
        if (value is bool) return (bool)value ? "Sim" : "Não";
        if (key == "profit") return Convert.ToDecimal(value).ToString("+0.00;-0.00;0.00", CultureInfo.GetCultureInfo("pt-BR"));
        if (key == "probability") return text + "%";
        if (key == "status" || key == "result" || key == "outcome" || key == "level")
        {
            switch (text)
            {
                case "upcoming": return "Agendada";
                case "live": return "Ao vivo";
                case "finished": return "Encerrada";
                case "cancelled": return "Cancelada";
                case "postponed": return "Adiada";
                case "approved": return "Aprovada";
                case "rejected": return "Recusada";
                case "won": return "Acerto";
                case "lost": return "Erro";
                case "void": return "Anulada";
                case "pending": return "Pendente";
                case "settled": return "Resolvido";
                case "atencao": return "Atenção";
                case "alta": return "Suspeita alta";
            }
        }
        return text;
    }

    private async Task PollAlerts()
    {
        if (api == null || polling || IsDisposed) return;
        SevenXApi session = api;
        polling = true;
        try
        {
            Row[] rows = await session.Read(Pages.Alerts.Query);
            if (api != session || IsDisposed) return;
            status.Text = "Conectado · notificações do Windows ativas";
            Row[] fresh = rows.Where(row => known.Add(Convert.ToString(row["id"])) && row["read_at"] == null).ToArray();
            if (primed && fresh.Length > 0)
            {
                string header = fresh.Length == 1 ? Convert.ToString(fresh[0]["title"]) : fresh.Length + " novos alertas";
                string body = fresh.Length == 1 ? Convert.ToString(fresh[0]["body"]) : "Abra a área de notificações do 7x.";
                tray.ShowBalloonTip(6000, header, String.IsNullOrWhiteSpace(body) ? "7x Intelligence" : body, ToolTipIcon.Info);
            }
            primed = true;
        }
        catch (Exception error)
        {
            if (api == session && !IsDisposed)
            {
                status.Text = "Alertas · " + Explain(error);
            }
        }
        finally { polling = false; }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            alerts.Dispose();
            tray.Dispose();
            if (api != null) api.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal sealed class Column
{
    internal readonly string Key, Label;
    internal Column(string key, string label) { Key = key; Label = label; }
}

internal sealed class Page
{
    internal readonly string Title, Query, Detail;
    internal readonly Column[] Columns;
    internal Page(string title, string query, string detail, params string[] fields)
    {
        Title = title;
        Query = query;
        Detail = detail;
        Columns = Enumerable.Range(0, fields.Length / 2).Select(i => new Column(fields[i * 2], fields[i * 2 + 1])).ToArray();
    }
}
