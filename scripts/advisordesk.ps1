# AdvisorDesk control script (Windows PowerShell 5.1).
#   start   — starts MySQL (XAMPP) if it is off, the Laravel API (127.0.0.1:8000), the scheduler
#             (fund prices, future automations) and the app (localhost:5173), all without windows; then opens the app.
#   stop    — stops the API, the scheduler and the app (MySQL is left running; stop it in the XAMPP Control Panel).
#   status  — shows what is running.
#   install-autostart / remove-autostart — start AdvisorDesk automatically when you sign in to Windows.
# Everything listens on this computer only (127.0.0.1 / localhost).
param(
  [ValidateSet('start', 'stop', 'status', 'install-autostart', 'remove-autostart')]
  [string]$Action = 'start',
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root 'backend'
$Xampp = 'C:\xampp'
$AppUrl = 'http://localhost:5173'
$StartupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'AdvisorDesk.lnk'

function Test-Port([int]$Port) {
  [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Wait-Port([int]$Port, [int]$Seconds) {
  for ($i = 0; $i -lt $Seconds * 2; $i++) {
    if (Test-Port $Port) { return $true }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

# Processes started by AdvisorDesk, found by their command line (only ones that belong to this project folder or port).
function Get-AdvisorDeskProcesses {
  Get-CimInstance Win32_Process | Where-Object {
    $c = $_.CommandLine
    $c -and (
      ($c -like '*artisan*serve*--port=8000*') -or
      ($c -like '*-S 127.0.0.1:8000*') -or
      ($c -like '*artisan*schedule:work*') -or
      ($c -like '*artisan*schedule:run*') -or
      ($_.Name -eq 'node.exe' -and $c -like "*$Root*vite*")
    )
  }
}

function Find-Exe([string]$Name) {
  $cmd = Get-Command $Name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw "$Name was not found. Install it or add it to PATH."
}

function Start-Hidden([string]$Title, [string]$WorkDir, [string]$Command) {
  # cmd /c keeps the command's own output away from any window; real errors go to backend\storage\logs\laravel-<date>.log.
  Start-Process -FilePath 'cmd.exe' -ArgumentList '/d', '/c', "title $Title && $Command >nul 2>&1" -WorkingDirectory $WorkDir -WindowStyle Hidden | Out-Null
}

function Start-AdvisorDesk {
  # 1) MySQL (XAMPP) — started the same way the XAMPP Control Panel does, without a window.
  if (-not (Test-Port 3306)) {
    $mysqld = Join-Path $Xampp 'mysql\bin\mysqld.exe'
    if (-not (Test-Path $mysqld)) { throw "XAMPP MySQL was not found at $mysqld." }
    Write-Host 'Starting MySQL...'
    Start-Process -FilePath $mysqld -ArgumentList "--defaults-file=$Xampp\mysql\bin\my.ini", '--standalone' -WorkingDirectory $Xampp -WindowStyle Hidden | Out-Null
    if (-not (Wait-Port 3306 40)) { throw 'MySQL did not start. Open the XAMPP Control Panel and start MySQL there.' }
  }
  Write-Host 'MySQL: running'

  $php = Find-Exe 'php'
  $running = @(Get-AdvisorDeskProcesses)

  # 2) Laravel API
  if (-not (Test-Port 8000)) {
    Write-Host 'Starting the API...'
    Start-Hidden 'AdvisorDesk API' $Backend "`"$php`" artisan serve --host=127.0.0.1 --port=8000"
    if (-not (Wait-Port 8000 30)) { throw 'The API did not start. Check the newest log in backend\storage\logs.' }
  }
  Write-Host 'API: running (127.0.0.1:8000)'

  # 3) Scheduler (runs scheduled jobs such as the daily PRULink fund prices)
  if (-not ($running | Where-Object { $_.CommandLine -like '*schedule:work*' })) {
    Start-Hidden 'AdvisorDesk scheduler' $Backend "`"$php`" artisan schedule:work"
  }
  Write-Host 'Scheduler: running'

  # 4) The app (Vite)
  if (-not (Test-Port 5173)) {
    Write-Host 'Starting the app...'
    $npm = Find-Exe 'npm.cmd'
    Start-Hidden 'AdvisorDesk app' $Root "`"$npm`" run dev -- --port 5173 --strictPort"
    if (-not (Wait-Port 5173 90)) { throw 'The app did not start. Run "npm run dev" in the project folder to see why.' }
  }
  Write-Host "App: running ($AppUrl)"

  if (-not $NoBrowser) { Start-Process $AppUrl }
}

function Stop-AdvisorDesk {
  # The hidden windows started by this script (and everything they started), then anything else of AdvisorDesk's
  # (e.g. started by hand with "php artisan serve" or "npm run dev").
  $wrappers = @(Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -like '*title AdvisorDesk*' })
  foreach ($p in $wrappers + @(Get-AdvisorDeskProcesses)) {
    cmd.exe /d /c "taskkill /T /F /PID $($p.ProcessId) >nul 2>&1"
  }
  Start-Sleep -Milliseconds 800
  Write-Host ('Stopped. API: {0}, app: {1}' -f ($(if (Test-Port 8000) { 'still running' } else { 'off' }), $(if (Test-Port 5173) { 'still running' } else { 'off' })))
  Write-Host 'MySQL keeps running; stop it in the XAMPP Control Panel if you want.'
}

function Show-Status {
  $procs = @(Get-AdvisorDeskProcesses)
  Write-Host ('MySQL      : {0}' -f $(if (Test-Port 3306) { 'running' } else { 'off' }))
  Write-Host ('API        : {0}' -f $(if (Test-Port 8000) { 'running (127.0.0.1:8000)' } else { 'off' }))
  Write-Host ('Scheduler  : {0}' -f $(if ($procs | Where-Object { $_.CommandLine -like '*schedule:work*' }) { 'running' } else { 'off' }))
  Write-Host ('App        : {0}' -f $(if (Test-Port 5173) { "running ($AppUrl)" } else { 'off' }))
  Write-Host ('Auto-start : {0}' -f $(if (Test-Path $StartupLink) { 'on (starts when you sign in to Windows)' } else { 'off' }))
}

function Install-AutoStart {
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut($StartupLink)
  $lnk.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $lnk.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Action start -NoBrowser"
  $lnk.WorkingDirectory = $Root
  $lnk.WindowStyle = 7
  $lnk.Description = 'Starts AdvisorDesk (MySQL, API, scheduler, app) when you sign in.'
  $lnk.Save()
  Write-Host "Auto-start is on: $StartupLink"
}

switch ($Action) {
  'start' { Start-AdvisorDesk }
  'stop' { Stop-AdvisorDesk }
  'status' { Show-Status }
  'install-autostart' { Install-AutoStart }
  'remove-autostart' { if (Test-Path $StartupLink) { Remove-Item $StartupLink }; Write-Host 'Auto-start is off.' }
}
