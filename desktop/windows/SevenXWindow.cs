using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed partial class SevenXWindow : Form
{
    // Same tokens as the 7x web app (src/styles.css): near-black surfaces, one red accent, no purple.
    private static readonly Color Canvas = Color.FromArgb(8, 9, 12);          // --background
    private static readonly Color Rail = Color.FromArgb(12, 13, 17);          // --sidebar
    private static readonly Color Card = Color.FromArgb(17, 19, 24);          // --card
    private static readonly Color Raised = Color.FromArgb(23, 25, 30);        // --surface-raised
    private static readonly Color Line = Color.FromArgb(41, 44, 52);          // --border
    private static readonly Color Ink = Color.FromArgb(246, 246, 247);        // --foreground
    private static readonly Color Muted = Color.FromArgb(161, 165, 175);      // --muted-foreground
    private static readonly Color SidebarInk = Color.FromArgb(197, 200, 208); // --sidebar-foreground
    private static readonly Color Accent = Color.FromArgb(229, 23, 63);       // --primary
    private static readonly Color Glow = Color.FromArgb(255, 77, 109);        // --primary-glow / --ring
    private static readonly Color Violet = Glow;                              // legacy name: focus and highlight color
    private static readonly Color Active = Color.FromArgb(43, 15, 24);        // red-tinted selection
    private static readonly Color Green = Color.FromArgb(54, 211, 152);       // --success
    private static readonly Color Cyan = Color.FromArgb(96, 165, 250);        // --info
    private static readonly Color Amber = Color.FromArgb(248, 186, 99);       // --warning
    private static readonly Color Red = Color.FromArgb(239, 79, 88);          // --destructive
    private static readonly Color SideA = Color.FromArgb(255, 136, 92);       // --team-a
    private static readonly Color SideB = Color.FromArgb(116, 169, 237);      // --team-b
    private static readonly Color CardBorder = Color.FromArgb(34, 37, 44);    // --sidebar-border
    private static readonly CultureInfo PtBr = CultureInfo.GetCultureInfo("pt-BR");
    private readonly Font regular = SiteFonts.Sans(10);
    private readonly Font small = SiteFonts.Sans(9);
    private readonly Font strong = SiteFonts.Strong(10);
    private readonly Font title = SiteFonts.Strong(23);
    private readonly Font metric = SiteFonts.Strong(22);
    private readonly Font mono = SiteFonts.Mono(8);
    private readonly Font hero = SiteFonts.Strong(26);
    private readonly Func<SevenXApi> openSession;
    private readonly bool updatesEnabled;
    private readonly NotifyIcon tray = new NotifyIcon();
    private readonly Timer poll = new Timer { Interval = 30000 };
    private readonly Timer liveTick = new Timer { Interval = 250 };
    private readonly Timer updateTick = new Timer { Interval = 30000 };
    private AppUpdate availableUpdate;
    private Button updateButton;
    private bool checkingUpdate, installingUpdate;
    private readonly JavaScriptSerializer snapshot = new JavaScriptSerializer();
    private readonly HashSet<string> known = new HashSet<string>();
    private readonly Dictionary<Section, Button> links = new Dictionary<Section, Button>();
    private SevenXApi api;
    private Panel body;
    private Label connection;
    private ToolbarIcon alertsIcon;
    private readonly Font tag = SiteFonts.Mono(7F);
    private readonly ToolTip toolbarTips = new ToolTip();
    private Section active;
    private Page current;
    private int requestVersion;
    private bool primed;
    private bool polling;
    private System.Threading.CancellationTokenSource liveStop;
    private bool liveConnected, liveDirty, reading, matchDeltas;
    private DateTime lastRead;
    private Panel visibleArea;
    private TextBox visibleSearch;
    private string visibleData;
    private int pageOffset;
    private readonly Dictionary<string, Row[]> pageCache = new Dictionary<string, Row[]>();
    private readonly Dictionary<string, Task<Row[]>> pageReads = new Dictionary<string, Task<Row[]>>();
    private bool gotBoard;
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr option, string value);
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    private sealed class Section
    {
        internal readonly string Name, Subtitle, Symbol;
        internal readonly Page[] Tabs;
        internal Section(string name, string subtitle, string symbol, params Page[] tabs)
        { Name = name; Subtitle = subtitle; Symbol = symbol; Tabs = tabs; }
    }

    private static readonly Section Home = new Section("Ao vivo", "Partidas de CS2 com mercado na Polymarket.", "●");
    private static readonly Section Games = new Section("Resultados", "Palpites do bot, partidas encerradas e mercados analisados.", "▤",
        Pages.BotDaily, Pages.BotFinished, Pages.BotMarkets);
    private static readonly Section Fixers = new Section("Fixers", "Jogos, leitura do dinheiro, alertas e carteiras numa tela só.", "◈",
        Pages.BotFix, Pages.Alerts, Pages.Simulation, Pages.Fix, Pages.Wallets, Pages.Elite, Pages.Movements, Pages.BotLab);
    private static readonly Section Operations = new Section("Operações", "Posições acompanhadas e análise de copytrade.", "▣",
        Pages.Positions, Pages.SimilarWallets);
    // Como no site, o 7x Predict saiu do menu: abre pelo selo do Bot 7x no topo.
    private static readonly Section Predict = new Section("7x Predict", "Análises do Bot 7x.", "↗", Pages.Bot, Pages.ML);
    private static readonly Section Settings = new Section("Ajustes", "Fontes, coleta e aprovação de contas.", "⚙", Pages.DataStatus, Pages.Admin);
    private static readonly Section Alerts = Fixers;
    private static readonly Section[] Sections = { Home, Games, Fixers, Operations, Predict, Settings };
    private static readonly Dictionary<Page, string> TabNames = new Dictionary<Page, string> {
        { Pages.BotFix, "Ao vivo" }, { Pages.Alerts, "Alertas" }, { Pages.Simulation, "Resultados" }, { Pages.Fix, "Radar" },
        { Pages.Wallets, "Carteiras" }, { Pages.Elite, "Carteira elite" }, { Pages.Movements, "Fluxo do dinheiro" }, { Pages.BotLab, "Sinais" },
        { Pages.Positions, "Posições" }, { Pages.SimilarWallets, "Copytrade (análise)" },
        { Pages.Bot, "Previsões" }, { Pages.ML, "Histórico e testes" },
        { Pages.DataStatus, "Terminal e coleta" }, { Pages.Admin, "Administração" } };
    private static string TabName(Page page) { string name; return TabNames.TryGetValue(page, out name) ? name : page.Title; }

    internal SevenXWindow(Uri address, Func<SevenXApi> openSession = null, bool updatesEnabled = false)
    {
        this.openSession = openSession ?? (() => new SevenXApi(address));
        this.updatesEnabled = updatesEnabled;
        Text = "7x Intelligence";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MinimumSize = new Size(990, 690);
        Size = new Size(1300, 820);
        AutoScaleMode = AutoScaleMode.Dpi;
        StartPosition = FormStartPosition.CenterScreen;
        KeyPreview = true;
        KeyDown += delegate(object sender, KeyEventArgs e)
        {
            if (e.Control && e.KeyCode == Keys.K && dashboardSearch != null && !dashboardSearch.IsDisposed)
            {
                dashboardSearch.Focus();
                dashboardSearch.SelectAll();
                e.SuppressKeyPress = true;
            }
        };
        HandleCreated += delegate { int dark = 1; DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int)); };
        Font = regular;
        BackColor = Canvas;
        ForeColor = Ink;
        tray.Icon = Icon;
        tray.Text = Text;
        tray.BalloonTipClicked += async delegate { WindowState = FormWindowState.Normal; Activate(); await Navigate(Alerts, Pages.Alerts); };
        poll.Tick += async delegate { await PollAlerts(); };
        liveTick.Tick += async delegate
        {
            Task lease = IsShowingMatch(visibleArea) ? matchRoom.Watch() : Task.FromResult(false);
            await Task.WhenAll(RefreshLive(), lease);
        };
        ShowLogin();
        if (updatesEnabled)
        {
            Shown += async delegate { updateTick.Start(); await CheckForUpdate(); };
            updateTick.Tick += async delegate { await CheckForUpdate(); };
        }
    }

    private Label Caption(string value, Font font, Color color)
    {
        return new Label { Text = value, Font = font, ForeColor = color, AutoSize = true,
            Margin = new Padding(0), BackColor = Color.Transparent };
    }

    private Button Action(string label, bool primary)
    {
        Button button = new RoundButton { Text = label, Font = strong, AutoSize = true, Height = 42,
            Padding = new Padding(15, 0, 15, 0), Margin = new Padding(0, 0, 8, 0),
            FlatStyle = FlatStyle.Flat, ForeColor = primary ? Color.White : Ink, BackColor = primary ? Accent : Raised,
            UseVisualStyleBackColor = false, Cursor = Cursors.Hand };
        button.FlatAppearance.BorderSize = primary ? 0 : 1;
        button.FlatAppearance.BorderColor = Line;
        button.FlatAppearance.MouseOverBackColor = primary ? Glow : Color.FromArgb(36, 37, 44);
        button.FlatAppearance.MouseDownBackColor = primary ? Color.FromArgb(190, 16, 50) : Rail;
        return button;
    }

    private static TableLayoutPanel CreateLayout(int columns, int rows)
    {
        return new TableLayoutPanel { ColumnCount = columns, RowCount = rows, Dock = DockStyle.Fill,
            Margin = new Padding(0), GrowStyle = TableLayoutPanelGrowStyle.FixedSize };
    }

    private static FlowLayoutPanel Flow(bool vertical)
    {
        var flow = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false, Margin = new Padding(0),
            FlowDirection = vertical ? FlowDirection.TopDown : FlowDirection.LeftToRight };
        if (vertical) DarkScrollbars(flow);
        return flow;
    }

    [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)]
    private static extern int SetWindowTheme(IntPtr window, string application, string idList);

    // Barras de rolagem escuras do próprio Windows (mesmo tema do Explorador no modo escuro).
    private static void DarkScrollbars(Control control)
    {
        EventHandler apply = delegate { try { SetWindowTheme(control.Handle, "DarkMode_Explorer", null); } catch (DllNotFoundException) { } catch (EntryPointNotFoundException) { } };
        if (control.IsHandleCreated) apply(control, EventArgs.Empty);
        control.HandleCreated += apply;
    }

    private static void Clear(Control parent)
    {
        while (parent.Controls.Count > 0) parent.Controls[0].Dispose();
    }

    private PictureBox BrandIcon(int size)
    {
        Bitmap bitmap;
        using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("SevenX.Brand.png"))
        {
            if (resource == null) bitmap = Icon.ToBitmap();
            else using (Image source = Image.FromStream(resource)) bitmap = new Bitmap(source);
        }
        PictureBox image = new PictureBox { Size = new Size(size, size), SizeMode = PictureBoxSizeMode.Zoom,
            Margin = new Padding(0, 0, 12, 0), Image = bitmap };
        image.Disposed += delegate { image.Image.Dispose(); };
        return image;
    }

    private async Task CheckForUpdate()
    {
        if (checkingUpdate || installingUpdate || IsDisposed) return;
        checkingUpdate = true;
        try
        {
            availableUpdate = await AppUpdate.Check();
            RenderUpdateButton();
        }
        catch (Exception error)
        {
            if (error is OutOfMemoryException) throw;
            // A release check runs alongside sign-in and never prevents it.
        }
        finally { checkingUpdate = false; }
    }

    private void AddUpdateButton(FlowLayoutPanel host, bool dashboard)
    {
        if (!updatesEnabled) return;
        updateButton = Action("Atualizar 7x", true);
        updateButton.Margin = dashboard ? new Padding(0, 2, 10, 0) : new Padding(0, 8, 0, 0);
        updateButton.MinimumSize = new Size(136, 34);
        updateButton.Visible = false;
        updateButton.Click += async delegate
        {
            AppUpdate release = availableUpdate;
            if (release == null || installingUpdate) return;
            installingUpdate = true;
            RenderUpdateButton();
            try
            {
                await release.Launch();
                if (!IsDisposed) Close();
            }
            catch (Exception error)
            {
                if (error is OutOfMemoryException) throw;
                if (!IsDisposed)
                    MessageBox.Show(this, "Atualização pendente. " + Explain(error), Text,
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            finally
            {
                installingUpdate = false;
                RenderUpdateButton();
            }
        };
        host.Controls.Add(updateButton);
        RenderUpdateButton();
    }

    private void RenderUpdateButton()
    {
        if (IsDisposed || updateButton == null || updateButton.IsDisposed) return;
        updateButton.Visible = installingUpdate || availableUpdate != null;
        updateButton.Enabled = !installingUpdate;
        updateButton.Text = installingUpdate ? "Atualizando…" : "Atualizar 7x";
        if (availableUpdate != null)
            toolbarTips.SetToolTip(updateButton, "Instalar a versão " + availableUpdate.Version);
    }

    private void ShowLogin()
    {
        requestVersion++;
        poll.Stop();
        StopLive();
        ReleaseMatchRoom();
        tray.Visible = false;
        if (api != null) api.Dispose();
        api = null;
        known.Clear();
        primed = false;
        links.Clear();
        AcceptButton = null;
        Clear(this);
        RememberedSignIn saved = RememberedSignIn.Load();
        TextBox email, password;
        Control emailField = LoginField("E-mail", false, out email);
        Control passwordField = LoginField("Senha", true, out password);
        if (saved != null) email.Text = saved.Email;
        Button signIn = Action(saved == null ? "Entrar" : "Continuar", true);
        signIn.AutoSize = false;
        signIn.Size = new Size(400, 46);
        signIn.BackColor = Color.White;
        signIn.ForeColor = Color.FromArgb(9, 9, 11);
        signIn.FlatAppearance.MouseOverBackColor = Color.FromArgb(228, 228, 231);
        signIn.FlatAppearance.MouseDownBackColor = Color.FromArgb(212, 212, 216);
        signIn.Margin = new Padding(0, 6, 0, 8);
        CheckBox remember = new CheckBox { Text = "Lembrar neste PC", Checked = saved != null,
            ForeColor = Muted, Font = small, AutoSize = true, Margin = new Padding(0, 0, 0, 4) };
        Label message = Caption("", small, Violet);
        message.MaximumSize = new Size(400, 40);
        FlowLayoutPanel form = Flow(true);
        form.Controls.AddRange(new[] { (Control)emailField, passwordField, remember, signIn, message });
        RoundPanel loginCard = new RoundPanel(22) { Size = new Size(448, 300), Surface = Color.FromArgb(14, 15, 20),
            Outline = Color.FromArgb(63, 63, 70), Padding = new Padding(24, 22, 24, 12), Margin = new Padding(0),
            OutlineStops = new[] { Color.FromArgb(120, 40, 56), Color.FromArgb(63, 63, 70), Color.FromArgb(24, 24, 27) } };
        loginCard.Controls.Add(form);
        form.Dock = DockStyle.Fill;
        LoginStage stage = new LoginStage { Dock = DockStyle.Fill };
        stage.Card = loginCard;
        Controls.Add(stage);
        AcceptButton = signIn;
        AddUpdateButton(form, false);
        ActiveControl = saved == null ? (Control)email : signIn;
        EventHandler updateAction = delegate
        {
            if (signIn.Enabled) signIn.Text = CanResume(saved, email.Text, password.Text, remember.Checked) ? "Continuar" : "Entrar";
        };
        email.TextChanged += updateAction;
        password.TextChanged += updateAction;
        remember.CheckedChanged += delegate
        {
            if (!remember.Checked && saved != null)
            {
                saved = null;
                message.Text = TryForget() ? "Sessão salva removida." : "Não foi possível remover a sessão deste PC.";
            }
            updateAction(remember, EventArgs.Empty);
        };
        signIn.Click += async delegate
        {
            string account = email.Text.Trim();
            bool resume = CanResume(saved, account, password.Text, remember.Checked);
            if (String.IsNullOrWhiteSpace(account) || !resume && String.IsNullOrEmpty(password.Text))
            {
                message.Text = "Preencha seu e-mail e sua senha.";
                return;
            }
            signIn.Enabled = false;
            signIn.Text = "Entrando…";
            email.ReadOnly = true;
            password.ReadOnly = true;
            remember.Enabled = false;
            message.Text = "";
            SevenXApi session = openSession();
            try
            {
                if (resume) await session.Resume(saved.RefreshToken);
                else await session.SignIn(account, password.Text);
                await session.Read("account_approvals?select=status&limit=1");
                if (IsDisposed) { session.Dispose(); return; }
                bool stored = !remember.Checked || TryRemember(account, session.RefreshToken);
                if (remember.Checked)
                    session.RefreshTokenChanged += token => TryRemember(account, token);
                password.Clear();
                api = session;
                ShowDashboard(account, stored);
                Task firstRender = Navigate(Home, null);
                StartLive(session);
                WarmMatchRoom();
                WarmDestinationPages(session);
                await Task.WhenAll(firstRender, PollAlerts());
            }
            catch (Exception error)
            {
                session.Dispose();
                if (api == session) ShowLogin();
                if (error is SavedSessionExpiredException)
                {
                    saved = null;
                    TryForget();
                    if (!password.IsDisposed) password.Focus();
                }
                if (!message.IsDisposed) message.Text = Explain(error);
            }
            finally
            {
                if (!signIn.IsDisposed)
                {
                    signIn.Enabled = true;
                    email.ReadOnly = false;
                    password.ReadOnly = false;
                    remember.Enabled = true;
                    updateAction(signIn, EventArgs.Empty);
                }
            }
        };
    }

    private static bool CanResume(RememberedSignIn saved, string email, string password, bool remember)
    {
        return saved != null && remember && String.IsNullOrEmpty(password) &&
            String.Equals(saved.Email, email.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    private static bool TryRemember(string account, string token)
    {
        try { RememberedSignIn.Save(account, token); return true; }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (CryptographicException) { return false; }
    }

    private static bool TryForget()
    {
        ForgetCache();
        try { RememberedSignIn.Forget(); return true; }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    private Control LoginField(string fieldName, bool secret, out TextBox editor)
    {
        TableLayoutPanel field = CreateLayout(1, 2);
        field.Dock = DockStyle.None;
        field.Size = new Size(400, 71);
        field.Margin = new Padding(0, 0, 0, 6);
        field.RowStyles.Add(new RowStyle(SizeType.Absolute, 23));
        field.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        field.Controls.Add(Caption(fieldName.ToUpper(PtBr), mono, Muted), 0, 0);
        RoundPanel border = new RoundPanel(11) { Dock = DockStyle.Fill, Surface = Raised, Outline = Line,
            Margin = new Padding(0, 0, 0, 5), Padding = new Padding(13, 11, 13, 6) };
        editor = new TextBox { Dock = DockStyle.Fill, AccessibleName = fieldName, UseSystemPasswordChar = secret,
            BorderStyle = BorderStyle.None, ForeColor = Ink, BackColor = Raised, Font = regular };
        editor.Enter += delegate { border.Outline = Violet; border.Invalidate(); };
        editor.Leave += delegate { border.Outline = Line; border.Invalidate(); };
        border.Controls.Add(editor);
        field.Controls.Add(border, 0, 1);
        return field;
    }

    private void ShowDashboard(string account, bool stored)
    {
        AcceptButton = null;
        Clear(this);
        links.Clear();
        pageCache.Clear();
        pageReads.Clear();
        gotBoard = false;
        liveBoard = new Row[0];
        recentResults = new Row[0];
        currentRanks.Clear();
        rankingChecked = recentChecked = DateTime.MinValue;
        selectedMatch = selectedTournament = boardQuery = "";
        unavailableMatch = null;
        RestoreCache(account);
        TableLayoutPanel shell = CreateLayout(2, 1);
        shell.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 216));
        shell.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        TableLayoutPanel sidebar = CreateLayout(1, 3);
        sidebar.BackColor = Rail;
        sidebar.Padding = new Padding(12, 14, 12, 12);
        sidebar.RowStyles.Add(new RowStyle(SizeType.Absolute, 66));
        sidebar.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        sidebar.RowStyles.Add(new RowStyle(SizeType.Absolute, 38));
        FlowLayoutPanel branding = Flow(false);
        branding.Paint += delegate(object sender, PaintEventArgs args)
        { using (var rule = new Pen(CardBorder)) args.Graphics.DrawLine(rule, 0, branding.Height - 1, branding.Width, branding.Height - 1); };
        branding.Controls.Add(BrandIcon(34));
        FlowLayoutPanel brandText = Flow(true);
        brandText.Dock = DockStyle.None;
        brandText.AutoSize = true;
        brandText.BackColor = Color.Transparent;
        brandText.Margin = new Padding(0, 0, 0, 0);
        brandText.Controls.Add(BrandName());
        Label tagline = Caption("MARKET INTELLIGENCE", tag, Muted);
        tagline.Margin = new Padding(1, 1, 0, 0);
        brandText.Controls.Add(tagline);
        branding.Controls.Add(brandText);
        sidebar.Controls.Add(branding, 0, 0);
        FlowLayoutPanel nav = Flow(true);
        nav.AutoScroll = true;
        nav.Padding = new Padding(0, 12, 0, 0);
        foreach (Section section in Sections)
        {
            if (section == Predict) continue;
            if (section == Settings)
                nav.Controls.Add(new Panel { Size = new Size(190, 1), BackColor = CardBorder, Margin = new Padding(0, 8, 0, 12) });
            Button link = Action(section.Symbol + "   " + section.Name, false);
            link.BackColor = Rail;
            link.ForeColor = SidebarInk;
            link.Font = regular;
            link.FlatAppearance.BorderSize = 0;
            link.AccessibleName = section.Name;
            link.TextAlign = ContentAlignment.MiddleLeft;
            link.AutoSize = false;
            link.Size = new Size(190, 36);
            link.Margin = new Padding(0, 0, 0, 4);
            link.Click += async delegate { await Navigate(section, section.Tabs.FirstOrDefault()); };
            links.Add(section, link);
            nav.Controls.Add(link);
        }
        sidebar.Controls.Add(nav, 0, 1);
        var status = new RoundPanel(10) { Dock = DockStyle.Fill, Surface = Card, Outline = CardBorder,
            Padding = new Padding(10, 8, 8, 0), Margin = new Padding(0) };
        connection = Caption("●  Conectado à VPS", small, Green);
        connection.AutoSize = false;
        connection.AutoEllipsis = true;
        connection.Dock = DockStyle.Fill;
        connection.BackColor = Card;
        // Sem selo fixo de "conectado": o quadro só aparece quando há um aviso de falha.
        status.Visible = false;
        connection.TextChanged += delegate
        {
            toolbarTips.SetToolTip(connection, connection.Text);
            status.Visible = !connection.Text.StartsWith("●", StringComparison.Ordinal);
        };
        status.Controls.Add(connection);
        Func<Task> signOut = async delegate
        {
            poll.Stop();
            try { await api.SignOut(); }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { }
            catch (InvalidOperationException) { }
            if (!IsDisposed)
            {
                bool removed = TryForget();
                ShowLogin();
                if (!removed)
                    MessageBox.Show(this, "O Windows não conseguiu remover a sessão salva.", Text,
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        };
        sidebar.Controls.Add(status, 0, 2);
        sidebar.Margin = new Padding(0, 0, 1, 0);
        shell.Controls.Add(sidebar, 0, 0);
        TableLayoutPanel main = CreateLayout(1, 2);
        main.Padding = new Padding(22, 12, 22, 10);
        main.RowStyles.Add(new RowStyle(SizeType.Absolute, 52));
        main.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        FlowLayoutPanel bar = Flow(false);
        bar.FlowDirection = FlowDirection.RightToLeft;
        bar.BackColor = Color.Transparent;
        alertsIcon = CreateToolbarIcon("Alertas", 1);
        alertsIcon.Click += async delegate { await Navigate(Alerts, Pages.Alerts); };
        ToolbarIcon pin = CreateToolbarIcon(TopMost ? "Desativar sempre no topo" : "Manter janela sempre no topo", 0);
        pin.Selected = TopMost;
        ToolbarIcon reload = CreateToolbarIcon("Atualizar", 2);
        reload.Click += async delegate
        {
            if (active == null || reading) return;
            if (matchRoom != null && !matchRoom.IsDisposed && active == Home)
            {
                liveDirty = true;
                await RefreshLive();
            }
            else await Navigate(active, current, pageOffset);
        };
        pin.Click += delegate
        {
            TopMost = !TopMost;
            pin.Selected = TopMost;
            pin.AccessibleName = TopMost ? "Desativar sempre no topo" : "Manter janela sempre no topo";
            toolbarTips.SetToolTip(pin, pin.AccessibleName);
            pin.Invalidate();
        };
        string person = account.Split('@')[0];
        var profileChip = new StatusChip { Label = "", Value = person.Length == 0 ? "Conta" : person, Avatar = true,
            ValueFont = strong, LabelFont = tag, AccessibleName = "Conta · " + account };
        var menu = new ContextMenuStrip { ShowImageMargin = false, BackColor = Card, ForeColor = Ink, Font = small,
            RenderMode = ToolStripRenderMode.System };
        menu.Items.Add(new ToolStripLabel(account) { ForeColor = Muted });
        var pinItem = new ToolStripMenuItem("Manter janela sempre no topo") { CheckOnClick = true, Checked = TopMost, ForeColor = Ink };
        pinItem.CheckedChanged += delegate { TopMost = pinItem.Checked; };
        menu.Items.Add(pinItem);
        var leave = new ToolStripMenuItem("Sair da conta") { ForeColor = Glow };
        leave.Click += async delegate { profileChip.Enabled = false; await signOut(); };
        menu.Items.Add(leave);
        profileChip.Click += delegate { menu.Show(profileChip, new Point(profileChip.Width - menu.PreferredSize.Width, profileChip.Height + 4)); };
        profileChip.Disposed += delegate { menu.Dispose(); };
        profileChip.Fit();
        pin.Visible = false;
        bar.Controls.AddRange(new Control[] { profileChip, alertsIcon, reload });
        AddUpdateButton(bar, true);
        var header = CreateLayout(2, 1);
        header.Paint += delegate(object sender, PaintEventArgs args) { PaintRedRule(args.Graphics, header.Width, header.Height - 1); };
        header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 38));
        header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 62));
        var searchFrame = new RoundPanel(13) { Dock = DockStyle.Top, Height = 36, Surface = Card,
            Outline = CardBorder, Padding = new Padding(13, 8, 13, 5), Margin = new Padding(0, 0, 15, 0) };
        dashboardSearch = new TextBox { BorderStyle = BorderStyle.None, Dock = DockStyle.Fill, BackColor = Card,
            ForeColor = Ink, Font = regular, AccessibleName = "Buscar equipe, campeonato ou partida" };
        SendMessage(dashboardSearch.Handle, 0x1501, new IntPtr(1), "Buscar equipe, campeonato ou partida…");
        dashboardSearch.TextChanged += async delegate
        {
            boardQuery = dashboardSearch.Text.Trim();
            selectedMatch = "";
            if (active != Home) await Navigate(Home, null);
            else if (visibleArea != null && !visibleArea.IsDisposed && !reading) RenderLiveBoard(visibleArea);
        };
        searchFrame.Controls.Add(dashboardSearch);
        header.Controls.Add(searchFrame, 0, 0);
        header.Controls.Add(bar, 1, 0);
        main.Controls.Add(header, 0, 0);
        body = new SurfacePanel { Dock = DockStyle.Fill, Margin = new Padding(0), BackColor = Canvas };
        main.Controls.Add(body, 0, 1);
        shell.Controls.Add(main, 1, 0);
        Controls.Add(shell);
        if (!stored)
            MessageBox.Show(this, "A conta está conectada, mas o Windows não conseguiu salvar a sessão neste PC.", Text,
                MessageBoxButtons.OK, MessageBoxIcon.Information);
        tray.Visible = true;
        poll.Start();
    }

    private async void WarmDestinationPages(SevenXApi session)
    {
        Page[] destinations = Sections.SelectMany(section => section.Tabs.Take(1))
            .Concat(Sections.SelectMany(section => section.Tabs.Skip(1)))
            .Where(page => page != Pages.Admin).Distinct().ToArray();
        for (int index = 0; index < destinations.Length && session == api && !IsDisposed; index += 4)
        {
            if (session != api || IsDisposed) return;
            try { await Task.WhenAll(destinations.Skip(index).Take(4).Select(page => ReadPage(session, page, 0))); }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { }
            catch (InvalidOperationException) { }
        }
    }

    private static string CacheKey(Page page, int offset)
    {
        return page.Query + "\n" + (Pages.AllowsPaging(page) ? offset.ToString(CultureInfo.InvariantCulture) : "");
    }

    private async Task<Row[]> ReadPage(SevenXApi session, Page page, int offset)
    {
        string query = CacheKey(page, offset);
        Task<Row[]> pending;
        if (pageReads.TryGetValue(query, out pending)) return await pending;
        pending = session.Read(Pages.QueryFor(page, offset));
        pageReads[query] = pending;
        try
        {
            Row[] rows = await pending;
            if (session == api && !IsDisposed)
            {
                if (pageCache.Count >= 48 && !pageCache.ContainsKey(query)) pageCache.Remove(pageCache.Keys.First());
                pageCache[query] = rows;
                QueueCacheSave();
                if (page == Pages.BotDaily && active == Home && visibleArea != null && !visibleArea.IsDisposed &&
                    !IsShowingMatch(visibleArea)) RefreshLobbyView(visibleArea);
            }
            return rows;
        }
        finally
        {
            Task<Row[]> currentRead;
            if (pageReads.TryGetValue(query, out currentRead) && currentRead == pending) pageReads.Remove(query);
        }
    }

    private async Task Navigate(Section section, Page page, int offset = 0)
    {
        if(IsDisposed||Disposing)return;
        if(InvokeRequired)
        {
            BeginInvoke(new Action(async delegate { await Navigate(section,page,offset); }));
            return;
        }
        if(!(System.Threading.SynchronizationContext.Current is WindowsFormsSynchronizationContext))
            System.Threading.SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());
        try { await NavigateCore(section,page,offset); }
        catch (Exception error)
        {
            if (IsDisposed || active!=section || current!=page || body==null || body.IsDisposed) return;
            reading=false;
            if(connection!=null&&!connection.IsDisposed)connection.Text="Não foi possível abrir "+section.Name+" · "+Explain(error);
        }
    }

    private async Task NavigateCore(Section section, Page page, int offset)
    {
        if (api == null || IsDisposed) return;
        active = section;
        current = page;
        pageOffset = offset;
        visibleData = null;
        visibleSearch = null;
        Color hue = SectionColor(section);
        foreach (KeyValuePair<Section, Button> link in links)
        {
            bool selected = link.Key == section;
            RoundButton item = link.Value as RoundButton;
            if (item != null) item.Indicator = selected;
            link.Value.BackColor = selected ? Blend(Rail,Accent,.12) : Rail;
            link.Value.ForeColor = selected ? Color.White : SidebarInk;
            link.Value.Font = selected ? strong : regular;
            link.Value.FlatAppearance.BorderSize = 0;
            link.Value.FlatAppearance.MouseOverBackColor = selected ? Blend(Rail,Accent,.16) : Blend(Rail,Color.White,.045);
            link.Value.Invalidate();
        }
        int version = ++requestVersion;
        SevenXApi session = api;
        Panel host = body;
        bool tabbed = section.Tabs.Length > 1, headed = section != Games && section != Home;
        TableLayoutPanel view = CreateLayout(1, (tabbed ? 1 : 0) + (headed ? 1 : 0) + 1);
        if (tabbed) view.RowStyles.Add(new RowStyle(SizeType.Absolute, 46));
        if (headed) view.RowStyles.Add(new RowStyle(SizeType.Absolute, section == Home ? 71 : section == Predict ? 84 : 112));
        view.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        int slot = 0;
        if (tabbed)
        {
            FlowLayoutPanel tabs = Flow(false);
            tabs.Padding = new Padding(0, 2, 0, 0);
            foreach (Page tab in section.Tabs)
            {
                Button item = Compact(TabName(tab), tab == page);
                item.Height = 32;
                item.Padding = new Padding(12, 0, 12, 0);
                item.BackColor = tab == page ? Blend(Card, Accent, .16) : Card;
                item.ForeColor = tab == page ? Color.White : SidebarInk;
                item.Font = tab == page ? strong : small;
                item.FlatAppearance.BorderSize = 1;
                item.FlatAppearance.BorderColor = tab == page ? Blend(Card, Accent, .62) : CardBorder;
                item.FlatAppearance.MouseOverBackColor = tab == page ? Blend(Card, Accent, .22) : Raised;
                item.AccessibleName = TabName(tab);
                item.Click += async delegate { await Navigate(section, tab); };
                tabs.Controls.Add(item);
            }
            view.Controls.Add(tabs, 0, slot++);
        }
        if (headed)
        {
            TableLayoutPanel heading = CreateLayout(1, 1);
            heading.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            Panel headingFrame = section == Predict
                ? new Panel { Dock=DockStyle.Fill, BackColor=Canvas, Margin=new Padding(0,0,0,7) }
                : new SectionHeader { Dock=DockStyle.Fill, Hue=hue, Margin=new Padding(0,0,0,7) };
            FlowLayoutPanel copy = Flow(true);
            copy.BackColor=Color.Transparent;
            copy.Padding=new Padding(18,section==Home?11:12,9,6);
            Label label = Caption(section.Name, title, Ink);
            label.Margin = new Padding(0, 0, 0, 8);
            if (section != Home && section != Predict)
            {
                Label eyebrow = Caption(section.Symbol + "  " + section.Name.ToUpper(PtBr), mono, Glow);
                eyebrow.Margin = new Padding(0, 0, 0, 5);
                copy.Controls.Add(eyebrow);
                label.Text = page.Title;
            }
            if(section==Predict) label.Text=page.Title;
            copy.Controls.Add(label);
            if (section != Home) copy.Controls.Add(Caption(page.Detail, small, Muted));
            headingFrame.Controls.Add(copy);
            heading.Controls.Add(headingFrame,0,0);
            view.Controls.Add(heading, 0, slot++);
        }
        Panel area = section == Home
            ? new Panel { BackColor = Canvas }
            : new RoundPanel(12) { Surface = Card, Outline = CardBorder, Padding = new Padding(8) };
        area.Dock = DockStyle.Fill;
        area.Margin = new Padding(0, 0, 0, 8);
        visibleArea = area;
        view.Controls.Add(area, 0, view.RowCount - 1);
        view.Size = host.ClientSize;
        RedrawTogether(host, delegate
        {
            ParkMatchRoom();
            Clear(host);
            host.Controls.Add(view);
        });
        reading = true;
        try
        {
            Row[] cached;
            if (section == Home && gotBoard) RenderLiveBoard(area);
            else if (page != null && pageCache.TryGetValue(CacheKey(page, offset), out cached))
                RenderRecords(section, page, area, session, version, offset, cached);
            else ShowMessage(area, "Carregando…", "Buscando os dados desta aba.");
            await LoadVisible(section, page, area, session, version, offset);
        }
        catch (Exception error)
        {
            if (version == requestVersion && !IsDisposed)
            {
                if (visibleData == null && !(section == Home && gotBoard))
                {
                    Clear(area);
                    ShowMessage(area, "Não foi possível carregar esta área", Explain(error));
                }
                else if (connection != null && !connection.IsDisposed) connection.Text = "Atualização pendente · " + Explain(error);
            }
        }
        finally
        {
            if (version == requestVersion && !IsDisposed && host == body && !host.IsDisposed && session == api)
            {
                reading = false;
                lastRead = DateTime.UtcNow;
            }
        }
    }

    private async Task LoadVisible(Section section, Page page, Panel area, SevenXApi session, int version, int offset)
    {
        if (section == Home)
        {
            await LoadLiveBoard(area, session, version);
            return;
        }
        Row[] rows = await ReadPage(session, page, offset);
        Action show=delegate
        {
            if (version != requestVersion || IsDisposed || area.IsDisposed || session != api) return;
            RenderRecords(section, page, area, session, version, offset, rows);
        };
        if(InvokeRequired)
        {
            if(!IsDisposed&&!Disposing&&IsHandleCreated)Invoke(show);
        }
        else show();
    }

    private void RenderRecords(Section section, Page page, Panel area, SevenXApi session, int version, int offset, Row[] rows)
    {
        if (!Changed(new object[] { rows, currentRanks }))
        {
            if (page == Pages.BotLab) RefreshSelectedLab(session);
            return;
        }
        RedrawTogether(area, delegate
        {
            if (page == Pages.BotLab) { RenderBotLab(area, session, rows); return; }
            if (page == Pages.BotDaily) { RenderBotDaily(area, rows); return; }
            if (page == Pages.BotFix) { RenderFixLive(area, rows); return; }
            if (page == Pages.BotFinished || page == Pages.BotMarkets) { RenderBotMatches(area, rows, page == Pages.BotMarkets); return; }
            if (page == Pages.Wallets) { RenderBotWallets(area, rows.Take(Pages.PageSize).ToArray(), offset, rows.Length > Pages.PageSize); return; }
            if (page == Pages.Bot) { RenderPredict(area,rows); return; }
            if (page == Pages.Alerts || page == Pages.Movements || page == Pages.Positions || page == Pages.DataStatus)
            {
                RenderSectionCards(area,section,page,rows,session,version,offset);
                return;
            }
            if (page == Pages.Elite || page == Pages.SimilarWallets)
            {
                RenderEliteCards(area,page,rows,session,version,offset);
                return;
            }
            if (page == Pages.Fix && rows.Length > 0)
            {
                RenderFixWorkspace(area, rows.Take(Pages.PageSize).ToArray(), offset, rows.Length > Pages.PageSize);
                return;
            }
            string filter = visibleSearch == null || visibleSearch.IsDisposed ? "" : visibleSearch.Text;
            bool hasNext = Pages.AllowsPaging(page) && rows.Length > Pages.PageSize;
            RenderPage(area, section, page, hasNext ? rows.Take(Pages.PageSize).ToArray() : rows, session, version, offset, hasNext);
            if (visibleSearch != null && filter.Length != 0) visibleSearch.Text = filter;
        });
    }

    private static void RedrawTogether(Control control, Action update)
    {
        bool pause = control.Visible && control.IsHandleCreated;
        if (pause) SendMessage(control.Handle, 0x000B, IntPtr.Zero, null);
        control.SuspendLayout();
        try { update(); }
        finally
        {
            control.ResumeLayout(true);
            if (pause && !control.IsDisposed)
            {
                SendMessage(control.Handle, 0x000B, new IntPtr(1), null);
                control.Invalidate(true);
            }
        }
    }

    private bool Changed(object rows)
    {
        string serialized = snapshot.Serialize(rows);
        if (visibleData == serialized) return false;
        visibleData = serialized;
        return true;
    }

    private async void StartLive(SevenXApi session)
    {
        var stop = new System.Threading.CancellationTokenSource();
        liveStop = stop;
        liveTick.Start();
        try
        {
            while (!stop.IsCancellationRequested)
            {
                try
                {
                    await session.ListenChanges(dataset =>
                    {
                        if (stop.IsCancellationRequested || api != session || IsDisposed) return;
                        if (dataset.Length == 0)
                        {
                            liveConnected = true;
                            liveDirty = true;
                            ShowConnection();
                        }
                        else if (AffectsPage(dataset))
                        {
                            if (dataset == "sevenx_bot_decisions" && matchRoom != null && !matchRoom.IsDisposed)
                                matchRoom.InvalidateBotDetails();
                            liveDirty = true;
                        }
                    }, stop.Token, delta =>
                    {
                        if (!stop.IsCancellationRequested && api == session && !IsDisposed) ShowMatchDelta(delta);
                    }, enabled => matchDeltas = enabled);
                }
                catch (HttpRequestException) { }
                catch (IOException) { }
                catch (OperationCanceledException) { }
                catch (InvalidOperationException) { }
                if (stop.IsCancellationRequested || IsDisposed || api != session) break;
                liveConnected = matchDeltas = false;
                ShowConnection();
                await Task.Delay(4500, stop.Token);
            }
        }
        catch (OperationCanceledException) { }
        finally { stop.Dispose(); }
    }

    private void StopLive()
    {
        liveTick.Stop();
        if (liveStop != null) liveStop.Cancel();
        liveStop = null;
        liveConnected = liveDirty = reading = matchDeltas = false;
    }

    private async Task RefreshLive()
    {
        if (api == null || reading || pageOffset != 0 || visibleArea == null || visibleArea.IsDisposed ||
            visibleSearch != null && visibleSearch.Focused) return;
        double age = (DateTime.UtcNow - lastRead).TotalSeconds;
        double minimum = IsShowingMatch(visibleArea) ? 0.25 : active == Home ? 1.5 : 3;
        if (age < minimum || (!liveDirty && age < (liveConnected ? 30 : 10))) return;
        liveDirty = false;
        int version = requestVersion;
        reading = true;
        try { await LoadVisible(active, current, visibleArea, api, version, pageOffset); }
        catch (Exception error)
        {
            if (version == requestVersion && !IsDisposed) connection.Text = "Atualização pendente · " + Explain(error);
        }
        finally
        {
            if (version == requestVersion) { reading = false; lastRead = DateTime.UtcNow; }
        }
    }

    private bool AffectsPage(string dataset)
    {
        if (dataset == "sevenx_bot_decisions" && (active == Predict || active == Fixers || active == Home || active == Games)) return true;
        if (dataset == "shared_cache" && active == Games) return true;
        if (dataset == "elite_wallets" && active == Fixers) return true;
        if (matchDeltas && (dataset == "cito_live_state" || dataset == "cito_live_players")) return false;
        if (dataset == "cito_team_rank") { rankingChecked = DateTime.MinValue; return true; }
        if (active == Home && dataset.StartsWith("cito_", StringComparison.Ordinal)) return true;
        if (active == Home || active == Games)
            return dataset == "matches" || dataset == "match_maps" || dataset == "liquipedia_map_results" || dataset == "teams" || dataset == "tournaments";
        if (active == Predict)
            return dataset == "predictions" || dataset == "pregame_opinions" || dataset == "matches" ||
                dataset == "ml_model_versions" || dataset == "shadow_forecasts" || dataset == "shared_cache";
        if (active == Fixers) return dataset == "matches" || dataset == "fix_snapshots" || dataset == "wallet_trades" || dataset == "cito_live_odds" ||
            dataset == "wallet_addresses" || dataset == "notifications";
        if (active == Operations)
            return dataset == "wallet_positions" || dataset == "elite_wallets";
        return active == Settings && current == Pages.DataStatus;
    }

    private void ShowConnection()
    {
        if (connection == null || connection.IsDisposed) return;
        connection.ForeColor = Green;
        connection.Text = liveConnected ? "●  Tempo real conectado" : "●  Consulta automática à VPS";
    }

    private static TableLayoutPanel MetricGrid()
    {
        TableLayoutPanel grid = CreateLayout(3, 1);
        for (int i = 0; i < 3; i++) grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F / 3));
        return grid;
    }

    private void AddMetric(TableLayoutPanel grid, int column, string key, string value, string note, Section target, Page destination)
    {
        RoundPanel tile = new RoundPanel(16) { Dock = DockStyle.Fill, Surface = Raised, Outline = CardBorder,
            Padding = new Padding(17, 13, 12, 9), Margin = new Padding(0, 0, column == 2 ? 0 : 12, 12) };
        FlowLayoutPanel captionsPanel = Flow(true);
        captionsPanel.BackColor = Color.Transparent;
        Control[] captions = { Caption(key, small, Muted), Caption(value, metric, column == 0 ? Ink : column == 1 ? Green : Accent),
            Caption(note, small, Muted) };
        captionsPanel.Controls.AddRange(captions);
        tile.Controls.Add(captionsPanel);
        if (target != null)
        {
            foreach (Control control in new[] { (Control)tile, captionsPanel }.Concat(captions))
            {
                control.Cursor = Cursors.Hand;
                control.Click += async delegate { await Navigate(target, destination); };
            }
        }
        grid.Controls.Add(tile, column, 0);
    }

    private TableLayoutPanel PageSummaries(Page page, Row[] rows)
    {
        string[] labels, values, notes;
        if (page == Pages.Simulation)
        {
            int won = rows.Count(row => Cell(row, "result") == "won");
            int settled = won + rows.Count(row => Cell(row, "result") == "lost");
            decimal profit = rows.Where(row => row["profit"] != null).Sum(row => Convert.ToDecimal(row["profit"]));
            labels = new[] { "Entradas", "Acertos", "Saldo simulado" };
            values = new[] { rows.Length.ToString(PtBr), won + " / " + settled, "US$ " + profit.ToString("+0.00;-0.00;0.00", PtBr) };
            notes = new[] { "Simulações mais recentes", "Entradas encerradas", "Resultado após taxas" };
        }
        else if (page == Pages.Results)
        {
            labels = new[] { "Séries na página", "Encerradas hoje", "Com placar" };
            values = new[] { rows.Length.ToString(PtBr), rows.Count(row => BoardDate(row, "scheduled_at").Date == DateTime.Today).ToString(PtBr),
                rows.Count(row => Cell(row, "team1_score") != "–" && Cell(row, "team2_score") != "–").ToString(PtBr) };
            notes = new[] { "Resultados oficiais do histórico", "Horário local", "Cobertura do arquivo" };
        }
        else if (page == Pages.Alerts)
        {
            int unread = rows.Count(Unread);
            labels = new[] { "Recebidas", "Não lidas", "Lidas" };
            values = new[] { rows.Length.ToString(PtBr), unread.ToString(PtBr), (rows.Length - unread).ToString(PtBr) };
            notes = new[] { "Notificações recentes", "Na sua conta", "Marcadas como lidas" };
        }
        else if (page == Pages.Wallets)
        {
            labels = new[] { "Carteiras na página", "Monitoradas", "Atividade registrada" };
            values = new[] { rows.Length.ToString(PtBr), rows.Count(row => Cell(row, "is_watched") == "True").ToString(PtBr),
                rows.Count(row => Cell(row, "last_activity_at") != "–").ToString(PtBr) };
            notes = new[] { "Endereços acompanhados", "Marcadas no terminal", "Horário da última atividade disponível" };
        }
        else if (page == Pages.Elo || page == Pages.ML)
        {
            int won = rows.Count(row => Cell(row, "outcome") == "won");
            int lost = rows.Count(row => Cell(row, "outcome") == "lost");
            labels = new[] { "Registros na página", "Acertos", "Erros" };
            values = new[] { rows.Length.ToString(PtBr), won.ToString(PtBr), lost.ToString(PtBr) };
            notes = new[] { page == Pages.Elo ? "Motor Elo" : "Modelos ML", "Resultados registrados", "Resultados registrados" };
        }
        else if (page == Pages.DataStatus)
        {
            labels = new[] { "Fontes e arquivos", "Canal de atualizações", "Último registro" };
            values = new[] { rows.Length.ToString(PtBr), liveConnected ? "Conectado" : "Consulta", rows.Select(row => BoardDate(row, "checked_at"))
                .Where(date => date != DateTimeOffset.MinValue).Select(date => date).DefaultIfEmpty().Max().ToString("dd/MM HH:mm", PtBr) };
            notes = new[] { "Monitorados na VPS", "7x Intelligence", "Horário local" };
        }
        else if (page == Pages.Elite)
        {
            labels = new[] { "Carteiras na página", "Identificadas com nota", "Adicionadas hoje" };
            values = new[] { rows.Length.ToString(PtBr), rows.Count(row => Cell(row, "note") != "–").ToString(PtBr),
                rows.Count(row => BoardDate(row, "created_at").Date == DateTime.Today).ToString(PtBr) };
            notes = new[] { "Lista compartilhada", "Notas disponíveis", "Horário local" };
        }
        else return null;
        TableLayoutPanel grid = MetricGrid();
        grid.Margin = new Padding(12, 0, 12, 0);
        for (int i = 0; i < labels.Length; i++) AddMetric(grid, i, labels[i], values[i], notes[i], null, null);
        return grid;
    }

    private void RenderPage(Panel area, Section section, Page page, Row[] rows, SevenXApi session, int version, int offset, bool hasNext)
    {
        Clear(area);
        visibleSearch = null;
        if (rows.Length == 0 && page != Pages.Elite && page != Pages.SimilarWallets)
        {
            ShowMessage(area, page == Pages.Matches ? "Nenhuma partida na agenda" : "Nenhum registro disponível",
                page == Pages.Matches ? "Novos jogos aparecem aqui quando o servidor atualiza a agenda." : page.Detail);
            if (offset > 0)
            {
                Button back = Action("Página anterior", false);
                back.Location = new Point(22, 93);
                back.Click += async delegate { await Navigate(section, page, offset - Pages.PageSize); };
                area.Controls.Add(back);
                back.BringToFront();
            }
            return;
        }
        bool paged = Pages.AllowsPaging(page);
        TableLayoutPanel summaries = PageSummaries(page, rows);
        int gridRow = summaries == null ? 1 : 2;
        TableLayoutPanel layout = CreateLayout(1, gridRow + (paged ? 2 : 1));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 57));
        if (summaries != null)
        {
            layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 105));
            layout.Controls.Add(summaries, 0, 1);
        }
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        if (paged) layout.RowStyles.Add(new RowStyle(SizeType.Absolute, 50));
        FlowLayoutPanel tools = Flow(false);
        tools.Padding = new Padding(14, 10, 6, 0);
        RoundPanel searchField = new RoundPanel(10) { Size = new Size(180, 36), Surface = Raised, Outline = Line,
            Padding = new Padding(11, 8, 11, 6), Margin = new Padding(0, 3, 10, 0) };
        TextBox search = new TextBox { Dock = DockStyle.Fill, AccessibleName = "Buscar nesta lista", BackColor = Raised,
            ForeColor = Ink, BorderStyle = BorderStyle.None };
        search.Enter += delegate { searchField.Outline = Accent; searchField.Invalidate(); };
        search.Leave += delegate { searchField.Outline = Line; searchField.Invalidate(); };
        searchField.Controls.Add(search);
        visibleSearch = search;
        Label tally = Caption("", small, Muted);
        tally.Margin = new Padding(0, 9, 10, 0);
        Button clear = Compact("Limpar", false);
        clear.Click += delegate { search.Clear(); search.Focus(); };
        Label searchLabel = Caption(paged ? "Buscar nesta página" : "Buscar", small, Ink);
        searchLabel.Margin = new Padding(0, 9, 8, 0);
        tools.Controls.AddRange(new Control[] { searchLabel, searchField, clear, tally });
        layout.Controls.Add(tools, 0, 0);
        DataGridView grid = CreateGrid(page, rows);
        if (page == Pages.Bot || page == Pages.BotFix || page == Pages.SimilarWallets)
        {
            Button evidence = Action("Evidências", false);
            Action browse = delegate
            {
                Row record = grid.CurrentRow == null ? null : grid.CurrentRow.Tag as Row;
                object reason;
                if (record != null && record.TryGetValue("reason", out reason))
                    MessageBox.Show(this, Convert.ToString(reason), "7x Intelligence · Evidências", MessageBoxButtons.OK, MessageBoxIcon.Information);
            };
            evidence.Click += delegate { browse(); };
            grid.CellDoubleClick += delegate(object sender, DataGridViewCellEventArgs args) { if (args.RowIndex >= 0) browse(); };
            tools.Controls.Add(evidence);
        }
        if (page == Pages.Elite || page == Pages.SimilarWallets)
        {
            var address = new TextBox { AccessibleName = "Endereço da carteira", Width = 168, BackColor = Raised, ForeColor = Ink };
            address.Margin = new Padding(4, 10, 4, 0);
            var add = Action(page == Pages.Elite ? "Adicionar carteira" : "Adicionar à elite", true);
            if (page == Pages.Elite) tools.Controls.Add(address);
            tools.Controls.Add(add);
            add.Click += async delegate
            {
                Row record = grid.CurrentRow == null ? null : grid.CurrentRow.Tag as Row;
                object selected;
                string value = page == Pages.Elite ? address.Text.Trim() :
                    record != null && record.TryGetValue("address", out selected) ? Convert.ToString(selected) : "";
                if (!System.Text.RegularExpressions.Regex.IsMatch(value, "^0x[0-9a-fA-F]{40}$"))
                { tally.Text = "Selecione ou informe um endereço 0x válido."; return; }
                add.Enabled = false;
                try
                {
                    await session.AddEliteWallet(value);
                    pageCache.Clear();
                    if (version == requestVersion) await Navigate(section, Pages.Elite);
                }
                catch (Exception error) { if (!tally.IsDisposed) tally.Text = Explain(error); }
                finally { if (!add.IsDisposed) add.Enabled = true; }
            };
        }
        layout.Controls.Add(grid, 0, gridRow);
        if (paged)
        {
            FlowLayoutPanel pagination = Flow(false);
            pagination.Padding = new Padding(14, 5, 0, 0);
            Button previous = Action("Anterior", false);
            Button next = Action("Próxima", false);
            previous.Enabled = offset > 0;
            next.Enabled = hasNext;
            previous.Click += async delegate { await Navigate(section, page, offset - Pages.PageSize); };
            next.Click += async delegate { await Navigate(section, page, offset + Pages.PageSize); };
            Label range = Caption(String.Format(PtBr, "{0:N0} a {1:N0}", offset + 1, offset + rows.Length), small, Muted);
            range.Margin = new Padding(4, 12, 16, 0);
            NumericUpDown pageNumber = new NumericUpDown { Minimum = 1, Maximum = 10000,
                Value = offset / Pages.PageSize + 1, Width = 64, AccessibleName = "Número da página",
                BackColor = Raised, ForeColor = Ink, Margin = new Padding(0, 9, 8, 0) };
            Button jump = Action("Ir à página", false);
            jump.Click += async delegate { await Navigate(section, page, ((int)pageNumber.Value - 1) * Pages.PageSize); };
            pagination.Controls.AddRange(new Control[] { previous, next, range, pageNumber, jump });
            layout.Controls.Add(pagination, 0, gridRow + 1);
        }
        search.TextChanged += delegate { FilterGrid(grid, search.Text, tally); };
        FilterGrid(grid, "", tally);
        area.Controls.Add(layout);
        if (page == Pages.Admin)
        {
            foreach (bool approve in new[] { true, false })
            {
                Button decide = Action(approve ? "Aprovar" : "Recusar", approve);
                tools.Controls.Add(decide);
                decide.Click += async delegate
                {
                    Row record = grid.CurrentRow == null ? null : grid.CurrentRow.Tag as Row;
                    if (record == null || !grid.CurrentRow.Visible) return;
                    string email = Convert.ToString(record["email"]);
                    if (MessageBox.Show(this, decide.Text + " o acesso de " + email + "?", Text,
                        MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
                    decide.Enabled = false;
                    try
                    {
                        await session.DecideApproval(Convert.ToString(record["user_id"]), approve);
                        if (version == requestVersion) await Navigate(section, page);
                    }
                    catch (Exception error) { if (!tally.IsDisposed) tally.Text = Explain(error); }
                    finally { if (!decide.IsDisposed) decide.Enabled = true; }
                };
            }
        }
        if (page == Pages.Alerts)
        {
            Button mark = Action("Marcar como lida", false);
            tools.Controls.Add(mark);
            mark.Click += async delegate { await MarkSelectedAlert(grid, session, version, tally); };
            grid.CellDoubleClick += async delegate(object sender, DataGridViewCellEventArgs args)
            { if (args.RowIndex >= 0) await MarkSelectedAlert(grid, session, version, tally); };
        }
    }

    private async Task MarkSelectedAlert(DataGridView grid, SevenXApi session, int version, Label tally)
    {
        Row record = grid.CurrentRow == null ? null : grid.CurrentRow.Tag as Row;
        if (record == null || !Unread(record)) return;
        try
        {
            await session.MarkRead(Convert.ToString(record["id"]));
            if (version == requestVersion) await Task.WhenAll(Navigate(Alerts, Pages.Alerts), PollAlerts());
        }
        catch (Exception error) { if (!tally.IsDisposed) tally.Text = Explain(error); }
    }

    private static void FilterGrid(DataGridView grid, string value, Label tally)
    {
        int visible = 0;
        string needle = value.Trim();
        grid.CurrentCell = null;
        foreach (DataGridViewRow row in grid.Rows)
        {
            row.Visible = needle.Length == 0 || row.Cells.Cast<DataGridViewCell>().Any(cell =>
                PtBr.CompareInfo.IndexOf(Convert.ToString(cell.Value), needle, CompareOptions.IgnoreCase | CompareOptions.IgnoreNonSpace) >= 0);
            if (row.Visible) visible++;
        }
        tally.Text = visible + (visible == 1 ? " registro" : " registros");
    }

    private DataGridView CreateGrid(Page page, Row[] rows)
    {
        BufferedGrid grid = new BufferedGrid { Dock = DockStyle.Fill, ReadOnly = true, AllowUserToAddRows = false,
            AllowUserToDeleteRows = false, AllowUserToResizeRows = false, RowHeadersVisible = false, BackgroundColor = Card,
            BorderStyle = BorderStyle.None, GridColor = Line, CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal,
            ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.None, ColumnHeadersHeight = 36,
            ColumnHeadersHeightSizeMode = DataGridViewColumnHeadersHeightSizeMode.DisableResizing,
            AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill, SelectionMode = DataGridViewSelectionMode.FullRowSelect,
            MultiSelect = false, EnableHeadersVisualStyles = false };
        grid.ColumnHeadersDefaultCellStyle = new DataGridViewCellStyle { BackColor = Raised, ForeColor = Muted,
            SelectionBackColor = Raised, SelectionForeColor = Muted, Font = mono, Padding = new Padding(6, 0, 0, 0) };
        grid.DefaultCellStyle = new DataGridViewCellStyle { BackColor = Card, ForeColor = Ink, Font = regular,
            SelectionBackColor = Active, SelectionForeColor = Ink, Padding = new Padding(6, 0, 5, 0) };
        grid.AlternatingRowsDefaultCellStyle.BackColor = Rail;
        grid.RowTemplate.Height = 41;
        foreach (Column column in page.Columns)
        {
            int index = grid.Columns.Add(column.Key, column.Label.ToUpper(PtBr));
            grid.Columns[index].SortMode = DataGridViewColumnSortMode.NotSortable;
            grid.Columns[index].MinimumWidth = 64;
            if (column.Key == "address" || column.Key == "body" || column.Key == "email")
                grid.Columns[index].FillWeight = 180;
        }
        foreach (Row row in rows)
        {
            int index = grid.Rows.Add(page.Columns.Select(column => (object)FormatValue(row, column.Key)).ToArray());
            grid.Rows[index].Tag = row;
        }
        grid.CellFormatting += delegate(object sender, DataGridViewCellFormattingEventArgs args)
        {
            string key = grid.Columns[args.ColumnIndex].Name;
            if (key != "status" && key != "result" && key != "level" && key != "profit") return;
            string value = Convert.ToString(args.Value);
            if (value == "Acerto" || value == "Aprovada" || value == "Ao vivo" || key == "profit" && value.StartsWith("+"))
                args.CellStyle.ForeColor = Green;
            else if (value == "Erro" || value == "Recusada" || value == "Suspeita alta" || key == "profit" && value.StartsWith("-"))
                args.CellStyle.ForeColor = Red;
            else args.CellStyle.ForeColor = Cyan;
        };
        grid.CellPainting += delegate(object sender, DataGridViewCellPaintingEventArgs args)
        {
            if (args.RowIndex < 0 || args.ColumnIndex < 0) return;
            string key = grid.Columns[args.ColumnIndex].Name;
            if (key != "status" && key != "result" && key != "level") return;
            string status = Convert.ToString(args.FormattedValue);
            if (String.IsNullOrWhiteSpace(status) || status == "–") return;
            args.Paint(args.CellBounds, DataGridViewPaintParts.Background | DataGridViewPaintParts.SelectionBackground |
                DataGridViewPaintParts.Border | DataGridViewPaintParts.Focus);
            int width = Math.Min(args.CellBounds.Width - 16, TextRenderer.MeasureText(status, small).Width + 14);
            Rectangle badge = new Rectangle(args.CellBounds.X + 8, args.CellBounds.Y + 8, width, args.CellBounds.Height - 16);
            GraphicsState old = args.Graphics.Save();
            try
            {
                args.Graphics.SetClip(args.CellBounds, CombineMode.Intersect);
                args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                using (GraphicsPath shape = Rounded(badge, 10))
                using (SolidBrush fill = new SolidBrush(Color.FromArgb(46, args.CellStyle.ForeColor)))
                    args.Graphics.FillPath(fill, shape);
                TextRenderer.DrawText(args.Graphics, status, small, badge, args.CellStyle.ForeColor,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis |
                    TextFormatFlags.SingleLine | TextFormatFlags.PreserveGraphicsClipping);
            }
            finally { args.Graphics.Restore(old); }
            args.Handled = true;
        };
        foreach (Control bar in grid.Controls) DarkScrollbars(bar);
        return grid;
    }

    private void ShowMessage(Panel area, string heading, string detail)
    {
        FlowLayoutPanel text = Flow(true);
        text.Padding = new Padding(22, 20, 12, 12);
        Label label = Caption(heading, strong, Ink);
        label.Margin = new Padding(0, 0, 0, 7);
        text.Controls.AddRange(new Control[] { label, Caption(detail, regular, Muted) });
        area.Controls.Add(text);
    }

    private static void Reveal(Control view)
    {
        if (!SystemInformation.IsMenuAnimationEnabled) return;
        Stopwatch elapsed = Stopwatch.StartNew();
        Timer timer = new Timer { Interval = 16 };
        view.Padding = new Padding(0, 11, 0, 0);
        view.Disposed += delegate { timer.Dispose(); };
        timer.Tick += delegate
        {
            double remaining = Math.Max(0, 1 - elapsed.Elapsed.TotalMilliseconds / 165);
            view.Padding = new Padding(0, (int)Math.Round(11 * remaining * remaining), 0, 0);
            if (remaining == 0) timer.Stop();
        };
        timer.Start();
    }

    private string FormatValue(Row row, string key)
    {
        object value = row;
        foreach (string name in key.Split('.'))
        {
            Row child = value as Row;
            if (child == null || !child.TryGetValue(name, out value) || value == null) return "–";
        }
        string text = Convert.ToString(value, PtBr);
        if (key == "source_at") return FeedTime(row, key);
        if (key == "provider" && text == "prediction_market") return "Mercado de previsão";
        if (key == "provider" && text == "cito") return "CitoAPI";
        if (key == "provider" && text == "polymarket") return "Polymarket";
        if (key == "a.name" || key == "b.name" || key == "match.a.name" || key == "match.b.name" ||
            key == "pick.name" || key == "team1" || key == "team2" || key == "team1_name" || key == "team2_name" ||
            key == "team" || key == "picked" || key == "winner" || (key == "name" && current == Pages.Teams))
            text = Ranked(text);
        DateTimeOffset date;
        if (text.Contains("T") && DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out date))
            return date.ToLocalTime().ToString("dd/MM/yyyy HH:mm", PtBr);
        if (value is bool) return key == "alive" ? ((bool)value ? "Vivo" : "Morto") : ((bool)value ? "Sim" : "Não");
        if (key == "market") return text == "h2h" ? "Série" : "Mapa " + text.Substring(text.LastIndexOf('_') + 1);
        if (key == "market_status")
        {
            if (text == "open") return "Aberto";
            if (text == "suspended") return "Suspenso";
            if (text == "closed") return "Fechado";
        }
        if (key == "profit") return Convert.ToDecimal(value).ToString("+0.00;-0.00;0.00", PtBr);
        if (key == "probability") return text + "%";
        if (key == "mode" || key == "category") return BotLabel(text);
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

    private static bool Unread(Row row) { return row["read_at"] == null; }

    private static string Explain(Exception error)
    {
        if (error is HttpRequestException || error is TaskCanceledException)
            return "Não foi possível conectar ao 7x. Tente novamente.";
        return error is InvalidOperationException ? error.Message : "Tente atualizar a página.";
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
            ShowConnection();
            int unread = rows.Count(Unread);
            if (alertsIcon != null && !alertsIcon.IsDisposed)
            {
                alertsIcon.Count = unread;
                alertsIcon.AccessibleName = unread == 0 ? "Alertas" : "Alertas, " + unread + " não lidos";
                toolbarTips.SetToolTip(alertsIcon, alertsIcon.AccessibleName);
                alertsIcon.Invalidate();
            }
            Row[] fresh = rows.Where(row => known.Add(Convert.ToString(row["id"])) && Unread(row)).ToArray();
            if (primed && fresh.Length > 0)
            {
                string header = fresh.Length == 1 ? Convert.ToString(fresh[0]["title"]) : fresh.Length + " novos alertas";
                string text = fresh.Length == 1 ? Convert.ToString(fresh[0]["body"]) : "Abra as notificações do 7x.";
                tray.ShowBalloonTip(6000, header, String.IsNullOrWhiteSpace(text) ? Text : text, ToolTipIcon.Info);
            }
            primed = true;
        }
        catch (Exception error)
        {
            if (api == session && !IsDisposed && alertsIcon != null && !alertsIcon.IsDisposed)
            {
                // A failed alerts read must not overwrite the status of the independent live connection.
                toolbarTips.SetToolTip(alertsIcon, "Alertas · " + Explain(error));
            }
        }
        finally { polling = false; }
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (!disposing) return;
        poll.Dispose();
        StopLive();
        liveTick.Dispose();
        updateTick.Dispose();
        toolbarTips.Dispose();
        tray.Dispose();
        if (api != null) api.Dispose();
        regular.Dispose();
        small.Dispose();
        strong.Dispose();
        title.Dispose();
        metric.Dispose();
        mono.Dispose(); hero.Dispose();
    }

    protected override void OnHandleCreated(EventArgs args)
    {
        base.OnHandleCreated(args);
        if (Environment.OSVersion.Platform != PlatformID.Win32NT) return;
        int enabled = 1;
        if (SetWindowAttribute(Handle, 20, ref enabled, sizeof(int)) != 0)
            SetWindowAttribute(Handle, 19, ref enabled, sizeof(int));
    }

    [DllImport("dwmapi.dll", EntryPoint = "DwmSetWindowAttribute")]
    private static extern int SetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private sealed class BufferedGrid : DataGridView
    {
        internal BufferedGrid() { DoubleBuffered = true; }
    }

    private static GraphicsPath Rounded(Rectangle box, int radius)
    {
        var shape = new GraphicsPath();
        int d = Math.Min(radius * 2, Math.Min(box.Width, box.Height));
        if (d <= 1) { shape.AddRectangle(box); return shape; }
        shape.AddArc(box.Left, box.Top, d, d, 180, 90);
        shape.AddArc(box.Right - d, box.Top, d, d, 270, 90);
        shape.AddArc(box.Right - d, box.Bottom - d, d, d, 0, 90);
        shape.AddArc(box.Left, box.Bottom - d, d, d, 90, 90);
        shape.CloseFigure();
        return shape;
    }

    private class RoundPanel : Panel
    {
        private readonly int radius;
        internal Color Surface { get { return BackColor; } set { BackColor = value; } }
        internal Color Outline { get; set; }
        internal Color[] OutlineStops { get; set; }

        internal RoundPanel(int radius)
        {
            this.radius = radius;
            DoubleBuffered = true;
            Surface = Card;
        }

        protected override void OnSizeChanged(EventArgs args)
        {
            base.OnSizeChanged(args);
            if (Width < 2 || Height < 2) return;
            Region old = Region;
            using (GraphicsPath shape = Rounded(new Rectangle(0, 0, Width, Height), radius)) Region = new Region(shape);
            if (old != null) old.Dispose();
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            base.OnPaint(args);
            if (Outline.IsEmpty || Width < 3 || Height < 3) return;
            args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath shape = Rounded(new Rectangle(0, 0, Width - 1, Height - 1), radius))
            {
                if (OutlineStops != null && OutlineStops.Length > 1)
                {
                    using (var brush = new LinearGradientBrush(ClientRectangle, OutlineStops[0], OutlineStops[OutlineStops.Length - 1], 135F))
                    {
                        var blend = new ColorBlend(OutlineStops.Length) { Colors = OutlineStops,
                            Positions = Enumerable.Range(0, OutlineStops.Length).Select(i => i / (float)(OutlineStops.Length - 1)).ToArray() };
                        brush.InterpolationColors = blend;
                        using (Pen edge = new Pen(brush, 1.2F)) args.Graphics.DrawPath(edge, shape);
                    }
                }
                else using (Pen edge = new Pen(Outline)) args.Graphics.DrawPath(edge, shape);
            }
        }
    }

    private static Color Blend(Color background, Color foreground, double amount)
    {
        return Color.FromArgb(
            (int)Math.Round(background.R + (foreground.R-background.R)*amount),
            (int)Math.Round(background.G + (foreground.G-background.G)*amount),
            (int)Math.Round(background.B + (foreground.B-background.B)*amount));
    }

    private static Color SectionColor(Section section)
    {
        // The site uses one accent for every area; the section only changes the page copy.
        return section == null ? Glow : Accent;
    }

    private sealed class SectionHeader : Panel
    {
        internal Color Hue;
        internal SectionHeader(){ DoubleBuffered=true; }
        protected override void OnPaintBackground(PaintEventArgs args)
        {
            var g=args.Graphics;
            g.Clear(Canvas);
            if(Width<3||Height<3) return;
            var bounds=new Rectangle(0,0,Width-1,Height-1);
            g.SmoothingMode=SmoothingMode.AntiAlias;
            using(var region=Rounded(bounds,12))
            using(var fill=new LinearGradientBrush(bounds,Blend(Card,Hue,.09),Card,18F))
            using(var line=new Pen(CardBorder))
            {
                g.FillPath(fill,region);
                var state=g.Save();
                g.SetClip(region,CombineMode.Intersect);
                using(var grid=new Pen(Color.FromArgb(13,255,255,255)))
                {
                    for(int x=32;x<Width;x+=32) g.DrawLine(grid,x,0,x,Height);
                    for(int y=32;y<Height;y+=32) g.DrawLine(grid,0,y,Width,y);
                }
                using(var glow=new GraphicsPath())
                {
                    glow.AddEllipse(Width-260,-170,360,300);
                    using(var brush=new PathGradientBrush(glow){ CenterColor=Color.FromArgb(46,Hue), SurroundColors=new[]{ Color.FromArgb(0,Hue) } })
                        g.FillPath(brush,glow);
                }
                using(var circle=new Pen(Color.FromArgb(48,255,91,97)))
                {
                    g.DrawEllipse(circle,Width-91,-42,128,128);
                    g.DrawEllipse(circle,Width-114,-62,174,174);
                }
                PaintRedRule(g,Width,0);
                g.Restore(state);
                g.DrawPath(line,region);
            }
        }
    }

    private sealed class SurfacePanel : Panel
    {
        internal SurfacePanel() { DoubleBuffered = true; }
    }

    private ToolbarIcon CreateToolbarIcon(string label, int glyph)
    {
        var button = new ToolbarIcon { AccessibleName = label, Glyph = glyph, Cursor = Cursors.Hand,
            Size = new Size(39, 37), Margin = new Padding(5, 0, 0, 0), FlatStyle = FlatStyle.Flat };
        toolbarTips.SetToolTip(button, label);
        return button;
    }

    private sealed class StatusChip : Button
    {
        internal string Label = "", Value = "";
        internal Color Dot = Color.Empty, Tone = Ink;
        internal Font LabelFont, ValueFont;
        internal bool Avatar;
        internal StatusChip()
        {
            FlatStyle = FlatStyle.Flat; Cursor = Cursors.Hand; Height = 37; Margin = new Padding(6, 0, 0, 0);
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint, true);
        }
        internal void Fit()
        {
            int width = 24 + TextRenderer.MeasureText(Value, ValueFont, Size.Empty, TextFormatFlags.NoPadding).Width;
            if (Label.Length > 0) width += 8 + TextRenderer.MeasureText(Label, LabelFont, Size.Empty, TextFormatFlags.NoPadding).Width;
            if (Dot != Color.Empty) width += 14;
            if (Avatar) width += 30;
            Width = width;
            Invalidate();
        }
        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); Invalidate(); }
        protected override void OnPaint(PaintEventArgs args)
        {
            Graphics g = args.Graphics;
            g.Clear(Canvas);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            bool hover = ClientRectangle.Contains(PointToClient(Cursor.Position));
            using (var path = Rounded(new Rectangle(0, 0, Width - 1, Height - 1), Height / 2))
            using (var fill = new SolidBrush(hover ? Raised : Card))
            using (var border = new Pen(Focused ? Accent : Dot == Glow ? Blend(Line, Accent, .45) : Line))
            {
                g.FillPath(fill, path);
                g.DrawPath(border, path);
            }
            int x = 12;
            if (Avatar)
            {
                var circle = new Rectangle(5, 5, Height - 10, Height - 10);
                using (var ring = new LinearGradientBrush(circle, Accent, Color.FromArgb(70, 10, 22), 45f)) g.FillEllipse(ring, circle);
                using (var edge = new Pen(Glow, 1.2f)) g.DrawEllipse(edge, circle);
                string initial = Value.Length > 0 ? Value.Substring(0, 1).ToUpperInvariant() : "?";
                TextRenderer.DrawText(g, initial, ValueFont, circle, Color.White,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                x = circle.Right + 8;
            }
            if (Dot != Color.Empty)
            {
                using (var halo = new SolidBrush(Color.FromArgb(60, Dot))) g.FillEllipse(halo, x - 2, Height / 2 - 5, 10, 10);
                using (var dot = new SolidBrush(Dot)) g.FillEllipse(dot, x, Height / 2 - 3, 6, 6);
                x += 14;
            }
            const TextFormatFlags flags = TextFormatFlags.NoPadding | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine;
            if (Label.Length > 0)
            {
                int labelWidth = TextRenderer.MeasureText(Label, LabelFont, Size.Empty, TextFormatFlags.NoPadding).Width;
                TextRenderer.DrawText(g, Label, LabelFont, new Rectangle(x, 0, labelWidth + 2, Height), Glow, flags);
                x += labelWidth + 8;
            }
            TextRenderer.DrawText(g, Value, ValueFont, new Rectangle(x, 0, Width - x, Height), Enabled ? Tone : Muted, flags);
        }
    }

    private sealed class ToolbarIcon : Button
    {
        internal int Glyph;
        internal int Count;
        internal bool Selected;
        protected override void OnPaint(PaintEventArgs args)
        {
            Graphics g = args.Graphics;
            g.Clear(Canvas);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var path = Rounded(new Rectangle(0, 0, Width - 1, Height - 1), 10))
            using (var fill = new SolidBrush(Selected ? Active : ClientRectangle.Contains(PointToClient(Cursor.Position)) ? Raised : Card))
            using (var border = new Pen(Focused || Selected ? Accent : Line))
            {
                g.FillPath(fill, path);
                g.DrawPath(border, path);
            }
            g.TranslateTransform(Width / 2f - 9, Height / 2f - 9);
            using (var pen = new Pen(Enabled ? Ink : Muted, 1.45f) { StartCap = LineCap.Round, EndCap = LineCap.Round })
            {
                if (Glyph == 0)
                {
                    g.DrawLines(pen, new[] { new Point(7, 3), new Point(14, 3), new Point(12, 8), new Point(14, 11),
                        new Point(5, 11), new Point(8, 8), new Point(7, 3) });
                    g.DrawLine(pen, 9, 11, 9, 16);
                }
                else if (Glyph == 1)
                {
                    g.DrawArc(pen, 4, 3, 10, 10, 180, 180);
                    g.DrawLines(pen, new[] { new Point(4, 8), new Point(4, 11), new Point(2, 13),
                        new Point(16, 13), new Point(14, 11), new Point(14, 8) });
                    g.DrawArc(pen, 7, 13, 4, 3, 0, 180);
                }
                else
                {
                    g.DrawArc(pen, 3, 3, 12, 12, 36, 290);
                    g.DrawLines(pen, new[] { new Point(15, 3), new Point(15, 8), new Point(10, 8) });
                }
            }
            g.ResetTransform();
            if (Count > 0)
            {
                using (var badge = new SolidBrush(Accent)) g.FillEllipse(badge, Width - 14, 1, 12, 12);
                TextRenderer.DrawText(g, Count < 10 ? Count.ToString(PtBr) : "+", SystemFonts.CaptionFont,
                    new Rectangle(Width - 14, 0, 12, 13), Canvas,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
        }
    }

    private sealed class RoundButton : Button
    {
        private bool hover, down;
        internal bool Indicator;   // site nav "active" look: red gradient, red outline and a left bar

        internal RoundButton() { DoubleBuffered = true; }
        protected override void OnMouseEnter(EventArgs args) { base.OnMouseEnter(args); hover = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs args) { base.OnMouseLeave(args); hover = down = false; Invalidate(); }
        protected override void OnMouseDown(MouseEventArgs args) { base.OnMouseDown(args); down = true; Invalidate(); }
        protected override void OnMouseUp(MouseEventArgs args) { base.OnMouseUp(args); down = false; Invalidate(); }
        protected override void OnGotFocus(EventArgs args) { base.OnGotFocus(args); Invalidate(); }
        protected override void OnLostFocus(EventArgs args) { base.OnLostFocus(args); down = false; Invalidate(); }

        protected override void OnPaint(PaintEventArgs args)
        {
            if (Width < 3 || Height < 3) return;
            Color behind = Parent == null ? Canvas : Parent.BackColor;
            args.Graphics.Clear(behind.A == 255 ? behind : Canvas);
            args.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill = !Enabled ? Raised : down ? FlatAppearance.MouseDownBackColor :
                hover ? FlatAppearance.MouseOverBackColor : BackColor;
            using (GraphicsPath shape = Rounded(new Rectangle(1, 1, Width - 3, Height - 3), 10))
            using (SolidBrush brush = new SolidBrush(fill))
            {
                if (Indicator && Enabled)
                {
                    using (var gradient = new LinearGradientBrush(ClientRectangle, Blend(Rail, Accent, hover ? .26 : .20), Blend(Rail, Accent, .03), 0F))
                        args.Graphics.FillPath(gradient, shape);
                    using (Pen edge = new Pen(Blend(Rail, Accent, .30))) args.Graphics.DrawPath(edge, shape);
                    var state = args.Graphics.Save();
                    args.Graphics.SetClip(shape, CombineMode.Intersect);
                    using (SolidBrush bar = new SolidBrush(Accent)) args.Graphics.FillRectangle(bar, 1, 1, 3, Height - 2);
                    args.Graphics.Restore(state);
                }
                else
                args.Graphics.FillPath(brush, shape);
                if (FlatAppearance.BorderSize > 0 && !Indicator)
                    using (Pen edge = new Pen(FlatAppearance.BorderColor)) args.Graphics.DrawPath(edge, shape);
                if (Focused && ShowFocusCues)
                    using (Pen focus = new Pen(Violet)) args.Graphics.DrawPath(focus, shape);
            }
            Rectangle text = new Rectangle(Padding.Left, 0, Math.Max(0, Width - Padding.Horizontal), Height);
            TextFormatFlags alignment = TextAlign == ContentAlignment.MiddleLeft ? TextFormatFlags.Left : TextFormatFlags.HorizontalCenter;
            var flags=alignment|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.EndEllipsis;
            string[] lines=Height>=60?Text.Split('\n'):new[]{Text};
            int lineHeight=Math.Min(21,Height/lines.Length);
            for(int i=0;i<lines.Length;i++)
            {
                var line=lines.Length==1?text:new Rectangle(text.X,(Height-lineHeight*lines.Length)/2+i*lineHeight,text.Width,lineHeight);
                TextRenderer.DrawText(args.Graphics,lines[i],Font,line,Enabled&&i==0?ForeColor:Muted,flags);
            }
        }
    }

    // 1px line that fades transparent → red → transparent, used under the top bar and on hero cards.
    private static void PaintRedRule(Graphics g, int width, int y)
    {
        if (width < 4) return;
        var bounds = new Rectangle(0, y, width, 1);
        using (var brush = new LinearGradientBrush(new Rectangle(0, y, width, 2), Color.FromArgb(0, 255, 83, 92), Color.FromArgb(0, 255, 83, 92), 0F))
        {
            brush.InterpolationColors = new ColorBlend(3) { Colors = new[] { Color.FromArgb(0, 255, 83, 92),
                Color.FromArgb(210, 255, 83, 92), Color.FromArgb(0, 255, 83, 92) }, Positions = new[] { 0F, .5F, 1F } };
            g.FillRectangle(brush, bounds);
        }
    }

    // "7x Intelligence" with the 7x in the brand red, as in the site's Brand component.
    private Control BrandName()
    {
        FlowLayoutPanel name = Flow(false);
        name.Dock = DockStyle.None;
        name.AutoSize = true;
        name.BackColor = Color.Transparent;
        Label mark = Caption("7x", strong, Color.FromArgb(255, 69, 75));
        Label rest = Caption("Intelligence", strong, Ink);
        rest.Margin = new Padding(0);
        name.Controls.AddRange(new Control[] { mark, rest });
        return name;
    }

    private sealed class LoadingStrip : Control
    {
        private readonly Stopwatch elapsed = Stopwatch.StartNew();
        private readonly Timer timer = new Timer { Interval = 19 };
        internal LoadingStrip()
        {
            DoubleBuffered = true;
            timer.Tick += delegate { Invalidate(); };
            if (SystemInformation.IsMenuAnimationEnabled) timer.Start();
        }
        protected override void OnPaint(PaintEventArgs args)
        {
            args.Graphics.Clear(Line);
            int segment = Math.Max(32, Width / 4);
            int position = timer.Enabled ? (int)((elapsed.Elapsed.TotalMilliseconds % 850) / 850 * (Width + segment)) - segment : 0;
            using (SolidBrush brush = new SolidBrush(Violet))
                args.Graphics.FillRectangle(brush, position, 0, segment, Height);
        }
        protected override void Dispose(bool disposing)
        {
            if (disposing) timer.Dispose();
            base.Dispose(disposing);
        }
    }
}
