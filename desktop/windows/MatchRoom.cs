using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal static class MatchRoomRuntime
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr LoadLibrary(string path);

    internal static string CachePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "7x Intelligence", "WebView2");
    private static bool nativeReady;

    internal static void Register()
    {
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
        {
            string name = new AssemblyName(args.Name).Name;
            string resource = name == "Microsoft.Web.WebView2.Core" ? "SevenX.WebView.Core.dll"
                : name == "Microsoft.Web.WebView2.WinForms" ? "SevenX.WebView.WinForms.dll" : null;
            return resource == null ? null : Assembly.Load(ReadResource(resource));
        };
    }

    internal static string Initialize()
    {
        if (!nativeReady)
        {
            string arch = !Environment.Is64BitProcess ? "x86"
                : Environment.GetEnvironmentVariable("PROCESSOR_ARCHITECTURE") == "ARM64" ? "arm64" : "x64";
            string directory = Path.Combine(CachePath, "sdk-1.0.2792.45", arch);
            Directory.CreateDirectory(directory);
            string loader = Path.Combine(directory, "WebView2Loader.dll");
            if (!File.Exists(loader))
            {
                string staged = Path.Combine(directory, Guid.NewGuid().ToString("N") + ".tmp");
                try
                {
                    File.WriteAllBytes(staged, ReadResource("SevenX.WebView.Loader." + arch + ".dll"));
                    try { File.Move(staged, loader); }
                    catch (IOException) { if (!File.Exists(loader)) throw; }
                }
                finally { File.Delete(staged); }
            }
            if (LoadLibrary(loader) == IntPtr.Zero) throw new InvalidOperationException("O player WebView2 não iniciou.");
            nativeReady = true;
        }
        return Path.Combine(CachePath, "Profile");
    }

    private static byte[] ReadResource(string name)
    {
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var content = new MemoryStream())
        {
            if (stream == null) throw new InvalidOperationException("Arquivos do player indisponíveis.");
            stream.CopyTo(content);
            return content.ToArray();
        }
    }
}

internal sealed class MatchRoom : Panel
{
    private static readonly Uri room = new Uri("https://7x.70-34-199-35.sslip.io/windows/match-room");
    private readonly JavaScriptSerializer serializer = new JavaScriptSerializer();
    private readonly Label status;
    private WebView2 view;
    private Row match, detail;
    private SevenXApi session;
    private readonly TaskCompletionSource<bool> pageReady = new TaskCompletionSource<bool>();
    private Task connection;
    private bool ready, loading;
    private int visit, streamLookupRevision;
    private DateTime nextDetail, nextWatch;
    private bool refreshingStreams;
    private readonly Dictionary<string, Tuple<Row, DateTime>> roomCache = new Dictionary<string, Tuple<Row, DateTime>>();
    private static readonly string[] StateFields = { "map_name", "current_round", "round1", "round2", "bomb_planted",
        "captured_at", "map_seen_at", "round_clock", "round_clock_at", "bomb_detail" };
    private static readonly string[] PlayerFields = { "players", "players_at" };

    internal string Fixture { get; private set; }
    internal Exception InitializationError { get; private set; }
    internal event Action PlaybackUnavailable;

    internal MatchRoom(string fixture = null)
    {
        Fixture = fixture;
        Dock = DockStyle.Fill;
        BackColor = Color.FromArgb(10, 11, 14);
        status = new Label { Dock = DockStyle.Fill, ForeColor = Color.Gainsboro, TextAlign = ContentAlignment.MiddleCenter,
            Text = "Abrindo a sala da partida…" };
        Controls.Add(status);
    }

    internal Task Connect()
    {
        return connection ?? (connection = OpenPage());
    }

    private async Task OpenPage()
    {
        try
        {
            string profile = MatchRoomRuntime.Initialize();
            view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor, Visible = false };
            Controls.Add(view);
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs args)
            {
                args.Cancel = !String.Equals(args.Uri, room.AbsoluteUri, StringComparison.Ordinal);
            };
            core.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs args)
            {
                if (!args.IsSuccess) ShowUnavailable();
            };
            core.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs args)
            {
                args.Handled = true;
                Uri destination;
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out destination) && destination.Scheme == "https" &&
                    (destination.Host == "www.twitch.tv" || destination.Host == "twitch.tv" ||
                    destination.Host == "www.youtube.com" || destination.Host == "youtube.com" ||
                    destination.Host == "youtu.be" || destination.Host == "kick.com" || destination.Host == "www.kick.com"))
                {
                    try { Process.Start(new ProcessStartInfo(destination.AbsoluteUri) { UseShellExecute = true }); }
                    catch (System.ComponentModel.Win32Exception) { }
                }
            };
            core.WebMessageReceived += delegate(object sender, CoreWebView2WebMessageReceivedEventArgs args)
            {
                if (args.Source != room.AbsoluteUri) return;
                if (args.WebMessageAsJson == "\"room-ready\"")
                {
                    ready = true;
                    view.Visible = true;
                    view.BringToFront();
                    Publish();
                    pageReady.TrySetResult(true);
                }
                else if (args.WebMessageAsJson == "\"consult-lives\"") ConsultLives();
            };
            core.Navigate(room.AbsoluteUri);
            if (await Task.WhenAny(pageReady.Task, Task.Delay(8000)) != pageReady.Task) ShowUnavailable();
        }
        catch (Exception error)
        {
            if (error is OutOfMemoryException) throw;
            InitializationError = error;
            ShowUnavailable();
        }
    }

    internal void SelectFixture(string fixture)
    {
        if (Fixture == fixture) return;
        visit++;
        Fixture = fixture;
        match = detail = null;
        session = null;
        loading = refreshingStreams = false;
        nextDetail = nextWatch = DateTime.MinValue;
        Tuple<Row, DateTime> cached;
        if (fixture != null && roomCache.TryGetValue(fixture, out cached))
        {
            detail = new Row(cached.Item1);
            nextDetail = cached.Item2;
        }
        if (ready && !IsDisposed) view.CoreWebView2.PostWebMessageAsJson("{\"reset\":true}");
    }

    internal async Task Update(Row snapshot, SevenXApi api)
    {
        session = api;
        Row previous = match;
        match = new Row(snapshot);
        if (previous != null)
        {
            if (Newer(previous, match, "captured_at") || Newer(previous, match, "players_at"))
                MergeDelta(match, previous);
        }
        status.Text = Display(match, "team1") + "  " + (Display(match, "series1") ?? "–") + " : " +
            (Display(match, "series2") ?? "–") + "  " + Display(match, "team2");
        Publish();
        Guid id;
        if (loading || DateTime.UtcNow < nextDetail || !Guid.TryParse(Fixture, out id)) return;
        int opening = visit;
        int lookupRevision = streamLookupRevision;
        loading = true;
        try
        {
            Row[] rows = await api.Read("rpc/sevenx_cito_match_room?fixture=" + id.ToString("D"));
            if (!StillOpen(opening)) return;
            Row updated = rows.Length == 0 ? new Row() : rows[0];
            try
            {
                updated["bot_analysis"] = await api.Read("rpc/sevenx_bot_app_feed?p_fixture=" + id.ToString("D"));
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { }
            catch (InvalidOperationException) { }
            if (!StillOpen(opening)) return;
            object currentStreams;
            if ((refreshingStreams || lookupRevision != streamLookupRevision) && detail != null && detail.TryGetValue("streams", out currentStreams))
            {
                updated["streams"] = currentStreams;
                object lookup;
                if (detail.TryGetValue("stream_lookup", out lookup)) updated["stream_lookup"] = lookup;
            }
            detail = updated;
            detail["loaded"] = true;
            nextDetail = DateTime.UtcNow.AddSeconds(30);
            CacheDetail();
            Publish();
        }
        catch (HttpRequestException) { DelayDetails(opening); }
        catch (TaskCanceledException) { DelayDetails(opening); }
        catch (InvalidOperationException) { DelayDetails(opening); }
        finally { if (StillOpen(opening)) loading = false; }
    }

    internal void InvalidateBotDetails()
    {
        nextDetail = DateTime.MinValue;
    }

    private bool StillOpen(int opening) { return !IsDisposed && visit == opening; }

    private void DelayDetails(int opening)
    {
        if (StillOpen(opening)) nextDetail = DateTime.UtcNow.AddSeconds(15);
    }

    private void CacheDetail()
    {
        if (roomCache.Count >= 24 && !roomCache.ContainsKey(Fixture)) roomCache.Clear();
        roomCache[Fixture] = Tuple.Create(new Row(detail), nextDetail);
    }

    internal async Task Watch()
    {
        Guid fixture;
        if (session == null || !Guid.TryParse(Fixture, out fixture) || DateTime.UtcNow < nextWatch) return;
        nextWatch = DateTime.UtcNow.AddSeconds(20);
        try { await session.WatchFixture(fixture); }
        catch (HttpRequestException) { }
        catch (TaskCanceledException) { }
        catch (InvalidOperationException) { }
    }

    private async void ConsultLives()
    {
        Guid fixture;
        if (refreshingStreams || session == null || !Guid.TryParse(Fixture, out fixture)) return;
        var api = session;
        int opening = visit;
        refreshingStreams = true;
        try
        {
            Row result = await api.RefreshStreams(fixture, true);
            DateTime deadline = DateTime.UtcNow.AddSeconds(9);
            while (StillOpen(opening) && Display(result, "status") == "pending" && DateTime.UtcNow < deadline)
            {
                ApplyStreams(result, true);
                await Task.Delay(650);
                if (!StillOpen(opening)) return;
                result = await api.RefreshStreams(fixture, false);
            }
            if (StillOpen(opening)) ApplyStreams(result, false);
        }
        catch (HttpRequestException) { if (StillOpen(opening)) ApplyStreams(null, false); }
        catch (TaskCanceledException) { if (StillOpen(opening)) ApplyStreams(null, false); }
        catch (InvalidOperationException) { if (StillOpen(opening)) ApplyStreams(null, false); }
        finally { if (StillOpen(opening)) refreshingStreams = false; }
    }

    private void ApplyStreams(Row source, bool pending)
    {
        detail = detail ?? new Row();
        object streams;
        if (source != null && source.TryGetValue("streams", out streams))
            detail["streams"] = streams;
        detail["stream_lookup"] = pending ? "pending" : Display(source, "status") == "ready" ? "ready" : "unavailable";
        streamLookupRevision++;
        Publish();
    }

    internal void ApplyDelta(Row delta)
    {
        if (match == null || Fixture != Display(delta, "id")) return;
        string lastState = Display(match, "captured_at");
        string lastPlayers = Display(match, "players_at");
        if (!MergeDelta(match, delta) || !ready || IsDisposed) return;
        var patch = new Row { { "id", Fixture }, { "status", match["status"] }, { "liveUnavailable", false } };
        if (lastState != Display(match, "captured_at")) Copy(match, patch, StateFields);
        if (lastPlayers != Display(match, "players_at"))
        {
            patch["players"] = null;
            patch["players_at"] = null;
            Copy(match, patch, PlayerFields);
        }
        view.CoreWebView2.PostWebMessageAsJson(serializer.Serialize(new Row { { "delta", patch } }));
    }

    internal static bool MergeDelta(Row target, Row delta)
    {
        bool freshState = Newer(delta, target, "captured_at");
        bool freshPlayers = Newer(delta, target, "players_at") &&
            (freshState || Display(target, "captured_at") == null || SameRound(delta, target));
        if (freshState)
        {
            if (!SameRound(target, delta) && !freshPlayers)
                foreach (string field in PlayerFields) target.Remove(field);
            Copy(delta, target, StateFields);
            target["status"] = "live";
            target.Remove("liveUnavailable");
        }
        if (freshPlayers)
        {
            Copy(delta, target, PlayerFields);
            target["status"] = "live";
        }
        return freshState || freshPlayers;
    }

    private static bool SameRound(Row first, Row second)
    {
        return Display(first, "map_name") == Display(second, "map_name") &&
            Display(first, "current_round") == Display(second, "current_round");
    }

    private static string Display(Row row, string field)
    {
        object value;
        return row != null && row.TryGetValue(field, out value) && value != null ? Convert.ToString(value) : null;
    }

    private static bool Newer(Row incoming, Row current, string field)
    {
        DateTimeOffset next, old;
        return DateTimeOffset.TryParse(Display(incoming, field), out next) &&
            (!DateTimeOffset.TryParse(Display(current, field), out old) || next > old);
    }

    private static void Copy(Row source, Row target, string[] fields)
    {
        foreach (string field in fields)
        {
            object value;
            if (source.TryGetValue(field, out value)) target[field] = value;
        }
    }

    private void Publish()
    {
        if (IsDisposed || !ready || match == null) return;
        view.CoreWebView2.PostWebMessageAsJson(serializer.Serialize(new Row
            { { "match", match }, { "detail", detail ?? new Row() }, { "streamRefresh", true } }));
    }

    internal void LiveUnavailable()
    {
        if (match == null || match.ContainsKey("liveUnavailable")) return;
        match["liveUnavailable"] = true;
        Publish();
    }

    private void ShowUnavailable()
    {
        if (IsDisposed) return;
        if (ready) return;
        pageReady.TrySetResult(false);
        if (InitializationError == null) InitializationError = new InvalidOperationException("O painel não respondeu.");
        status.Text = "Transmissão indisponível no player do Windows.";
        var unavailable = PlaybackUnavailable;
        if (unavailable != null) unavailable();
    }
}
