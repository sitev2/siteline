# SITELINE game server runner for Windows. start.bat starts this; see README.txt ("AUTOMATIC UPDATES").
#
# What it does:
#   1. At start, and then every 30 minutes, it asks GitHub whether the main branch of
#      https://github.com/sitev2/siteline has something newer than the files on this PC.
#   2. If so, it downloads that version (a ZIP, no Git needed) while the server keeps running,
#      then WAITS until no rooms / players are on the server, stops the server, copies the new
#      files over the old ones and exits. start.bat then starts everything again with the new files.
#   3. It runs the game server (node server.mjs) in this window and exits when it stops, so
#      start.bat can start it again after a crash.
#
# It only ever downloads the main branch of sitev2/siteline: the address is written below on purpose
# and there is no setting to change it.
#
# Optional switches (all of them can stay as they are):
#   - a file called  auto-update-off.txt  in this folder switches automatic updates off
#   - environment variable UPDATE_CHECK_SECONDS (default 1800) = how often to check
#   - environment variable PORT (default 8787) = the server's port (also used to ask whether anybody is playing)
#
# Works in the Windows PowerShell 5.1 that comes with Windows 10 / 11 (and in PowerShell 7).

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'      # (the progress bar makes downloads very slow in PowerShell 5.1)
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$Repo   = 'sitev2/siteline'      # <- the only place updates come from
$Branch = 'main'                 # <- and the only branch
$Server = $PSScriptRoot                         # ...\siteline\server
$Root   = Split-Path -Parent $Server            # ...\siteline
$Port   = if ($env:PORT) { $env:PORT } else { '8787' }
$CheckEvery = 1800
if ($env:UPDATE_CHECK_SECONDS -match '^\d+$' -and [int]$env:UPDATE_CHECK_SECONDS -ge 60) { $CheckEvery = [int]$env:UPDATE_CHECK_SECONDS }
$Stamp   = Join-Path $Server 'installed-version.txt'    # the commit that is installed
$LogFile = Join-Path $Server 'update.log'
$Stage   = Join-Path $Server '_update'                  # where a new version is unpacked before it is installed
$OffFile = Join-Path $Server 'auto-update-off.txt'

function Log([string]$msg) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Write-Host $line
  try {
    Add-Content -LiteralPath $LogFile -Value $line
    if ((Get-Item -LiteralPath $LogFile).Length -gt 200KB) {            # keep the log small
      Set-Content -LiteralPath $LogFile -Value (Get-Content -LiteralPath $LogFile -Tail 500)
    }
  } catch { }
}

function Updates-On { -not (Test-Path -LiteralPath $OffFile) }

function Get-InstalledSha {
  if (Test-Path -LiteralPath $Stamp) { return ([string](Get-Content -LiteralPath $Stamp -Raw)).Trim() }
  return ''
}

# The newest commit on main (GitHub's "sha" answer: just the 40-character id).
function Get-LatestSha {
  $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 30 -Uri "https://api.github.com/repos/$Repo/commits/$Branch" `
        -Headers @{ Accept = 'application/vnd.github.sha'; 'User-Agent' = 'siteline-server-updater' }
  $text = $r.Content
  if ($text -is [byte[]]) { $text = [Text.Encoding]::ASCII.GetString($text) }
  $sha = ([string]$text).Trim()
  if ($sha -notmatch '^[0-9a-f]{40}$') { throw "GitHub gave an unexpected answer ($sha)" }
  return $sha
}

# Download that exact commit of main and unpack it into $Stage; returns the folder that holds the game files.
function Get-Update([string]$sha) {
  if (Test-Path -LiteralPath $Stage) { Remove-Item -LiteralPath $Stage -Recurse -Force }
  New-Item -ItemType Directory -Path $Stage | Out-Null
  $zip = Join-Path $Stage 'update.zip'
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 300 -Uri "https://codeload.github.com/$Repo/zip/$sha" -OutFile $zip
  $files = Join-Path $Stage 'files'
  Expand-Archive -LiteralPath $zip -DestinationPath $files -Force
  $dirs = @(Get-ChildItem -LiteralPath $files -Directory)
  if ($dirs.Count -ne 1) { throw 'the download did not look right (no single game folder)' }
  $dir = $dirs[0].FullName
  foreach ($must in 'index.html', 'server.js', 'config.js', 'server/server.mjs', 'server/package.json', 'server/windows-run.ps1', 'server/start.bat') {
    if (-not (Test-Path -LiteralPath (Join-Path $dir $must))) { throw "the download is missing $must, so it was not installed" }
  }
  return $dir
}

# Copy the new files over the old ones. Nothing is deleted, and node_modules / the stamp / the log are left alone.
function Install-Update([string]$dir, [string]$sha) {
  $base = $dir.TrimEnd('\', '/')
  $n = 0
  foreach ($f in Get-ChildItem -LiteralPath $dir -Recurse -File -Force) {
    $rel = $f.FullName.Substring($base.Length).TrimStart('\', '/')
    if ($rel -match '(^|[\\/])(node_modules|\.git)([\\/]|$)') { continue }
    $dest = Join-Path $Root $rel
    $destDir = Split-Path -Parent $dest
    if (-not (Test-Path -LiteralPath $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
    Copy-Item -LiteralPath $f.FullName -Destination $dest -Force
    $n++
  }
  # the library list may have changed
  Push-Location $Server
  try {
    & cmd.exe /c 'npm install --omit=dev --no-audit --no-fund --loglevel=error' | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'installing the server library (npm install) failed' }
  } finally { Pop-Location }
  Set-Content -LiteralPath $Stamp -Value $sha          # last: a half-finished install is tried again
  Remove-Item -LiteralPath $Stage -Recurse -Force -ErrorAction SilentlyContinue
  Log "installed version $($sha.Substring(0, 7)) ($n files)"
}

# What the server's status page says: rooms and players, or $null when it doesn't answer.
function Get-Status {
  try {
    $t = [string](Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 -Uri "http://127.0.0.1:$Port").Content
    if ($t -match 'Players online:\s*(\d+)') {
      $players = [int]$Matches[1]
      $rooms = 0
      if ($t -match 'Rooms:\s*(\d+)') { $rooms = [int]$Matches[1] }
      return @{ rooms = $rooms; players = $players }
    }
  } catch { }
  return $null
}

function Is-Idle($s) { return ($null -ne $s) -and ($s.rooms -eq 0) -and ($s.players -eq 0) }

# Returns once no room is in use (checked twice, a few seconds apart), or the server has stopped, or it has not answered for 2 minutes.
function Wait-Idle($proc) {
  $silent = 0; $lastNote = Get-Date; $since = 999
  while (-not $proc.HasExited) {
    if ($since -ge 30) {
      $since = 0
      $s = Get-Status
      if ($null -eq $s) {
        $silent++
        if ($silent -ge 4) { Log 'the server is not answering: updating anyway'; return }
      } else {
        $silent = 0
        if (Is-Idle $s) {
          Start-Sleep -Seconds 5
          if (Is-Idle (Get-Status)) { return }
        }
      }
      if (((Get-Date) - $lastNote).TotalMinutes -ge 10) {
        Log 'still waiting for the last game to finish before updating'
        $lastNote = Get-Date
      }
    }
    Start-Sleep -Seconds 5
    $since += 5
  }
}

# ------------------------------------------------------------------ at start
if (-not (Updates-On)) {
  Log 'automatic updates are switched off (auto-update-off.txt exists)'
} else {
  try {
    $latest = Get-LatestSha
    if ($latest -ne (Get-InstalledSha)) {
      Log "downloading the newest game files (version $($latest.Substring(0, 7)))"
      $dir = Get-Update $latest
      Install-Update $dir $latest
      Log 'updated: restarting with the new files'
      exit 0                                                  # start.bat starts this again, now with the new files
    }
    Log "the game files are up to date (version $($latest.Substring(0, 7)))"
  } catch {
    Log "couldn't check for updates (offline?): using the game files already here. $($_.Exception.Message)"
  }
}

# ------------------------------------------------------------------ run the server
$node = (Get-Command node -ErrorAction Stop).Source
$proc = Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $Server -NoNewWindow -PassThru
$nextCheck = (Get-Date).AddSeconds($CheckEvery)

while (-not $proc.HasExited) {
  Start-Sleep -Seconds 2
  if ((Get-Date) -lt $nextCheck) { continue }
  $nextCheck = (Get-Date).AddSeconds($CheckEvery)
  if (-not (Updates-On)) { continue }
  try {
    $latest = Get-LatestSha
    if ($latest -eq (Get-InstalledSha)) { continue }
    Log "update found (version $($latest.Substring(0, 7))): downloading it"
    $dir = Get-Update $latest
    Log 'downloaded: it will be installed when nobody is playing'
    Wait-Idle $proc
    if (-not $proc.HasExited) {
      Log 'nobody is playing: stopping the server to update'
      Stop-Process -Id $proc.Id -Force
      $proc.WaitForExit(15000) | Out-Null
    }
    Install-Update $dir $latest
    Log 'updated: restarting with the new files'
    exit 0
  } catch {
    Log "update didn't work this time, will try again later: $($_.Exception.Message)"
    if ($proc.HasExited) { break }
  }
}

Log 'the game server stopped'
exit 0
