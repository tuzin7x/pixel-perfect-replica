param(
    [string]$OutputPath = (Join-Path $PSScriptRoot '7x Intelligence.exe'),
    [string]$IconPath = (Join-Path $PSScriptRoot '7x-purple.ico')
)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    throw 'Execute no Windows PowerShell 5.1, com o .NET Framework 4.x.'
}

$references = @('/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
    '/reference:System.Net.Http.dll', '/reference:System.Web.Extensions.dll', '/reference:System.Security.dll')
$sources = @('Setup.cs', 'NativeClient.cs', 'SevenXWindow.cs', 'LiveBoard.cs', 'Pages.cs', 'RememberedSignIn.cs') | ForEach-Object { Join-Path $PSScriptRoot $_ }
$loginArt = Join-Path $PSScriptRoot 'login-art.jpg'
$brandMark = Join-Path $PSScriptRoot 'brand-mark.png'
& $compiler /nologo /target:winexe /platform:anycpu /optimize+ /warnaserror+ /codepage:65001 @references "/win32icon:$IconPath" "/resource:$brandMark,SevenX.Brand.png" "/resource:$loginArt,SevenX.LoginArt.jpg" "/out:$OutputPath" @sources
if ($LASTEXITCODE -ne 0) {
    throw "A compilação falhou com o código $LASTEXITCODE."
}
