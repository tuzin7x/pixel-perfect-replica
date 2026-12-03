using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

internal sealed class RememberedSignIn
{
    public RememberedSignIn() { }
    public string Email { get; set; }
    public string RefreshToken { get; set; }

    private static readonly string FilePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "7x Intelligence", "session.dat");

    internal static RememberedSignIn Load()
    {
        try
        {
            if (!File.Exists(FilePath)) return null;
            byte[] data = ProtectedData.Unprotect(File.ReadAllBytes(FilePath), null, DataProtectionScope.CurrentUser);
            try
            {
                var session = new JavaScriptSerializer().Deserialize<RememberedSignIn>(Encoding.UTF8.GetString(data));
                return session != null && !String.IsNullOrWhiteSpace(session.Email) &&
                    !String.IsNullOrWhiteSpace(session.RefreshToken) ? session : null;
            }
            finally { Array.Clear(data, 0, data.Length); }
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
        catch (CryptographicException) { return null; }
        catch (InvalidOperationException) { return null; }
        catch (ArgumentException) { return null; }
    }

    internal static void Save(string email, string refreshToken)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(FilePath));
        var entry = new RememberedSignIn { Email = email, RefreshToken = refreshToken };
        byte[] clear = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(entry));
        string pending = FilePath + "." + Guid.NewGuid().ToString("N");
        try
        {
            File.WriteAllBytes(pending, ProtectedData.Protect(clear, null, DataProtectionScope.CurrentUser));
            if (File.Exists(FilePath)) File.Replace(pending, FilePath, null);
            else File.Move(pending, FilePath);
        }
        finally
        {
            Array.Clear(clear, 0, clear.Length);
            if (File.Exists(pending)) File.Delete(pending);
        }
    }

    internal static void Forget()
    {
        if (File.Exists(FilePath)) File.Delete(FilePath);
    }
}
