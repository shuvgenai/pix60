# Tests the pure/unpack parts of install-native.ps1 (no network, no Node install).
# Run: powershell -File scripts/install/install-native.test.ps1
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/install-native.ps1"

$fails = 0
function Check($name, $cond) {
  if ($cond) { Write-Host "PASS $name" } else { Write-Host "FAIL $name" -ForegroundColor Red; $script:fails++ }
}

# Node version gate
Check 'v22.11.0 ok'          (Test-NodeVersionOk 'v22.11.0')
Check 'v24.1.0 ok'           (Test-NodeVersionOk 'v24.1.0')
Check '22.0.0 (no v) ok'     (Test-NodeVersionOk '22.0.0')
Check 'v20.18.0 rejected'    (-not (Test-NodeVersionOk 'v20.18.0'))
Check 'v18 rejected'         (-not (Test-NodeVersionOk 'v18.19.1'))
Check 'empty rejected'       (-not (Test-NodeVersionOk ''))
Check 'garbage rejected'     (-not (Test-NodeVersionOk 'node: not found'))

# URL
Check 'tarball url'          ((Get-TarballUrl 'shuvgenai/pix60' 'v0.1.0') -eq 'https://codeload.github.com/shuvgenai/pix60/tar.gz/v0.1.0')

# Build a fake GitHub-style tarball: one top folder "pix60-main/" with code files
$work = Join-Path ([IO.Path]::GetTempPath()) ("pix60-nt-" + [Guid]::NewGuid().ToString('N'))
$src = Join-Path $work 'src\pix60-main'
New-Item -ItemType Directory -Force -Path (Join-Path $src 'bin'), (Join-Path $src 'src') | Out-Null
Set-Content (Join-Path $src 'bin\pix60.mjs') 'new-cli'
Set-Content (Join-Path $src 'package.json') '{"name":"pix60"}'
Set-Content (Join-Path $src 'src\app.ts') 'v2'
$tgz = Join-Path $work 'rel.tar.gz'
& (Get-TarExe) -czf $tgz -C (Join-Path $work 'src') pix60-main

# Fresh install
$d1 = Join-Path $work 'fresh'
Expand-Release -Tarball $tgz -Dir $d1
Check 'fresh: code unpacked (top folder stripped)'  ((Get-Content (Join-Path $d1 'bin\pix60.mjs')) -eq 'new-cli')
Check 'fresh: nested file present'                  (Test-Path (Join-Path $d1 'src\app.ts'))

# Update over an existing install: user data and node_modules survive, old code and stale files go
$d2 = Join-Path $work 'update'
New-Item -ItemType Directory -Force -Path (Join-Path $d2 'data\jobs'), (Join-Path $d2 'node_modules\dep'), (Join-Path $d2 '.next'), (Join-Path $d2 'src') | Out-Null
Set-Content (Join-Path $d2 'data\pix60.db') 'MY-DATABASE'
Set-Content (Join-Path $d2 'data\.secret') 'MY-SECRET'
Set-Content (Join-Path $d2 'node_modules\dep\index.js') 'dep'
Set-Content (Join-Path $d2 'src\old-removed-route.ts') 'stale'
Set-Content (Join-Path $d2 'bin.txt') 'stale-root-file'
Expand-Release -Tarball $tgz -Dir $d2
Check 'update: database kept'                       ((Get-Content (Join-Path $d2 'data\pix60.db')) -eq 'MY-DATABASE')
Check 'update: .secret kept'                        ((Get-Content (Join-Path $d2 'data\.secret')) -eq 'MY-SECRET')
Check 'update: node_modules kept'                   (Test-Path (Join-Path $d2 'node_modules\dep\index.js'))
Check 'update: stale code removed'                  (-not (Test-Path (Join-Path $d2 'src\old-removed-route.ts')))
Check 'update: stale root file removed'             (-not (Test-Path (Join-Path $d2 'bin.txt')))
Check 'update: new code in place'                   ((Get-Content (Join-Path $d2 'src\app.ts')) -eq 'v2')

# Bad archive -> readable error, existing install untouched
$bad = Join-Path $work 'bad.tar.gz'; Set-Content $bad 'not a tarball'
$d3 = Join-Path $work 'untouched'; New-Item -ItemType Directory -Force -Path $d3 | Out-Null; Set-Content (Join-Path $d3 'keep.txt') 'x'
$threw = $false; try { Expand-Release -Tarball $bad -Dir $d3 } catch { $threw = $true }
Check 'bad archive throws'                          $threw
Check 'bad archive leaves existing files alone'     (Test-Path (Join-Path $d3 'keep.txt'))

# Git for Windows ships a GNU tar that reads "C:\..." as a remote host ("Cannot connect to C:").
# Unpacking must not depend on which tar is first on PATH.
Check 'Get-TarExe finds a runnable tar' ((Test-Path (Get-TarExe)) -or (Get-Command (Get-TarExe) -ErrorAction SilentlyContinue))
$gitTar = 'C:\Program Files\Git\usr\bin'
if (Test-Path (Join-Path $gitTar 'tar.exe')) {
  $oldPath = $env:PATH
  $env:PATH = "$gitTar;$env:PATH"
  $ok = $false
  try { $d4 = Join-Path $work 'gnu-tar-first'; Expand-Release -Tarball $tgz -Dir $d4; $ok = Test-Path (Join-Path $d4 'bin\pix60.mjs') } catch { $ok = $false } finally { $env:PATH = $oldPath }
  Check 'unpack works even with Git GNU tar first on PATH' $ok
} else { Write-Host 'SKIP GNU-tar-first check (Git for Windows not installed here)' }

Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
if ($fails -gt 0) { Write-Host "$fails check(s) failed" -ForegroundColor Red; exit 1 }
Write-Host 'All checks passed' -ForegroundColor Green
