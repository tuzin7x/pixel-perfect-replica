using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

// Sessao lembrada no Gerenciador de Credenciais do Windows (Cofre do usuario).
// So o refresh token da conta fica no PC; chaves do servidor nunca chegam ao cliente.
internal sealed class RememberedSignIn
{
    public RememberedSignIn() { }
    public string Email { get; set; }
    public string RefreshToken { get; set; }

    private const string Target = "7x Intelligence/session";
    private const int CredTypeGeneric = 1;
    private const int CredPersistLocalMachine = 2;
    private const int ErrorNotFound = 1168;

    // arquivo DPAPI das versoes anteriores: migrado e apagado na primeira leitura
    private static readonly string LegacyPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "7x Intelligence", "session.dat");

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential
    {
        public int Flags;
        public int Type;
        public string TargetName;
        public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public int CredentialBlobSize;
        public IntPtr CredentialBlob;
        public int Persist;
        public int AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias;
        public string UserName;
    }

    [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredRead(string target, int type, int flags, out IntPtr credential);

    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredWrite(ref Credential credential, int flags);

    [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredDelete(string target, int type, int flags);

    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr buffer);

    internal static RememberedSignIn Load()
    {
        IntPtr handle;
        if (CredRead(Target, CredTypeGeneric, 0, out handle))
        {
            try
            {
                var cred = (Credential)Marshal.PtrToStructure(handle, typeof(Credential));
                if (cred.CredentialBlobSize <= 0 || cred.CredentialBlob == IntPtr.Zero) return null;
                byte[] blob = new byte[cred.CredentialBlobSize];
                Marshal.Copy(cred.CredentialBlob, blob, 0, blob.Length);
                try
                {
                    string token = Encoding.UTF8.GetString(blob);
                    return !String.IsNullOrWhiteSpace(cred.UserName) && !String.IsNullOrWhiteSpace(token)
                        ? new RememberedSignIn { Email = cred.UserName, RefreshToken = token } : null;
                }
                finally { Array.Clear(blob, 0, blob.Length); }
            }
            finally { CredFree(handle); }
        }
        return MigrateLegacy();
    }

    private static RememberedSignIn MigrateLegacy()
    {
        try
        {
            if (!File.Exists(LegacyPath)) return null;
            byte[] data = ProtectedData.Unprotect(File.ReadAllBytes(LegacyPath), null, DataProtectionScope.CurrentUser);
            RememberedSignIn session;
            try { session = new JavaScriptSerializer().Deserialize<RememberedSignIn>(Encoding.UTF8.GetString(data)); }
            finally { Array.Clear(data, 0, data.Length); }
            File.Delete(LegacyPath);
            if (session == null || String.IsNullOrWhiteSpace(session.Email) || String.IsNullOrWhiteSpace(session.RefreshToken)) return null;
            Save(session.Email, session.RefreshToken);
            return session;
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
        catch (CryptographicException) { return null; }
        catch (InvalidOperationException) { return null; }
        catch (ArgumentException) { return null; }
        catch (Win32Exception) { return null; }
    }

    internal static void Save(string email, string refreshToken)
    {
        byte[] blob = Encoding.UTF8.GetBytes(refreshToken ?? "");
        if (blob.Length == 0 || blob.Length > 2560) throw new ArgumentException("Sessao invalida para o cofre do Windows.");
        IntPtr buffer = Marshal.AllocHGlobal(blob.Length);
        try
        {
            Marshal.Copy(blob, 0, buffer, blob.Length);
            var cred = new Credential
            {
                Type = CredTypeGeneric, TargetName = Target, UserName = email, Comment = "Sessao do app 7x Intelligence",
                CredentialBlob = buffer, CredentialBlobSize = blob.Length, Persist = CredPersistLocalMachine
            };
            if (!CredWrite(ref cred, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        finally
        {
            for (int i = 0; i < blob.Length; i++) Marshal.WriteByte(buffer, i, 0);
            Marshal.FreeHGlobal(buffer);
            Array.Clear(blob, 0, blob.Length);
        }
    }

    internal static void Forget()
    {
        if (!CredDelete(Target, CredTypeGeneric, 0))
        {
            int error = Marshal.GetLastWin32Error();
            if (error != ErrorNotFound) throw new Win32Exception(error);
        }
        if (File.Exists(LegacyPath)) File.Delete(LegacyPath);
    }
}
