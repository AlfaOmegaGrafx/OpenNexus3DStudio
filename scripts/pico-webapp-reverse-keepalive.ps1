# Keep adb reverse tcp:3000 + tcp:8453 alive for Pico Web App.
# Without reverse: net::ERR_CONNECTION_REFUSED on https://127.0.0.1:3000 (HMD loopback).
#
# Usage (on Surface, Pico USB attached):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\pico-webapp-reverse-keepalive.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\pico-webapp-reverse-keepalive.ps1 -Watch
#
# Prefer the Scheduled Task installed by install-pico-webapp-reverse-keepalive.ps1
# (AtLogOn + 20s poll) so USB unplug/replug and adb server restarts self-heal.

param(
    [switch]$Watch,
    [int]$IntervalSec = 20,
    [string]$Serial = $env:ADB_SERIAL,
    [int[]]$Ports = @(3000, 8453, 7842)
)

$ErrorActionPreference = "Continue"
$logDir = Join-Path $env:LOCALAPPDATA "OpenNexus"
$logPath = Join-Path $logDir "pico-webapp-reverse-keepalive.log"

function Write-KeepaliveLog([string]$Message) {
    try {
        if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-ddTHH:mm:ss"), $Message
        Add-Content -Path $logPath -Value $line -Encoding utf8
    } catch { }
}

function Resolve-AdbExe {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source) { return $cmd.Source }
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"),
        (Join-Path $env:USERPROFILE "AppData\Local\Android\Sdk\platform-tools\adb.exe"),
        "C:\Android\platform-tools\adb.exe"
    )
    foreach ($p in $candidates) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    return $null
}

function Get-PicoSerial([string]$AdbExe, [string]$Preferred) {
    if ($Preferred) { return $Preferred }
    $raw = & $AdbExe devices -l 2>$null
    if (-not $raw) { return $null }
    $lines = $raw | ForEach-Object { ($_ -replace "`r", "").TrimEnd() } | Where-Object { $_ -match "\sdevice(\s|$)" }
    foreach ($line in $lines) {
        if ($line -match "(?i)swan|B3110|PICO|pico") {
            return ($line -split "\s+")[0]
        }
    }
    if ($lines.Count -ge 1) {
        return ($lines[0] -split "\s+")[0]
    }
    return $null
}

function Ensure-PicoReverse {
    $adb = Resolve-AdbExe
    if (-not $adb) {
        Write-KeepaliveLog "SKIP: adb.exe not found"
        return $false
    }

    $serial = Get-PicoSerial -AdbExe $adb -Preferred $Serial
    if (-not $serial) {
        Write-KeepaliveLog "SKIP: no adb device"
        return $false
    }

    $listRaw = & $adb -s $serial reverse --list 2>$null
    $list = if ($listRaw) { ($listRaw | ForEach-Object { $_ -replace "`r", "" }) -join "`n" } else { "" }

    $changed = $false
    foreach ($port in $Ports) {
        $pattern = "tcp:$port\s+tcp:$port"
        if ($list -notmatch $pattern) {
            & $adb -s $serial reverse "tcp:$port" "tcp:$port" 2>$null | Out-Null
            Write-KeepaliveLog "SET: serial=$serial tcp:$port"
            $changed = $true
        }
    }

    if (-not $changed) {
        Write-KeepaliveLog "OK: serial=$serial reverse present ($(($Ports -join ',')))"
    }
    return $true
}

if ($Watch) {
    Write-KeepaliveLog "WATCH start interval=${IntervalSec}s"
    while ($true) {
        try { Ensure-PicoReverse | Out-Null } catch {
            Write-KeepaliveLog ("ERR: " + $_.Exception.Message)
        }
        Start-Sleep -Seconds ([Math]::Max(5, $IntervalSec))
    }
} else {
    Ensure-PicoReverse | Out-Null
}
