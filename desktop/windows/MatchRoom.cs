using System;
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
    private bool ready, loading;
    private DateTime nextDetail;

    internal string Fixture { get; private set; }
    internal Exception InitializationError { get; private set; }
    internal event Action PlaybackUnavailable;

    internal MatchRoom(string fixture)
    {
        Fixture = fixture;
        Dock = DockStyle.Fill;
        BackColor = Color.FromArgb(10, 11, 14);
        status = new Label { Dock = DockStyle.Fill, ForeColor = Color.Gainsboro, TextAlign = ContentAlignment.MiddleCenter,
            Text = "Abrindo a sala da partida…" };
        Controls.Add(status);
    }

    internal async Task Connect()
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
                if (args.Source != room.AbsoluteUri || args.WebMessageAsJson != "\"room-ready\"") return;
                ready = true;
                view.Visible = true;
                view.BringToFront();
                Publish();
            };
            core.Navigate(room.AbsoluteUri);
            await Task.Delay(8000);
            if (!ready) ShowUnavailable();
        }
        catch (Exception error)
        {
            if (error is OutOfMemoryException) throw;
            InitializationError = error;
            ShowUnavailable();
        }
    }

    internal async Task Update(Row match, SevenXApi api)
    {
        this.match = match;
        Publish();
        Guid id;
        if (loading || DateTime.UtcNow < nextDetail || !Guid.TryParse(Fixture, out id)) return;
        loading = true;
        try
        {
            Row[] rows = await api.Read("rpc/sevenx_cito_match_room?fixture=" + id.ToString("D"));
            if (IsDisposed) return;
            detail = rows.Length == 0 ? new Row() : rows[0];
            detail["loaded"] = true;
            nextDetail = DateTime.UtcNow.AddSeconds(30);
            Publish();
        }
        catch (HttpRequestException) { nextDetail = DateTime.UtcNow.AddSeconds(15); }
        catch (TaskCanceledException) { nextDetail = DateTime.UtcNow.AddSeconds(15); }
        catch (InvalidOperationException) { nextDetail = DateTime.UtcNow.AddSeconds(15); }
        finally { loading = false; }
    }

    private void Publish()
    {
        if (IsDisposed || !ready || match == null) return;
        view.CoreWebView2.PostWebMessageAsJson(serializer.Serialize(new Row { { "match", match }, { "detail", detail ?? new Row() } }));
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
        status.Text = "Transmissão indisponível no player do Windows.";
        var unavailable = PlaybackUnavailable;
        if (unavailable != null) unavailable();
    }
}
