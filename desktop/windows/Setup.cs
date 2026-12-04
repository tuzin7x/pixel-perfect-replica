using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Setup
{
    private const string Name = "7x Intelligence";
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\7xIntelligence";
    private static readonly string InstallDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "7x Intelligence");
    private static readonly string InstalledExe = Path.Combine(InstallDir, "7x Intelligence.exe");
    private static readonly Uri Backend = new Uri("https://7x.70-34-199-35.sslip.io/");
    private static readonly string ShortcutPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk");

    [STAThread]
    private static int Main(string[] args)
    {
        MatchRoomRuntime.Register();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            if (args.Length == 1 && args[0] == "--launch") Launch();
            else if (args.Length == 2 && args[0] == "--apply-update")
                AppUpdate.Apply(Int32.Parse(args[1], System.Globalization.CultureInfo.InvariantCulture), InstalledExe);
            else if (args.Length == 1 && args[0] == "--uninstall") Uninstall();
            else if (args.Length == 0 && String.Equals(Assembly.GetExecutingAssembly().Location, InstalledExe, StringComparison.OrdinalIgnoreCase)) Launch();
            else if (args.Length == 0) Install();
            else throw new ArgumentException("Opção desconhecida.");
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void Install()
    {
        if (MessageBox.Show("Instalar o 7x Intelligence neste computador?", Name,
            MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;

        Directory.CreateDirectory(InstallDir);
        string source = Assembly.GetExecutingAssembly().Location;
        if (!String.Equals(source, InstalledExe, StringComparison.OrdinalIgnoreCase))
            File.Copy(source, InstalledExe, true);
        CreateShortcut();
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", Name);
            key.SetValue("DisplayVersion", AppUpdate.Current.ToString());
            key.SetValue("DisplayIcon", InstalledExe);
            key.SetValue("InstallLocation", InstallDir);
            key.SetValue("UninstallString", Quote(InstalledExe) + " --uninstall");
            key.SetValue("NoModify", 1);
            key.SetValue("NoRepair", 1);
        }
        MessageBox.Show("Instalação concluída. Abra o 7x Intelligence pelo menu Iniciar.", Name,
            MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private static void CreateShortcut()
    {
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
        object link = null;
        try
        {
            link = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod,
                null, shell, new object[] { ShortcutPath });
            Type type = link.GetType();
            type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { InstalledExe });
            type.InvokeMember("Arguments", BindingFlags.SetProperty, null, link, new object[] { "--launch" });
            type.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { Name });
            type.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
        }
        finally
        {
            if (link != null) Marshal.FinalReleaseComObject(link);
            Marshal.FinalReleaseComObject(shell);
        }
    }

    private static string Quote(string value)
    {
        return "\"" + value + "\"";
    }

    private static void Launch()
    {
        Application.Run(new SevenXWindow(Backend, null,
            String.Equals(Assembly.GetExecutingAssembly().Location, InstalledExe, StringComparison.OrdinalIgnoreCase)));
    }

    private static void Uninstall()
    {
        if (MessageBox.Show("Desinstalar o 7x Intelligence deste computador?", Name,
            MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;

        try { RememberedSignIn.Forget(); } catch (System.ComponentModel.Win32Exception) { }
        File.Delete(ShortcutPath);
        File.Delete(Path.Combine(InstallDir, "site.txt"));
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);

        // A running executable cannot delete itself. Wait for this process in the system shell.
        string command = "Start-Sleep -Milliseconds 300; Wait-Process -Id " + Process.GetCurrentProcess().Id
            + " -ErrorAction SilentlyContinue; Remove-Item -LiteralPath '" + InstalledExe.Replace("'", "''")
            + "' -Force; if (-not (Get-ChildItem -LiteralPath '" + InstallDir.Replace("'", "''")
            + "' -Force)) { Remove-Item -LiteralPath '" + InstallDir.Replace("'", "''") + "' }";
        string encoded = Convert.ToBase64String(Encoding.Unicode.GetBytes(command));
        string powershell = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe");
        Process.Start(new ProcessStartInfo(powershell, "-NoProfile -NonInteractive -EncodedCommand " + encoded)
        {
            UseShellExecute = false,
            CreateNoWindow = true
        });
    }
}
