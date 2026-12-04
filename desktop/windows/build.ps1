param(
    [string]$OutputPath = (Join-Path $PSScriptRoot '7x Intelligence.exe'),
    [string]$IconPath = (Join-Path $PSScriptRoot '7x-red.ico'),
    [string]$WebViewSdk = (Join-Path $PSScriptRoot '.build-webview2')
)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    throw 'Execute no Windows PowerShell 5.1, com o .NET Framework 4.x.'
}

$sdkVersion = '1.0.2792.45'
$core = Join-Path $WebViewSdk 'lib/net462/Microsoft.Web.WebView2.Core.dll'
$winForms = Join-Path $WebViewSdk 'lib/net462/Microsoft.Web.WebView2.WinForms.dll'
if (-not (Test-Path -LiteralPath $core) -or -not (Test-Path -LiteralPath $winForms)) {
    New-Item -ItemType Directory -Path $WebViewSdk -Force | Out-Null
    $archive = Join-Path $WebViewSdk 'sdk.zip'
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg" -OutFile $archive
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '02FFD77440C09B5FF60F5F06DEFDC3FB07FB5630077C7CF6115BF6BE793F91E3') {
        throw 'O pacote do WebView2 não corresponde à versão esperada.'
    }
    Expand-Archive -LiteralPath $archive -DestinationPath $WebViewSdk -Force
}
$assets = @("/resource:$core,SevenX.WebView.Core.dll", "/resource:$winForms,SevenX.WebView.WinForms.dll")
foreach ($architecture in @('x64', 'x86', 'arm64')) {
    $loader = Join-Path $WebViewSdk "runtimes/win-$architecture/native/WebView2Loader.dll"
    $assets += "/resource:$loader,SevenX.WebView.Loader.$architecture.dll"
}
$references = @("/reference:$core", "/reference:$winForms", '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
    '/reference:System.Net.Http.dll', '/reference:System.Web.Extensions.dll', '/reference:System.Security.dll')
$sources = @('Setup.cs', 'AppUpdate.cs', 'NativeClient.cs', 'SevenXWindow.cs', 'LiveBoard.cs', 'MatchRoom.cs', 'Pages.cs', 'RememberedSignIn.cs', 'BotViews.cs', 'BotLab.cs', 'BotPredict.cs', 'SiteFonts.cs') | ForEach-Object { Join-Path $PSScriptRoot $_ }
$loginArt = Join-Path $PSScriptRoot 'login-operator.jpg'
$brandMark = Join-Path $PSScriptRoot 'brand-mark-red.png'
& $compiler /nologo /target:winexe /platform:anycpu /optimize+ /warnaserror+ /codepage:65001 @references @assets "/win32icon:$IconPath" "/resource:$brandMark,SevenX.Brand.png" "/resource:$loginArt,SevenX.LoginArt.jpg" "/resource:$(Join-Path $PSScriptRoot 'fonts\IBMPlexSans-Regular.ttf'),SevenX.Font.Sans.ttf" "/resource:$(Join-Path $PSScriptRoot 'fonts\IBMPlexSans-SemiBold.ttf'),SevenX.Font.SansStrong.ttf" "/resource:$(Join-Path $PSScriptRoot 'fonts\JetBrainsMono-Medium.ttf'),SevenX.Font.Mono.ttf" "/out:$OutputPath" @sources
if ($LASTEXITCODE -ne 0) {
    throw "A compilação falhou com o código $LASTEXITCODE."
}
