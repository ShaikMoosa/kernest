# Packs the portable version (issue 107): the program, its command line and the same
# bundled files the installer puts beside it, plus the portable.txt that keeps settings
# in the folder. Run after a release build of the app and the command line.
#   ./scripts/portable.ps1 -BuildDir target/release -Out Kernest_1.0.0_x64-portable.zip
param(
  [Parameter(Mandatory)] [string] $BuildDir,
  [Parameter(Mandatory)] [string] $Out,
  # The embeddable Python, when the build bundles it.
  [string] $Runtime
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$stage = Join-Path ([IO.Path]::GetTempPath()) "kernest-portable-$([Guid]::NewGuid())"
$app = Join-Path $stage 'Kernest'
New-Item -ItemType Directory -Force $app | Out-Null

foreach ($exe in 'kernest.exe', 'kernest-cli.exe') {
  Copy-Item (Join-Path $BuildDir $exe) $app
}

# The installer's resources, read from the same list so the two can't drift apart.
$config = Get-Content (Join-Path $root 'src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json
$resources = @{}
$config.bundle.resources.PSObject.Properties | ForEach-Object {
  $resources[(Join-Path $root "src-tauri/$($_.Name)")] = $_.Value
}
if ($Runtime) { $resources[(Resolve-Path $Runtime).Path] = 'python/runtime' }
foreach ($source in $resources.Keys) {
  $target = Join-Path $app $resources[$source]
  New-Item -ItemType Directory -Force (Split-Path $target -Parent) | Out-Null
  Copy-Item $source $target -Recurse
}
Get-ChildItem $app -Recurse -Directory -Filter '__pycache__' | Remove-Item -Recurse -Force

Copy-Item (Join-Path $root 'LICENSE') $app
Set-Content -Path (Join-Path $app 'portable.txt') -Encoding ascii -Value @'
This is the portable version of Kernest: run kernest.exe, nothing to install.

While this file is here, your settings, plug-ins, script modules and backups are kept
in the "data" folder beside it. Keep the folder somewhere you can write to (not
Program Files). To update, copy your "data" folder into the new version's folder.

Needs Windows 10 22H2 or later with Microsoft Edge WebView2 (built into Windows 11).
'@

if (Test-Path $Out) { Remove-Item $Out }
Compress-Archive -Path $app -DestinationPath $Out
Remove-Item $stage -Recurse -Force
Write-Output "Wrote $Out"
