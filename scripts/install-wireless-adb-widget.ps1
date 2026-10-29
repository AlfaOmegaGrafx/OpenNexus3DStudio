# Install Desktop shortcut for WirelessADB widget (PowerShell fallback).
$ErrorActionPreference = 'Stop'
$widget = Join-Path $PSScriptRoot 'wireless-adb-widget.ps1'
if (-not (Test-Path $widget)) { throw "Missing $widget" }

$WshShell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$startDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
New-Item -ItemType Directory -Force -Path $startDir | Out-Null

function New-Shortcut($path) {
    $sc = $WshShell.CreateShortcut($path)
    $sc.TargetPath = 'powershell.exe'
    $sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$widget`""
    $sc.WorkingDirectory = (Split-Path $widget -Parent)
    $sc.WindowStyle = 7
    $sc.Description = 'WirelessADB'
    $sc.Save()
}

$desk = Join-Path $desktop 'WirelessADB.lnk'
$start = Join-Path $startDir 'WirelessADB.lnk'
New-Shortcut $desk
New-Shortcut $start
# Remove legacy Pico-named shortcuts
foreach ($old in @(
    (Join-Path $desktop 'Pico Wireless ADB.lnk'),
    (Join-Path $startDir 'Pico Wireless ADB.lnk')
)) {
    if (Test-Path $old) { Remove-Item -Force $old }
}
Write-Host "Installed:"
Write-Host "  $desk"
Write-Host "  $start"
Write-Host "Double-click 'WirelessADB' on the Desktop."
