using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Row = System.Collections.Generic.Dictionary<string, object>;

// Último estado de cada aba, cifrado com a conta do Windows (DPAPI). Ao abrir o app as abas aparecem na hora
// com o que foi visto da última vez e são atualizadas em segundo plano.
internal sealed partial class SevenXWindow
{
    private static readonly string CachePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "7x Intelligence", "pages.dat");
    private const string BoardKey = "#board", RecentKey = "#recent", AccountKey = "#account";
    private string cacheAccount = "";
    private bool cacheSaveQueued;

    private void RestoreCache(string account)
    {
        cacheAccount = account.ToLowerInvariant();
        try
        {
            if (!File.Exists(CachePath)) return;
            byte[] clear = ProtectedData.Unprotect(File.ReadAllBytes(CachePath), null, DataProtectionScope.CurrentUser);
            var json = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue, RecursionLimit = 256 };
            var stored = json.Deserialize<Dictionary<string, Row[]>>(Encoding.UTF8.GetString(clear));
            Row[] owner;
            if (stored == null || !stored.TryGetValue(AccountKey, out owner) || owner.Length != 1 ||
                Cell(owner[0], "email") != cacheAccount) return;
            foreach (KeyValuePair<string, Row[]> entry in stored)
            {
                if (entry.Value == null || entry.Key == AccountKey) continue;
                if (entry.Key == BoardKey) liveBoard = entry.Value;
                else if (entry.Key == RecentKey) recentResults = entry.Value;
                else pageCache[entry.Key] = entry.Value;
            }
            gotBoard = liveBoard.Length > 0;
        }
        catch (CryptographicException) { }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (ArgumentException) { }
        catch (InvalidOperationException) { }
    }

    private async void QueueCacheSave()
    {
        if (cacheSaveQueued || cacheAccount.Length == 0) return;
        cacheSaveQueued = true;
        await Task.Delay(5000);
        cacheSaveQueued = false;
        if (IsDisposed || api == null) return;
        var copy = pageCache.Where(entry => entry.Value.Length <= 400)
            .ToDictionary(entry => entry.Key, entry => entry.Value);
        copy[BoardKey] = liveBoard;
        copy[RecentKey] = recentResults;
        copy[AccountKey] = new[] { new Row { { "email", cacheAccount } } };
        await Task.Run(delegate
        {
            try
            {
                var json = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue, RecursionLimit = 256 };
                byte[] sealedData = ProtectedData.Protect(Encoding.UTF8.GetBytes(json.Serialize(copy)), null,
                    DataProtectionScope.CurrentUser);
                Directory.CreateDirectory(Path.GetDirectoryName(CachePath));
                string pending = CachePath + ".tmp";
                File.WriteAllBytes(pending, sealedData);
                if (File.Exists(CachePath)) File.Replace(pending, CachePath, null);
                else File.Move(pending, CachePath);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (CryptographicException) { }
            catch (InvalidOperationException) { }
        });
    }

    private static void ForgetCache()
    {
        try { if (File.Exists(CachePath)) File.Delete(CachePath); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}
