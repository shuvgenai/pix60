<#
.SYNOPSIS
  Everyday commands for Pix60:  pix60.ps1 start | stop | restart | update | logs | status | open
#>
param([Parameter(Position = 0)][ValidateSet('start', 'stop', 'restart', 'update', 'logs', 'status', 'open')][string]$Command = 'status')

$ComposeFile = Join-Path $HOME '.pix60/docker-compose.yml'
if (-not (Test-Path $ComposeFile)) { Write-Host 'Pix60 is not installed yet. Run the installer first.' -ForegroundColor Yellow; exit 1 }

switch ($Command) {
  'start'   { docker compose -f $ComposeFile up -d }
  'stop'    { docker compose -f $ComposeFile stop }
  'restart' { docker compose -f $ComposeFile restart }
  'update'  { docker compose -f $ComposeFile pull; docker compose -f $ComposeFile up -d }
  'logs'    { docker compose -f $ComposeFile logs -f --tail 100 }
  'status'  { docker compose -f $ComposeFile ps }
  'open'    {
    $m = Select-String -Path $ComposeFile -Pattern ':(\d+):3000' | Select-Object -First 1
    $p = if ($m) { [int]$m.Matches[0].Groups[1].Value } else { 80 }
    Start-Process $(if ($p -eq 80) { 'http://pix60.localhost' } else { "http://pix60.localhost:$p" })
  }
}
