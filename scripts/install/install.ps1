<#
.SYNOPSIS
  Installs (or updates) Pix60 with Docker and opens it in your browser.

.EXAMPLE
  irm https://pix60.com/install.ps1 | iex
  .\install.ps1 -Port 8080 -Public
#>
param(
  [string]$Image = 'ghcr.io/shuvgenai/pix60:latest',  # one constant: the registry/image to pull
  [int]$Port = 80,
  [switch]$Public,   # reachable from other computers on your network. Set an admin password in Settings first.
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
$Home60 = Join-Path $HOME '.pix60'
$ComposeFile = Join-Path $Home60 'docker-compose.yml'

function Test-PortFree([int]$p) {
  try {
    $l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $p)
    $l.Start(); $l.Stop(); return $true
  } catch { return $false }
}

# Tries the preferred port, then 8080, then 3000.
function Get-FreePort([int]$Preferred = 80, [scriptblock]$IsFree = { param($p) Test-PortFree $p }) {
  foreach ($p in (@($Preferred, 8080, 3000) | Select-Object -Unique)) {
    if (& $IsFree $p) { return $p }
  }
  throw "Ports $Preferred, 8080 and 3000 are all in use. Close one of those programs, or run again with -Port <free port>."
}

function New-ComposeText([string]$Image, [int]$Port, [bool]$Public) {
  $bind = if ($Public) { '0.0.0.0' } else { '127.0.0.1' }
  # -Public: tell the app it is network-facing, so it locks itself until an admin password is set.
  # Default (127.0.0.1): tell the app it is local-only. Without PIX60_LOCAL_ONLY the app treats every request as public.
  $publicEnv = if ($Public) { "    environment:`n      PIX60_PUBLIC: `"1`"`n" } else { "    environment:`n      PIX60_LOCAL_ONLY: `"1`"`n" }
@"
services:
  pix60:
    image: $Image
    container_name: pix60
    ports:
      - "${bind}:${Port}:3000"
${publicEnv}    volumes:
      - pix60-data:/app/data
    shm_size: 1gb
    restart: unless-stopped
volumes:
  pix60-data:
"@
}

# Runs a native command silently and returns its exit code. Windows PowerShell 5.1 turns redirected
# native stderr into a terminating error under $ErrorActionPreference='Stop', so relax it locally.
function Invoke-Quiet([scriptblock]$Block) {
  $old = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & $Block 2>&1 | Out-Null } catch { } finally { $ErrorActionPreference = $old }
  return $LASTEXITCODE
}

function Get-AppUrl([int]$Port) {
  if ($Port -eq 80) { 'http://pix60.localhost' } else { "http://pix60.localhost:$Port" }
}

function Install-Pix60 {
  Write-Host 'Pix60 installer' -ForegroundColor Cyan

  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host 'Docker is not installed. Pix60 runs inside Docker so you do not have to install anything else.'
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      $a = Read-Host 'Install Docker Desktop now with winget? (y/n)'
      if ($a -eq 'y') {
        winget install -e --id Docker.DockerDesktop
        Write-Host 'Start Docker Desktop once, wait until it says it is running, then run this installer again.' -ForegroundColor Yellow
      }
    } else {
      Write-Host 'Install Docker Desktop from https://www.docker.com/products/docker-desktop/ then run this installer again.' -ForegroundColor Yellow
    }
    return
  }

  if ((Invoke-Quiet { docker info }) -ne 0) {
    Write-Host 'Docker is installed but not running. Start Docker Desktop, wait until it says it is running, then run this installer again.' -ForegroundColor Yellow
    return
  }

  New-Item -ItemType Directory -Force -Path $Home60 | Out-Null

  # 1) Download FIRST, so a failed download never takes a working Pix60 offline.
  $pullFile = Join-Path $Home60 'docker-compose.pull.yml'
  Set-Content -Path $pullFile -Value (New-ComposeText -Image $Image -Port $Port -Public $Public.IsPresent) -Encoding UTF8
  $haveLocal = (Invoke-Quiet { docker image inspect $Image }) -eq 0
  if (-not $haveLocal -or $Image -like '*/*') {
    Write-Host "Downloading $Image (first time takes a few minutes)..."
    docker compose -f $pullFile pull
    if ($LASTEXITCODE -ne 0) { Remove-Item $pullFile -ErrorAction SilentlyContinue; throw "Could not download $Image. Pix60 was left as it was. Check your internet connection." }
  }

  # 2) Only now stop the old copy (on an update it owns the port), pick a port, and start the new one.
  if (Test-Path $ComposeFile) { Invoke-Quiet { docker compose -f $ComposeFile down } | Out-Null }
  $usePort = Get-FreePort -Preferred $Port
  if ($usePort -ne $Port) { Write-Host "Port $Port is busy, using $usePort instead." -ForegroundColor Yellow }
  Set-Content -Path $ComposeFile -Value (New-ComposeText -Image $Image -Port $usePort -Public $Public.IsPresent) -Encoding UTF8
  Remove-Item $pullFile -ErrorAction SilentlyContinue
  docker compose -f $ComposeFile up -d
  if ($LASTEXITCODE -ne 0) { throw 'Docker could not start Pix60. Run: docker compose -f ~/.pix60/docker-compose.yml logs' }

  Write-Host 'Starting Pix60...' -NoNewline
  $ok = $false
  for ($i = 0; $i -lt 60; $i++) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$usePort/api/health" -TimeoutSec 2
      if ($r.StatusCode -eq 200) { $ok = $true; break }
    } catch { }
    Write-Host '.' -NoNewline
    Start-Sleep -Seconds 1.5
  }
  Write-Host ''
  if (-not $ok) { throw 'Pix60 did not start in time. See: docker compose -f ~/.pix60/docker-compose.yml logs' }

  $url = Get-AppUrl $usePort
  Write-Host "Pix60 is running: $url" -ForegroundColor Green
  Write-Host 'Next: open Settings and paste your API keys.'
  if ($Public) {
    Write-Host 'WARNING: Pix60 is reachable from your network. Open Settings and set an admin password now.' -ForegroundColor Yellow
  }
  if (-not $NoOpen) { Start-Process "$url/dashboard/settings" }
}

# Dot-sourcing (used by the tests) loads the functions without installing.
if ($MyInvocation.InvocationName -ne '.') { Install-Pix60 }
