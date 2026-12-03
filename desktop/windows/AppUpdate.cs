using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

internal sealed class AppUpdate
{
    internal static readonly Version Current = new Version("1.1.10");
    private static readonly Uri Feed = new Uri("https://7x.70-34-199-35.sslip.io/windows/update/");
    private const string Modulus = "B6575709334F82C4349B876757FF120FDC24F2EBE1E315762F329CCBF7CED4DA94AC8A4A93A085E6E6122AAA2A95C458518782329070E1E4DAAD745C05B1B1613CBA0265D742421DFEA8F9E7E5283CFCAF7F020286AB54C122181EE512FF6A3F1274CD2381780F977D640B0AA45D566195907BB62F12C61D912DD5DD08DD7998B845C6C218B0B009AA57C27B8B3D9FC6C42233E38E1768ADA28DA8A42934FD005FD629923888F909EA09898FE2FDF169FF3E52A8375319582F65A759F2E7A44512A95E7212D8B5B7525D64F67149EBD6AA06A3373125B303EACAF92999F203959C597226DA0CE9343EACEA954078D04EE797E76F5039F46E1B8A7F213E399E4BAFEC57D035E8E096A8EC334AF430AFF261E34EDFC6EBFDFAA9030E4C4F587D7DB46801840CCF416FFE5521CB129DF3F88D186F88675E8B1DA0744A147DA8719684692A7E771A60AD9E18EE11FCC9FEA5ACF72978B047572768E099EA3247B603111BF1B608DB6181E3F0EC6B3DFDB714EB967F02D94B0BCFCF5ABB22C1FACFC3";
    private static readonly string Staging = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"7x Intelligence","Updates");
    private const long MaxBytes = 24 * 1024 * 1024;
    private readonly string document;
    private readonly string file, hash;
    private readonly long bytes;
    internal readonly Version Version;

    private AppUpdate(string document, Version version, string file, string hash, long bytes)
    { this.document=document; Version=version; this.file=file; this.hash=hash; this.bytes=bytes; }

    private sealed class Envelope
    {
        public string payload { get; set; }
        public string signature { get; set; }
    }

    internal static AppUpdate Verify(string document)
    {
        if (document.Length > 4096) throw new InvalidDataException("Manifesto de atualização inválido.");
        var envelope=new JavaScriptSerializer().Deserialize<Envelope>(document);
        byte[] payload=Convert.FromBase64String(envelope.payload);
        byte[] signature=Convert.FromBase64String(envelope.signature);
        byte[] modulus=new byte[Modulus.Length/2];
        for (int i=0;i<modulus.Length;i++) modulus[i]=Byte.Parse(Modulus.Substring(i*2,2),NumberStyles.HexNumber,CultureInfo.InvariantCulture);
        using (RSA rsa=RSA.Create())
        {
            rsa.ImportParameters(new RSAParameters { Modulus=modulus, Exponent=new byte[] { 1,0,1 } });
            if (!rsa.VerifyData(payload,signature,HashAlgorithmName.SHA256,RSASignaturePadding.Pkcs1))
                throw new InvalidDataException("A assinatura da atualização é inválida.");
        }
        string[] parts=Encoding.UTF8.GetString(payload).TrimEnd('\n').Split('\n');
        Version version;
        long bytes;
        if (parts.Length!=5 || parts[0]!="7x-release-v1" || !System.Version.TryParse(parts[1],out version) ||
            version.ToString(3)!=parts[1] || parts[2]!="7x-"+parts[1]+".exe" || !Regex.IsMatch(parts[3],"^[a-f0-9]{64}$") ||
            !Int64.TryParse(parts[4],NumberStyles.None,CultureInfo.InvariantCulture,out bytes) || bytes<=0 || bytes>MaxBytes)
            throw new InvalidDataException("Dados da atualização inválidos.");
        return new AppUpdate(document,version,parts[2],parts[3],bytes);
    }

    private static HttpClient Http()
    {
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        return new HttpClient(new HttpClientHandler { AllowAutoRedirect=false }) { Timeout=TimeSpan.FromSeconds(25) };
    }

    internal static async Task<AppUpdate> Check()
    {
        using (HttpClient http=Http())
        {
            http.DefaultRequestHeaders.CacheControl = new System.Net.Http.Headers.CacheControlHeaderValue { NoCache = true };
            AppUpdate latest=Verify(await http.GetStringAsync(new Uri(Feed,"manifest.json")));
            return latest.Version>Current ? latest : null;
        }
    }

    private bool Matches(string path)
    {
        using (var stream=File.OpenRead(path))
        using (SHA256 sha=SHA256.Create())
            return stream.Length==bytes && BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant()==hash;
    }

    internal async Task Launch()
    {
        string stage=Path.Combine(Staging,Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        string package=Path.Combine(stage,file);
        try
        {
            using (HttpClient http=Http())
            using (var response=await http.GetAsync(new Uri(Feed,file),HttpCompletionOption.ResponseHeadersRead))
            {
                response.EnsureSuccessStatusCode();
                using (Stream input=await response.Content.ReadAsStreamAsync())
                using (Stream output=File.Create(package))
                using (var timeout=new System.Threading.CancellationTokenSource(TimeSpan.FromSeconds(35)))
                {
                    byte[] buffer=new byte[32768];
                    int count;
                    long downloaded=0;
                    while ((count=await input.ReadAsync(buffer,0,buffer.Length,timeout.Token))!=0)
                    {
                        downloaded+=count;
                        if (downloaded>bytes) throw new InvalidDataException("O tamanho do pacote mudou durante o download.");
                        await output.WriteAsync(buffer,0,count,timeout.Token);
                    }
                }
            }
            if (!Matches(package)) throw new InvalidDataException("O pacote baixado falhou na verificação.");
            File.WriteAllText(Path.Combine(stage,"manifest.json"),document);
            Process.Start(new ProcessStartInfo(package,"--apply-update "+Process.GetCurrentProcess().Id) { UseShellExecute=false });
        }
        catch
        {
            if (File.Exists(package)) File.Delete(package);
            throw;
        }
    }

    internal static void Apply(int previousPid,string installedExe)
    {
        string ownPath=Assembly.GetExecutingAssembly().Location;
        string stage=Path.GetDirectoryName(ownPath);
        if (!String.Equals(Path.GetDirectoryName(stage),Staging,StringComparison.OrdinalIgnoreCase) ||
            !Regex.IsMatch(Path.GetFileName(stage),"^[0-9a-f]{32}$"))
            throw new InvalidOperationException("Diretório de atualização inválido.");
        AppUpdate update=Verify(File.ReadAllText(Path.Combine(stage,"manifest.json")));
        if (update.Version!=Current || Path.GetFileName(ownPath)!=update.file || !update.Matches(ownPath))
            throw new InvalidDataException("O instalador da atualização não corresponde ao manifesto.");
        try
        {
            using (Process current=Process.GetProcessById(previousPid))
                if (!current.WaitForExit(18000)) throw new IOException("Feche a versão antiga do 7x e tente de novo.");
        }
        catch (ArgumentException) { }
        string newPath=installedExe+".new",backup=installedExe+".previous";
        using (FileStream updateLock=File.Open(installedExe+".update-lock",FileMode.OpenOrCreate,FileAccess.Write,FileShare.None))
        {
            try
            {
                File.Copy(ownPath,newPath,true);
                if (!update.Matches(newPath)) throw new InvalidDataException("O arquivo copiado falhou na verificação.");
                File.Replace(newPath,installedExe,backup,true);
                try { Process.Start(new ProcessStartInfo(installedExe,"--launch") { UseShellExecute=false }); }
                catch
                {
                    File.Replace(backup,installedExe,null,true);
                    throw;
                }
            }
            finally { if (File.Exists(newPath)) File.Delete(newPath); }
        }
    }
}
