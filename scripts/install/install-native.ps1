<#
.SYNOPSIS
  Installs (or updates) Pix60 WITHOUT Docker: downloads it, builds it, adds the pix60 command, starts it.

.EXAMPLE
  irm https://pix60.com/install-native.ps1 | iex
  .\install-native.ps1 -Dir D:\Apps\Pix60 -Port 3001 -NoStart
#>
param(
  [string]$Repo = 'shuvgenai/pix60',            # one constant: where releases come from
  [string]$Ref = 'main',                        # branch or tag, e.g. v0.1.0
  [string]$Dir = (Join-Path $HOME 'Pix60'),     # where Pix60 is installed
  [string]$Source,                              # use this local .tar.gz instead of downloading (tests, offline)
  [int]$Port = 3000,
  [switch]$NoInstall,                           # only download + unpack
  [switch]$NoStart
)

$ErrorActionPreference = 'Stop'

# Folders that belong to the USER, never overwritten or deleted on an update.
$Keep = @('data', 'node_modules', '.next')

function Test-NodeVersionOk([string]$Version) {
  if ($Version -notmatch '^v?(\d+)\.') { return $false }
  return [int]$Matches[1] -ge 22
}

function Get-TarballUrl([string]$Repo, [string]$Ref) { "https://codeload.github.com/$Repo/tar.gz/$Ref" }

# Windows' own tar.exe, not whichever `tar` is first on PATH: Git for Windows ships a GNU tar that reads
# "C:\..." as a remote host ("Cannot connect to C:") and fails.
function Get-TarExe {
  $sys = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (Test-Path $sys) { return $sys }
  return 'tar'
}

# Unpacks a GitHub source tarball into $Dir. Code is replaced (stale files removed); $Keep folders are untouched.
function Expand-Release([string]$Tarball, [string]$Dir) {
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("pix60-unpack-" + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try {
    & (Get-TarExe) -xzf $Tarball -C $tmp
    if ($LASTEXITCODE -ne 0) { throw "Could not unpack $Tarball." }
    $top = Get-ChildItem $tmp -Directory | Select-Object -First 1
    if (-not $top) { throw 'The download did not contain a Pix60 folder.' }

    New-Item -ItemType Directory -Force -Path $Dir | Out-Null
    Get-ChildItem $Dir -Force | Where-Object { $Keep -notcontains $_.Name } | Remove-Item -Recurse -Force
    Get-ChildItem $top.FullName -Force | Where-Object { $Keep -notcontains $_.Name } |
      Copy-Item -Destination $Dir -Recurse -Force
  } finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

function Install-Native {
  Write-Host 'Pix60 installer (no Docker)' -ForegroundColor Cyan

  $nodeV = $null
  if (Get-Command node -ErrorAction SilentlyContinue) { $nodeV = (node -v) }
  if (-not (Test-NodeVersionOk $nodeV)) {
    Write-Host "Pix60 needs Node.js 22 or newer ($(if ($nodeV) { "you have $nodeV" } else { 'it is not installed' }))."
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      $a = Read-Host 'Install the current Node.js LTS now with winget? (y/n)'
      if ($a -eq 'y') {
        winget install -e --id OpenJS.NodeJS.LTS
        Write-Host 'Close this window, open a NEW PowerShell, and run this installer again (so Windows sees Node).' -ForegroundColor Yellow
      }
    } else {
      Write-Host 'Install Node.js LTS from https://nodejs.org then run this installer again.' -ForegroundColor Yellow
    }
    return
  }

  # Stop a running copy before replacing its files.
  $cli = Join-Path $Dir 'bin\pix60.mjs'
  if (Test-Path $cli) { try { node $cli stop 2>$null | Out-Null } catch { } }

  $tarball = $Source
  if (-not $tarball) {
    $tarball = Join-Path ([IO.Path]::GetTempPath()) 'pix60-release.tar.gz'
    $url = Get-TarballUrl $Repo $Ref
    Write-Host "Downloading $url ..."
    try { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $tarball }
    catch { throw "Could not download Pix60 from $url. Check your internet connection (and that the repository is public). $($_.Exception.Message)" }
  }

  Write-Host "Installing into $Dir ..."
  Expand-Release -Tarball $tarball -Dir $Dir
  if (-not $Source) { Remove-Item $tarball -ErrorAction SilentlyContinue }
  if ($NoInstall) { Write-Host "Unpacked. Next:  cd `"$Dir`"; node bin\pix60.mjs install"; return }

  Push-Location $Dir
  try {
    node bin\pix60.mjs install
    if ($LASTEXITCODE -ne 0) { throw 'The build did not finish. Scroll up for the error.' }
    if (-not $NoStart) { node bin\pix60.mjs start --port $Port }
  } finally { Pop-Location }
}

# Dot-sourcing (used by the tests) loads the functions without installing.
if ($MyInvocation.InvocationName -ne '.') { Install-Native }
