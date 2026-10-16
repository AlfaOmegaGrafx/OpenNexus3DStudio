# Build WirelessADB.exe and stage Desktop\WirelessADB for team redistribution.
$ErrorActionPreference = 'Stop'
$Csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $Csc)) { throw "csc.exe not found at $Csc" }

$SrcRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$Cs = Join-Path $SrcRoot 'WirelessAdb.cs'
if (-not (Test-Path $Cs)) {
    $Cs = (Join-Path $env:USERPROFILE 'Documents\GitHub\OpenNexus3DStudio\scripts\wireless-adb\WirelessAdb.cs')
}
if (-not (Test-Path $Cs)) { throw "Missing WirelessAdb.cs" }

$Desktop = [Environment]::GetFolderPath('Desktop')
$OutDir = Join-Path $Desktop 'WirelessADB'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir 'platform-tools') | Out-Null

# Remove legacy Pico-named desktop pack if present
$Legacy = Join-Path $Desktop 'Pico ADB Development'
if (Test-Path $Legacy) {
    Remove-Item -Recurse -Force $Legacy
    Write-Host "[package] removed legacy folder: $Legacy"
}

$Exe = Join-Path $OutDir 'WirelessADB.exe'
$KeepExe = Join-Path $OutDir 'WirelessADB-KeepAlive.exe'
$KeepCs = Join-Path $SrcRoot 'WirelessAdbKeepAlive.cs'
if (-not (Test-Path $KeepCs)) {
  $KeepCs = (Join-Path $env:USERPROFILE 'Documents\GitHub\OpenNexus3DStudio\scripts\wireless-adb\WirelessAdbKeepAlive.cs')
}
Write-Host "[package] compiling $Exe"
$Ico = Join-Path $SrcRoot 'WirelessADB.ico'
if (-not (Test-Path $Ico)) {
  $Ico = (Join-Path $env:USERPROFILE 'Documents\GitHub\OpenNexus3DStudio\scripts\wireless-adb\WirelessADB.ico')
}
& $Csc /nologo /target:winexe /optimize+ `
  /reference:System.Windows.Forms.dll `
  /reference:System.Drawing.dll `
  /win32icon:$Ico `
  /out:$Exe `
  $Cs
if ($LASTEXITCODE -ne 0) { throw "csc failed: $LASTEXITCODE" }
if (-not (Test-Path $Exe)) { throw "exe missing after compile" }

Write-Host "[package] compiling $KeepExe"
& $Csc /nologo /target:winexe /optimize+ `
  /win32icon:$Ico `
  /out:$KeepExe `
  $KeepCs
if ($LASTEXITCODE -ne 0) { throw "keep-alive csc failed: $LASTEXITCODE" }
if (-not (Test-Path $KeepExe)) { throw "keep-alive exe missing after compile" }

$SdkPt = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools'
foreach ($f in @('adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll')) {
    $src = Join-Path $SdkPt $f
    if (-not (Test-Path $src)) { throw "Missing $src (needed for redistributable platform-tools)" }
    Copy-Item -Force $src (Join-Path $OutDir "platform-tools\$f")
}

$ApkSrc = (Join-Path $env:USERPROFILE 'Documents\GitHub\SpaceTimeHost\android\wirelessadb\build\outputs\apk\debug\wirelessadb-debug.apk')
if (-not (Test-Path $ApkSrc)) { throw "Wireless ADB APK missing: $ApkSrc - build :wirelessadb:assembleDebug first. Do not substitute the Space-Time Host APK." }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$apkZip = [System.IO.Compression.ZipFile]::OpenRead($ApkSrc)
try {
    $banned = @($apkZip.Entries | Where-Object { $_.FullName -match 'libspacetime_host\.so|libanari|libopenxr_loader\.so' })
    if ($banned.Count -gt 0) { throw "Refusing to pack Space-Time Host libraries as WirelessADB.apk" }
} finally {
    $apkZip.Dispose()
}
Get-ChildItem -Path $OutDir -Filter '*Wireless*.apk' -ErrorAction SilentlyContinue | Remove-Item -Force
Get-ChildItem -Path $OutDir -Filter 'Pico*.apk' -ErrorAction SilentlyContinue | Remove-Item -Force
Get-ChildItem -Path $OutDir -Filter 'SpaceTime*.apk' -ErrorAction SilentlyContinue | Remove-Item -Force
$ApkDst = Join-Path $OutDir 'WirelessADB.apk'
Copy-Item -Force $ApkSrc $ApkDst

# Remove legacy background widget script from older packs
Remove-Item -Force (Join-Path $OutDir 'wireless-adb-widget.ps1') -ErrorAction SilentlyContinue

$Readme = @'
WirelessADB - team pack (human README)
======================================

Setup
-----
1. Install APK (Install-APK-USB.bat or adb install -r).
2. Open WirelessADB on the headset — note IP:5555.
3. PC: USB once → Enable over USB → Connect.
4. Optional: Start background keep-alive, then close the widget.

You can safely close both widgets
---------------------------------
After Connect succeeds, you can close BOTH:

  * the PC widget (WirelessADB.exe), and
  * the headset WirelessADB app

Wireless ADB stays working. Neither UI is required to keep
the link alive. Optional WirelessADB-KeepAlive.exe can run in
the background if you want automatic reconnect after drops;
it is not required for normal use with widgets closed.

Contents
--------
  WirelessADB.exe
      PC widget: Connect / Devices / Disconnect /
      Enable wireless ADB over USB (tcpip 5555).

  WirelessADB-KeepAlive.exe
      Optional background re-connect (~every 45s if dropped).
      Start/Stop from the widget; runs with widgets closed.

  platform-tools\
      Bundled adb.exe

  WirelessADB.apk
      Headset helper only (com.spacetime.wirelessadb). Shows LAN IP:5555.
      This file is not the Space-Time Host APK.

  INSTALL.for-ai.md
      For AI/agents only — how to install and enable.
      Not a changelog.

Updates (what was fixed)
------------------------
2026-10-07

  * Connect no longer interferes with Pico Connect.
    The Connect button only runs adb connect when you click it.
    No background reconnect timers in the main widget, no UDP
    discovery, and no headset adbd restarts.

  * Headset app is display-only (IP + ON/OFF). It does not
    restart adbd, poll in the background, or open UDP sockets
    (those broke Pico Connect).

  * Optional keep-alive is a separate exe (~45s). Slow on
    purpose so Pico Connect stays stable.

  * You can safely close both the PC widget and the headset
    app after Connect — wireless ADB keeps working without
    either UI open.

  * WirelessADB runs in its own Android process so opening it
    does not kill other foreground XR apps.

  * Launcher icon is the green Android robot with "Wireless ADB"
    on the chest (matches the PC widget). Not the SPACE-TIME mark
    (that icon is for Space-Time Host only).

  * PC widget layout fixed: ASCII-only labels, no overlapping
    controls, button-driven only.

  * After a headset reset: USB once → Enable over USB → unplug
    → Connect to the IP shown on the headset.

Author: Alfa Omega Grafx
License: MIT — see LICENSE.txt
'@
Set-Content -Path (Join-Path $OutDir 'README.txt') -Value $Readme -Encoding UTF8
Set-Content -Path (Join-Path $OutDir 'AUTHOR.txt') -Value "WirelessADB`r`nAuthor: Alfa Omega Grafx`r`nLicense: MIT`r`n" -Encoding UTF8

foreach ($name in @('LICENSE.txt', 'INSTALL.for-ai.md')) {
    $p = Join-Path $SrcRoot $name
    if (-not (Test-Path $p)) {
        $p = "$env:USERPROFILE\Documents\GitHub\OpenNexus3DStudio\scripts\wireless-adb\$name"
    }
    if (-not (Test-Path $p)) { throw "Missing $name" }
    Copy-Item -Force $p (Join-Path $OutDir $name)
}

$InstallBat = @'
@echo off
cd /d "%~dp0"
echo Installing WirelessADB.apk ...
platform-tools\adb.exe devices
platform-tools\adb.exe install -r "WirelessADB.apk"
if errorlevel 1 (
  echo Install failed. Plug headset via USB, allow USB debugging, retry.
  pause
  exit /b 1
)
echo Launching WirelessADB on headset...
platform-tools\adb.exe shell am start -n com.spacetime.wirelessadb/.WirelessAdbActivity
echo Done.
pause
'@
Set-Content -Path (Join-Path $OutDir 'Install-APK-USB.bat') -Value $InstallBat -Encoding ASCII

# Desktop shortcut to exe
$Wsh = New-Object -ComObject WScript.Shell
$lnk = $Wsh.CreateShortcut((Join-Path $Desktop 'WirelessADB.lnk'))
$lnk.TargetPath = $Exe
$lnk.WorkingDirectory = $OutDir
$lnk.Description = 'WirelessADB'
$lnk.Save()
# Remove legacy Pico shortcuts
foreach ($old in @(
    (Join-Path $Desktop 'Pico Wireless ADB.lnk'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Pico Wireless ADB.lnk')
)) {
    if (Test-Path $old) { Remove-Item -Force $old }
}

Write-Host ""
Write-Host "[package] READY: $OutDir"
Get-ChildItem -Recurse $OutDir | Select-Object FullName, Length | Format-Table -AutoSize
