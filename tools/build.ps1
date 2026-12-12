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
$project = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$entry = Join-Path $dest 'resources/app'
New-Item -ItemType Directory -Path $entry -Force | Out-Null
$manifest = [ordered]@{name=$project.name; main='index.cjs'; version=$project.version}
Set-Content -LiteralPath "$entry/package.json" -Encoding ascii -Value ($manifest | ConvertTo-Json -Compress)
Set-Content -LiteralPath "$entry/index.cjs" -Encoding ascii -Value "require('../../../app/main.cjs')"

# Keep the shortcut in the project. Rebuilding after a move refreshes all
# absolute paths without touching the user's desktop or Start menu.
$icon = Join-Path $dest 'Yanyu.ico'
& (Join-Path $PSScriptRoot 'build-icon.ps1') -IconPath $icon
$link = Join-Path $root ($project.productName + '.lnk')
$shell = New-Object -ComObject WScript.Shell
$shortcut = $null
try {
  $shortcut = $shell.CreateShortcut($link)
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $root
  $shortcut.IconLocation = "$icon,0"
  $shortcut.Description = $project.productName
  $shortcut.Save()
} finally {
  if ($shortcut) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($shortcut) }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($shell)
}
Write-Output $exe
Write-Output $link
