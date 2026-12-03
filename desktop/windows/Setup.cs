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
    private static readonly string AddressFile = Path.Combine(InstallDir, "site.txt");
    private static readonly string ShortcutPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk");

    [STAThread]
    private static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            if (args.Length == 1 && args[0] == "--launch") Launch();
            else if (args.Length == 1 && args[0] == "--uninstall") Uninstall();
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

    private static bool TryAddress(string value, out Uri address)
    {
        return Uri.TryCreate(value.Trim(), UriKind.Absolute, out address)
            && address.Scheme == Uri.UriSchemeHttps
            && address.Host.Length > 0
            && address.UserInfo.Length == 0
            && address.Query.Length == 0
            && address.Fragment.Length == 0
            && value.IndexOfAny(new[] { '"', '\\', '\r', '\n' }) < 0;
    }

    private static Uri AskAddress()
    {
        using (Form form = new Form())
        {
            form.Text = "Instalar " + Name;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.FormBorderStyle = FormBorderStyle.FixedDialog;
            form.MaximizeBox = false;
            form.MinimizeBox = false;
            form.ClientSize = new Size(460, 112);

            Label label = new Label { Text = "Endereço HTTPS do 7x Intelligence", AutoSize = true, Location = new Point(12, 12) };
            TextBox input = new TextBox { Location = new Point(12, 34), Width = 436 };
            Button install = new Button { Text = "Instalar", Location = new Point(291, 72) };
            Button cancel = new Button { Text = "Cancelar", Location = new Point(373, 72), DialogResult = DialogResult.Cancel };
            if (File.Exists(AddressFile)) input.Text = File.ReadAllText(AddressFile);

            Uri address = null;
            install.Click += delegate
            {
                if (TryAddress(input.Text, out address))
                    form.DialogResult = DialogResult.OK;
                else
                    MessageBox.Show(form, "Informe o endereço HTTPS do site, sem parâmetros ou credenciais.", Name,
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
            };
            form.Controls.AddRange(new Control[] { label, input, install, cancel });
            form.AcceptButton = install;
            form.CancelButton = cancel;
            return form.ShowDialog() == DialogResult.OK ? address : null;
        }
    }

    private static void Install()
    {
        Uri address = AskAddress();
        if (address == null) return;
        FindEdge();

        Directory.CreateDirectory(InstallDir);
        string source = Assembly.GetExecutingAssembly().Location;
        if (!String.Equals(source, InstalledExe, StringComparison.OrdinalIgnoreCase))
            File.Copy(source, InstalledExe, true);
        File.WriteAllText(AddressFile, address.AbsoluteUri, new UTF8Encoding(false));
        CreateShortcut();
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", Name);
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

    private static string FindEdge()
    {
        foreach (Environment.SpecialFolder folder in new[] {
            Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles,
            Environment.SpecialFolder.LocalApplicationData })
        {
            string root = Environment.GetFolderPath(folder);
            if (root.Length == 0) continue;
            string candidate = Path.Combine(root, "Microsoft", "Edge", "Application", "msedge.exe");
            if (File.Exists(candidate)) return candidate;
        }
        throw new InvalidOperationException("O Microsoft Edge precisa estar instalado para abrir o 7x.");
    }

    private static string Quote(string value)
    {
        return "\"" + value + "\"";
    }

    private static void Launch()
    {
        Uri address;
        if (!File.Exists(AddressFile) || !TryAddress(File.ReadAllText(AddressFile), out address))
            throw new InvalidOperationException("Execute o instalador para configurar o endereço do 7x.");
        // Keep Edge's normal session and browser updates while opening a dedicated app window.
        Process.Start(new ProcessStartInfo(FindEdge(), "--app=" + Quote(address.AbsoluteUri))
        {
            UseShellExecute = false
        });
    }

    private static void Uninstall()
    {
        if (MessageBox.Show("Desinstalar o 7x Intelligence deste computador?", Name,
            MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;

        File.Delete(ShortcutPath);
        File.Delete(AddressFile);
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
