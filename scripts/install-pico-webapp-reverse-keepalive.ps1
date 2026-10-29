# Install Surface Scheduled Task: keep Pico Web App adb reverse alive.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\install-pico-webapp-reverse-keepalive.ps1
#
# Creates:
#   OpenNexus-PicoWebApp-Reverse-Keepalive — AtLogOn -Watch (20s poll, one hidden process)
# The minute Pulse task is not installed: each run opened a terminal.

$ErrorActionPreference = "Stop"
$scriptDir = $PSScriptRoot
$keepalive = Join-Path $scriptDir "pico-webapp-reverse-keepalive.ps1"
$hiddenVbs = Join-Path $scriptDir "pico-webapp-reverse-hidden.vbs"
$taskName = "OpenNexus-PicoWebApp-Reverse-Keepalive"
$taskNamePulse = "OpenNexus-PicoWebApp-Reverse-Pulse"

if (-not (Test-Path $keepalive)) {
    throw "Missing $keepalive"
}
if (-not (Test-Path $hiddenVbs)) {
    throw "Missing $hiddenVbs"
}

Write-Host ""
Write-Host "=== Install Pico Web App reverse keepalive ===" -ForegroundColor Cyan

& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $keepalive
Write-Host "  One-shot ensure: done" -ForegroundColor Green

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

# --- Watch at logon ---
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) { Unregister-ScheduledTask -TaskName $taskName -Confirm:$false }

# wscript has no console. powershell.exe as the task action flashes a window every run.
$actionWatch = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "//B //nologo `"$hiddenVbs`" watch" -WorkingDirectory $scriptDir
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
Register-ScheduledTask -TaskName $taskName -Action $actionWatch -Trigger $logon -Settings $settings `
    -Description "Poll adb reverse tcp:3000+8453 every 20s for Pico Web App (prevents ERR_CONNECTION_REFUSED)" `
    -User $env:USERNAME | Out-Null
Write-Host "  Scheduled task: $taskName (At logon, -Watch)" -ForegroundColor Green

# Minute pulse starts a new process every minute and flashes a terminal. Watch is enough.
$existingPulse = Get-ScheduledTask -TaskName $taskNamePulse -ErrorAction SilentlyContinue
if ($existingPulse) {
    Unregister-ScheduledTask -TaskName $taskNamePulse -Confirm:$false
    Write-Host "  Removed $taskNamePulse (it opened a terminal every minute)" -ForegroundColor Yellow
}

try {
    Start-ScheduledTask -TaskName $taskName
    Write-Host "  Started $taskName now" -ForegroundColor Green
} catch {
    Start-Process -FilePath "wscript.exe" -ArgumentList "//B //nologo `"$hiddenVbs`" watch" -WindowStyle Hidden
    Write-Host "  Started background watch process (task start failed)" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Keepalive installed. Log: $env:LOCALAPPDATA\OpenNexus\pico-webapp-reverse-keepalive.log" -ForegroundColor Green
Write-Host "Pico Web App URL: https://127.0.0.1:3000" -ForegroundColor Green
Write-Host ""
