#requires -Version 7.2
# Run with pwsh. A scene returns one SCREEN=<JPEG base64> line, never an image file.
[CmdletBinding()]
param(
  [ValidateSet('smoke','home','preview','grid','edit','route','tune','new','log','photo','live','basics','recognized','family','mixed','shop','escort','vitals','hunt','puppet','travel','formations','trial','tea','dungeons','weekly')]
  [string]$Scene = 'smoke',
  [ValidateRange(1030, 3840)][int]$Width = 1280,
  [ValidateRange(685, 2160)][int]$Height = 832,
  [switch]$Cleanup,
  [switch]$Apply
)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $project 'desktop\Yanyu.exe'
$base = 'D:\Codex\temp\yanyu'
$task = Join-Path $base 'check-desktop-v1'
$marker = Join-Path $task '.desktop-check-owner'
$profile = Join-Path $task 'browser'
$owner = $PSCommandPath

function Assert-CheckPath([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force
  if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
      (Resolve-Path -LiteralPath $Path).ProviderPath -ne $Path) {
    throw "Unsafe check directory: $Path"
  }
}
function Get-CheckFiles([string]$Directory) {
  foreach ($entry in Get-ChildItem -LiteralPath $Directory -Force) {
    if (($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        !$entry.FullName.StartsWith($task + '\', [StringComparison]::OrdinalIgnoreCase)) {
      throw "Unexpected path in check directory: $($entry.FullName)"
    }
    if ($entry.PSIsContainer) { Get-CheckFiles $entry.FullName } else { $entry }
  }
}
function Clear-DesktopCheck([switch]$Current) {
  foreach ($dir in @('D:\Codex', 'D:\Codex\temp', $base, $task)) { Assert-CheckPath $dir }
  if ((Split-Path -Parent $task) -ne $base -or (Split-Path -Leaf $task) -ne 'check-desktop-v1') {
    throw "Unexpected check target: $task"
  }
  $files = @(Get-CheckFiles $task)
  $record = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
  if ($record.owner -ne $owner -or $record.directory -ne $task -or
      $record.created -ne (Get-Item -LiteralPath $task).CreationTimeUtc.Ticks) {
    throw "Check directory ownership changed: $task"
  }
  $parent = Get-Process -Id $record.pid -ErrorAction SilentlyContinue
  if (!$Current -and $parent -and $parent.StartTime.ToUniversalTime().Ticks -eq $record.started) {
    throw "Another desktop check is running: $task"
  }
  if ($Current -and ($record.pid -ne $PID -or $record.token -ne $token)) {
    throw "Check token changed: $task"
  }
  foreach ($child in Get-Process -Name Yanyu -ErrorAction SilentlyContinue) {
    if ($child.CommandLine -like "*--user-data-dir=$profile*") {
      throw "Check process $($child.Id) still owns $profile"
    }
  }
  $bytes = ($files | Measure-Object Length -Sum).Sum
  if ($bytes -gt 2GB) { Write-Warning "Desktop check exceeded 2 GiB ($bytes bytes). Reclaim before running again." }
  if ($Cleanup -and !$Apply) {
    $files | Select-Object FullName,Length
    Write-Output "Expired check directory: $task ($bytes bytes). Use -Cleanup -Apply to remove."
    return
  }
  if (!$Cleanup -and $record.manual) {
    throw "Cleanup previously failed. Preview with pwsh -File tools/check-desktop.ps1 -Cleanup"
  }
  foreach ($file in $files) {
    $stream = [IO.File]::Open($file.FullName, 'Open', 'Read', 'None')
    $stream.Dispose()
  }
  # Mark as requiring manual inspection if cleanup is interrupted or rejected.
  $record.manual = $true
  [IO.File]::WriteAllText($marker, ($record | ConvertTo-Json -Compress))
  Remove-Item -LiteralPath $task -Recurse -Force
  if (Test-Path -LiteralPath $task) { throw "Check directory still present: $task" }
}

if ($Apply -and !$Cleanup) { throw '-Apply requires -Cleanup.' }
foreach ($dir in @('D:\Codex', 'D:\Codex\temp', $base)) {
  if (Test-Path -LiteralPath $dir) { Assert-CheckPath $dir }
}
if (Test-Path -LiteralPath $task) { Clear-DesktopCheck }
if ($Cleanup) { return }
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw "Missing desktop build: $exe" }
if ((Get-PSDrive -Name D).Free -lt 10GB) { throw 'Less than 10 GiB free on D:.' }
$token = [guid]::NewGuid().ToString('N')
$process = [Diagnostics.Process]::new()
$launched = $false
$created = $false
try {
  if (!(Test-Path -LiteralPath $base)) { New-Item -ItemType Directory -Path $base | Out-Null }
  Assert-CheckPath $base
  $folder = New-Item -ItemType Directory -Path $task
  $created = $true
  $record = @{
    owner = $owner; directory = $task; token = $token; created = $folder.CreationTimeUtc.Ticks
    pid = $PID; started = (Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks; manual = $false
  }
  [IO.File]::WriteAllText($marker, ($record | ConvertTo-Json -Compress))
  $info = $process.StartInfo
  $info.FileName = $exe
  $info.WorkingDirectory = $project
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.WindowStyle = 'Hidden'
  $info.RedirectStandardOutput = $info.RedirectStandardError = $true
  $info.StandardOutputEncoding = $info.StandardErrorEncoding = [Text.Encoding]::UTF8
  $info.ArgumentList.Add("--user-data-dir=$profile")
  $info.ArgumentList.Add('--force-device-scale-factor=1')
  foreach ($name in @('TEMP','TMP','TMPDIR','GOTMPDIR','APPDATA','LOCALAPPDATA','YANYU_OFFLINE_DIR')) {
    $info.Environment[$name] = $task
  }
  $info.Environment['YANYU_OFFLINE'] = '1'
  $info.Environment['YANYU_SCENE'] = $Scene.ToLowerInvariant()
  $info.Environment['YANYU_WIDTH'] = [string]$Width
  $info.Environment['YANYU_HEIGHT'] = [string]$Height
  $info.Environment['YANYU_CAPTURE'] = '0'
  $launched = $process.Start()
  if (!$launched) { throw 'Could not start offline check.' }
  $out = $process.StandardOutput.ReadToEndAsync()
  $err = $process.StandardError.ReadToEndAsync()
  if (!$process.WaitForExit(60000)) { throw 'Desktop check timed out.' }
  if (!$out.Wait(5000) -or !$err.Wait(5000)) { throw 'Desktop check streams are still in use.' }
  $pattern = if ($Scene -eq 'smoke') { '^PASS desktop$' } else { '^SCREEN=[a-zA-Z0-9+/]+=*$' }
  $lines = @($out.Result -split '\r?\n' | Where-Object { $_ -match $pattern })
  if ($process.ExitCode -ne 0 -or $lines.Count -ne 1) {
    throw "Desktop check failed ($($process.ExitCode)): $($err.Result)"
  }
} finally {
  try {
    if ($launched -and !$process.HasExited) {
      $process.Kill($true)
      if (!$process.WaitForExit(10000)) { throw "Offline process did not exit: $($process.Id)" }
    }
  } finally {
    $process.Dispose()
    if ($created) { Clear-DesktopCheck -Current }
  }
}
Write-Output $lines[0]
