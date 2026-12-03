param(
    [string]$OutputPath = (Join-Path $PSScriptRoot '7x-Intelligence-Setup.exe')
)

$ErrorActionPreference = 'Stop'
$compiler = Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) {
    throw 'Execute no Windows PowerShell 5.1, com o .NET Framework 4.x.'
}
$sourcePath = Join-Path $PSScriptRoot 'Setup.cs'
& $compiler /nologo /target:winexe /platform:anycpu /optimize+ /warnaserror+ /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/out:$OutputPath" $sourcePath
if ($LASTEXITCODE -ne 0) {
    throw "A compilação falhou com o código $LASTEXITCODE."
}
