param(
  [string]$Compiler = 'g++',
  [string]$Output = (Join-Path $PSScriptRoot 'deuterium-overlay.exe')
)
$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'overlay.cpp'
$capture = Join-Path $PSScriptRoot 'capture.cpp'
if (-not (Test-Path -LiteralPath $source)) { throw "Missing $source" }
if (-not (Test-Path -LiteralPath $capture)) { throw "Missing $capture" }
$compilerArgs = @(
  '-std=c++17', '-O2', '-Wall', '-Wextra', '-Wno-cast-function-type',
  '-municode', '-mwindows', '-static',
  $source, $capture, '-o', $Output,
  '-lgdiplus', '-lgdi32', '-luser32', '-lole32', '-lshell32'
)
& $Compiler @compilerArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Output $Output
