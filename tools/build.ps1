$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dest = Join-Path $root 'desktop'
$exe = Join-Path $dest 'Yanyu.exe'
if (!(Test-Path $exe)) {
  $archive = Get-ChildItem "$env:LOCALAPPDATA/electron/Cache/*/electron-v43.4.0-win32-x64.zip" -ErrorAction SilentlyContinue |
    Where-Object { (Get-FileHash $_.FullName).Hash -eq 'EF0709CFA719739ACCE73DE6F9B684304BAF38C6454376638A70D34A7CECFFE0' } | Select-Object -First 1
  if ($archive) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($archive.FullName, $dest)
  } else {
    $dist = Join-Path $root 'node_modules/electron/dist'
    if (!(Test-Path "$dist/electron.exe")) { throw 'Run npm install before building.' }
    Copy-Item -LiteralPath $dist -Destination $dest -Recurse
  }
  Rename-Item -LiteralPath "$dest/electron.exe" -NewName 'Yanyu.exe'
}
$entry = Join-Path $dest 'resources/app'
New-Item -ItemType Directory -Path $entry -Force | Out-Null
Set-Content -LiteralPath "$entry/package.json" -Encoding ascii -Value '{"name":"yanyu-journey","main":"index.cjs","version":"0.1.0"}'
Set-Content -LiteralPath "$entry/index.cjs" -Encoding ascii -Value "require('../../../app/main.cjs')"
Write-Output $exe
