param(
    [string]$OutputPath = (Join-Path $PSScriptRoot '7x-Intelligence-Windows.exe'),
    [string]$IconPath = (Join-Path $PSScriptRoot '..\..\public\favicon.ico')
)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    throw 'Execute no Windows PowerShell 5.1, com o .NET Framework 4.x.'
}

$references = @('/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
    '/reference:System.Net.Http.dll', '/reference:System.Web.Extensions.dll')
$sources = @('Setup.cs', 'NativeClient.cs', 'Pages.cs') | ForEach-Object { Join-Path $PSScriptRoot $_ }
& $compiler /nologo /target:winexe /platform:anycpu /optimize+ /warnaserror+ /codepage:65001 @references "/win32icon:$IconPath" "/out:$OutputPath" @sources
if ($LASTEXITCODE -ne 0) {
    throw "A compilação falhou com o código $LASTEXITCODE."
}
