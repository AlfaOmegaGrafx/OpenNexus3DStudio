# Install Desktop + Start Menu shortcuts for Pico Wireless ADB widget.
$ErrorActionPreference = 'Stop'
$widget = Join-Path $PSScriptRoot 'pico-wireless-adb-widget.ps1'
if (-not (Test-Path $widget)) { throw "Missing $widget" }

$WshShell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$startDir = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
New-Item -ItemType Directory -Force -Path $startDir | Out-Null

function New-Shortcut($path) {
    $sc = $WshShell.CreateShortcut($path)
    $sc.TargetPath = 'powershell.exe'
    $sc.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$widget`""
    $sc.WorkingDirectory = (Split-Path $widget -Parent)
    $sc.WindowStyle = 7
    $sc.Description = 'Pico Wireless ADB — pair/connect without USB'
    $sc.Save()
}

$desk = Join-Path $desktop 'Pico Wireless ADB.lnk'
$start = Join-Path $startDir 'Pico Wireless ADB.lnk'
New-Shortcut $desk
New-Shortcut $start
Write-Host "Installed:"
Write-Host "  $desk"
Write-Host "  $start"
Write-Host "Double-click 'Pico Wireless ADB' on the Desktop."
