using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Threading.Tasks;
using System.Threading;
using System.Web.Script.Serialization;
using Row = System.Collections.Generic.Dictionary<string, object>;

internal sealed class SevenXApi : IDisposable
{
    private readonly HttpClient http;
    private readonly JavaScriptSerializer json = new JavaScriptSerializer();
    private string access;
    private string refresh;
    private DateTime expires;
    internal string RefreshToken { get { return refresh; } }
    internal event Action<string> RefreshTokenChanged;
    private readonly System.Threading.SemaphoreSlim renewal = new System.Threading.SemaphoreSlim(1);

    internal SevenXApi(Uri address, HttpMessageHandler handler = null)
    {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        http = new HttpClient(handler ?? new HttpClientHandler { AllowAutoRedirect = false });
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
                    if (path.Contains("grant_type=refresh_token") &&
                        (response.StatusCode == HttpStatusCode.BadRequest || response.StatusCode == HttpStatusCode.Unauthorized))
                        throw new SavedSessionExpiredException();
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
        var changed = RefreshTokenChanged;
        if (changed != null) changed(refresh);
    }

    internal Task SignIn(string email, string password)
    {
        return StartSession("password", new Row { { "email", email }, { "password", password } });
    }

    internal Task Resume(string refreshToken)
    {
        return StartSession("refresh_token", new Row { { "refresh_token", refreshToken } });
    }

    internal async Task<Row[]> Read(string path)
    {
        string token = await AccessToken();
        return json.Deserialize<Row[]>(await Send(HttpMethod.Get, "rest/v1/" + path, null, token));
    }

    internal async Task AddEliteWallet(string address)
    {
        string token = await AccessToken();
        await Send(HttpMethod.Post, "rest/v1/rpc/sevenx_bot_add_elite", new Row { { "p_address", address } }, token);
    }

    internal async Task ListenChanges(Action<string> receive, CancellationToken stop,
        Action<Row> matchChanged = null, Action<bool> matchCapability = null)
    {
        string token = await AccessToken();
        using (var request = new HttpRequestMessage(HttpMethod.Get, "events"))
        {
            request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
            request.Headers.Accept.ParseAdd("text/event-stream");
            using (HttpResponseMessage response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, stop))
            {
                response.EnsureSuccessStatusCode();
                if (response.Content.Headers.ContentType == null ||
                    response.Content.Headers.ContentType.MediaType != "text/event-stream") throw new IOException("Canal ao vivo indisponível.");
                using (stop.Register(response.Dispose))
                using (var reader = new StreamReader(await response.Content.ReadAsStreamAsync()))
                {
                    string kind = "";
                    string value = "";
                    while (!stop.IsCancellationRequested)
                    {
                        string line = await reader.ReadLineAsync();
                        if (line == null) break;
                        if (line.StartsWith("event: ", StringComparison.Ordinal)) kind = line.Substring(7);
                        else if (line.StartsWith("data: ", StringComparison.Ordinal)) value = line.Substring(6);
                        else if (line.Length == 0)
                        {
                            if (kind == "ready")
                            {
                                if (matchCapability != null)
                                {
                                    Row capabilities = value.StartsWith("{", StringComparison.Ordinal)
                                        ? json.Deserialize<Row>(value) : null;
                                    object enabled;
                                    matchCapability(capabilities != null && capabilities.TryGetValue("matchDeltas", out enabled) && Equals(enabled, true));
                                }
                                receive("");
                            }
                            if (kind == "change" && value.Length != 0) receive(value);
                            if (kind == "match" && value.Length != 0 && matchChanged != null) matchChanged(json.Deserialize<Row>(value));
                            kind = value = "";
                        }
                    }
                }
            }
        }
    }

    internal async Task WatchFixture(Guid fixture)
    {
        string token = await AccessToken();
        await Send(HttpMethod.Post, "rest/v1/rpc/sevenx_cito_watch_fixture",
            new Row { { "fixture", fixture.ToString("D") } }, token);
    }

    internal async Task<Row> RefreshStreams(Guid fixture, bool request)
    {
        string token = await AccessToken();
        string id = fixture.ToString("D");
        string result = request
            ? await Send(HttpMethod.Post, "rest/v1/rpc/sevenx_streams_refresh", new Row { { "fixture", id } }, token)
            : await Send(HttpMethod.Get, "rest/v1/rpc/sevenx_streams_status?fixture=" + id, null, token);
        return json.Deserialize<Row[]>(result).FirstOrDefault();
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

internal sealed class SavedSessionExpiredException : InvalidOperationException
{
    internal SavedSessionExpiredException() : base("Sua sessão expirou. Entre com a senha para salvar o acesso novamente.") { }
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
