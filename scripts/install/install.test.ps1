# Plain-PowerShell tests for the pure functions in install.ps1. Run: powershell -File scripts/install/install.test.ps1
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/install.ps1"

$fails = 0
function Check($name, $cond) {
  if ($cond) { Write-Host "PASS $name" } else { Write-Host "FAIL $name" -ForegroundColor Red; $script:fails++ }
}

# Get-FreePort with a fake "is free" function
Check 'uses preferred port when free'      ((Get-FreePort -Preferred 80   -IsFree { param($p) $true }) -eq 80)
Check '80 busy -> 8080'                    ((Get-FreePort -Preferred 80   -IsFree { param($p) $p -ne 80 }) -eq 8080)
Check '80 and 8080 busy -> 3000'           ((Get-FreePort -Preferred 80   -IsFree { param($p) $p -eq 3000 }) -eq 3000)
Check 'custom port busy -> falls back'     ((Get-FreePort -Preferred 9000 -IsFree { param($p) $p -eq 8080 }) -eq 8080)
$threw = $false
try { Get-FreePort -Preferred 80 -IsFree { param($p) $false } | Out-Null } catch { $threw = $_.Exception.Message -match 'in use' }
Check 'all busy -> readable error'         $threw

# Real port probe: occupy a port, expect Test-PortFree to say busy
$l = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, 0); $l.Start()
$busy = $l.LocalEndpoint.Port
Check 'Test-PortFree sees a held port'     (-not (Test-PortFree $busy))
$l.Stop()
Check 'Test-PortFree sees it free again'   (Test-PortFree $busy)

# Compose text
$composeLocal  = New-ComposeText -Image 'pix60:local' -Port 80 -Public $false
$composeOpen   = New-ComposeText -Image 'pix60:local' -Port 8080 -Public $true
Check 'default binds 127.0.0.1'            ($composeLocal -match '127\.0\.0\.1:80:3000')
Check '-Public binds 0.0.0.0'              ($composeOpen  -match '0\.0\.0\.0:8080:3000')
Check '-Public sets PIX60_PUBLIC'          ($composeOpen  -match 'PIX60_PUBLIC: "1"')
Check 'default has no PIX60_PUBLIC'        ($composeLocal -notmatch 'PIX60_PUBLIC')
Check 'image and volume present'          ($composeLocal -match 'image: pix60:local' -and $composeLocal -match 'pix60-data:/app/data')

# URL helper
Check 'port 80 url has no port'            ((Get-AppUrl 80)   -eq 'http://pix60.localhost')
Check 'other port url shows it'            ((Get-AppUrl 8080) -eq 'http://pix60.localhost:8080')

if ($fails -gt 0) { Write-Host "$fails check(s) failed" -ForegroundColor Red; exit 1 }
Write-Host 'All checks passed' -ForegroundColor Green
