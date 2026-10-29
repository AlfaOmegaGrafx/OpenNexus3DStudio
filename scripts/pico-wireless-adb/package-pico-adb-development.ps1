# Build PicoWirelessAdb.exe and stage Desktop\Pico ADB Development for team redistribution.
$ErrorActionPreference = 'Stop'
$Csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $Csc)) { throw "csc.exe not found at $Csc" }

$SrcRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
# Prefer DGX-synced OpenNexus scripts path when run from there
$Cs = Join-Path $SrcRoot 'PicoWirelessAdb.cs'
if (-not (Test-Path $Cs)) {
    $Cs = (Join-Path $env:USERPROFILE 'Documents\GitHub\OpenNexus3DStudio\scripts\pico-wireless-adb\PicoWirelessAdb.cs')
}
if (-not (Test-Path $Cs)) { throw "Missing PicoWirelessAdb.cs" }

$Desktop = [Environment]::GetFolderPath('Desktop')
$OutDir = Join-Path $Desktop 'Pico ADB Development'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir 'platform-tools') | Out-Null

$Exe = Join-Path $OutDir 'PicoWirelessAdb.exe'
Write-Host "[package] compiling $Exe"
& $Csc /nologo /target:winexe /optimize+ `
  /reference:System.Windows.Forms.dll `
  /reference:System.Drawing.dll `
  /out:$Exe `
  $Cs
if ($LASTEXITCODE -ne 0) { throw "csc failed: $LASTEXITCODE" }
if (-not (Test-Path $Exe)) { throw "exe missing after compile" }

$SdkPt = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools'
foreach ($f in @('adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll')) {
    $src = Join-Path $SdkPt $f
    if (-not (Test-Path $src)) { throw "Missing $src (needed for redistributable platform-tools)" }
    Copy-Item -Force $src (Join-Path $OutDir "platform-tools\$f")
}

$ApkSrc = (Join-Path $env:USERPROFILE 'Documents\GitHub\SpaceTimeHost\android\app\build\outputs\apk\pico\debug\app-pico-debug.apk')
if (-not (Test-Path $ApkSrc)) { throw "APK missing: $ApkSrc - build first" }
# Remove old Space-Time-named copies if present
Get-ChildItem -Path $OutDir -Filter 'SpaceTime*.apk' -ErrorAction SilentlyContinue | Remove-Item -Force
$ApkDst = Join-Path $OutDir 'Pico-WirelessADB.apk'
Copy-Item -Force $ApkSrc $ApkDst

# Optional: keep PS widget as reference for power users
$PsSrc = (Join-Path $env:USERPROFILE 'Documents\GitHub\OpenNexus3DStudio\scripts\pico-wireless-adb-widget.ps1')
if (Test-Path $PsSrc) {
    Copy-Item -Force $PsSrc (Join-Path $OutDir 'pico-wireless-adb-widget.ps1')
}

$Readme = @'
Pico Wireless ADB - team pack
=============================
Contents
--------
  PicoWirelessAdb.exe
      Windows tool: Connect / Devices / Disconnect / Auto-reconnect /
      Enable wireless ADB over USB (tcpip 5555).

  platform-tools\
      Bundled adb.exe (used by the exe; no Android Studio required).

  Pico-WirelessADB.apk
      Headset helper that shows the Pico LAN IP for wireless ADB.

  INSTALL.for-ai.md
      Step-by-step install playbook for AI agents and automation.

  LICENSE.txt / AUTHOR.txt
      MIT License; author Alfa Omega Grafx.

PC setup (each developer)
-------------------------
1. Copy this whole folder anywhere (keep platform-tools next to the exe).
2. Double-click PicoWirelessAdb.exe.
3. Set Host to the Pico Wi-Fi IP (see headset app below), Port 5555.

Headset setup (once per device / after factory reset)
-----------------------------------------------------
1. Install the APK (USB cable + Developer Mode / USB debugging ON):
     platform-tools\adb.exe install -r Pico-WirelessADB.apk
   Or run Install-APK-USB.bat
2. Open "Pico Wireless ADB" on the Pico - note the IP:5555 shown.
3. On the PC, with USB still plugged:
     PicoWirelessAdb.exe -> Enable wireless ADB over USB (tcpip 5555)
4. Unplug USB. Use Connect (and leave Auto-reconnect on).

Notes
-----
- Pico OS often has NO "Wireless debugging" settings page. USB tcpip once
  after a reset is expected.
- Defaults save under %USERPROFILE%\.config\pico-wireless-adb\widget.json

Author
------
Alfa Omega Grafx

License
-------
MIT License - see LICENSE.txt

AI / automation
---------------
See INSTALL.for-ai.md (exact commands, verification, failure matrix).

'@
Set-Content -Path (Join-Path $OutDir 'README.txt') -Value $Readme -Encoding UTF8
Set-Content -Path (Join-Path $OutDir 'AUTHOR.txt') -Value "Pico Wireless ADB`r`nAuthor: Alfa Omega Grafx`r`nLicense: MIT`r`n" -Encoding UTF8
Copy-Item -Force (Join-Path $SrcRoot 'LICENSE.txt') (Join-Path $OutDir 'LICENSE.txt')
if (-not (Test-Path (Join-Path $OutDir 'LICENSE.txt'))) {
    $LicAlt = (Join-Path $env:USERPROFILE 'Documents\GitHub\OpenNexus3DStudio\scripts\pico-wireless-adb\LICENSE.txt')
    Copy-Item -Force $LicAlt (Join-Path $OutDir 'LICENSE.txt')
}
$InstallAi = Join-Path $SrcRoot 'INSTALL.for-ai.md'
if (-not (Test-Path $InstallAi)) {
    $InstallAi = (Join-Path $env:USERPROFILE 'Documents\GitHub\OpenNexus3DStudio\scripts\pico-wireless-adb\INSTALL.for-ai.md')
}
Copy-Item -Force $InstallAi (Join-Path $OutDir 'INSTALL.for-ai.md')

$InstallBat = @'
@echo off
cd /d "%~dp0"
echo Pico Wireless ADB - Alfa Omega Grafx - MIT License
echo Installing Pico-WirelessADB.apk ...
platform-tools\adb.exe devices
platform-tools\adb.exe install -r "Pico-WirelessADB.apk"
if errorlevel 1 (
  echo Install failed. Plug Pico via USB, allow USB debugging, retry.
  pause
  exit /b 1
)
echo Launching Pico Wireless ADB on headset...
platform-tools\adb.exe shell am start -n com.spacetime.host.pico/com.spacetime.host.WirelessAdbActivity
echo Done.
pause
'@
Set-Content -Path (Join-Path $OutDir 'Install-APK-USB.bat') -Value $InstallBat -Encoding ASCII

Write-Host ""
Write-Host "[package] READY: $OutDir"
Get-ChildItem -Recurse $OutDir | Select-Object FullName, Length | Format-Table -AutoSize
