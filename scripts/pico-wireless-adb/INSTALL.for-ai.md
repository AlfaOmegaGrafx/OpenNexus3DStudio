---
title: Pico Wireless ADB — AI installation instructions
audience: [ai-agent, automation, human]
os: [windows]
product: Pico Wireless ADB
author: Alfa Omega Grafx
license: MIT
version: 1.0
---

# Pico Wireless ADB — AI installation instructions

Use this document as the sole install playbook. Prefer exact paths and commands below. Do not invent UI labels that are not listed here.

## Goal

Enable wireless `adb` to a Pico headset from a Windows PC without relying on a Pico "Wireless debugging" settings page (often absent).

End state:
1. Headset shows LAN endpoint `IP:5555` in app **Pico Wireless ADB**.
2. PC can `adb connect IP:5555` and `adb devices` lists that endpoint as `device`.
3. USB cable is optional after the one-time USB tcpip enable.

## Artifacts (this folder)

| Path | Role |
|------|------|
| `PicoWirelessAdb.exe` | Windows GUI: Connect / Disconnect / Devices / Auto-reconnect / Enable over USB |
| `platform-tools/adb.exe` | Bundled adb (required next to the exe) |
| `platform-tools/AdbWinApi.dll` | Required adb dependency |
| `platform-tools/AdbWinUsbApi.dll` | Required adb dependency |
| `Pico-WirelessADB.apk` | Headset helper APK (launcher label: **Pico Wireless ADB**) |
| `Install-APK-USB.bat` | One-click APK install over USB |
| `README.txt` | Human short guide |
| `LICENSE.txt` | MIT |
| `AUTHOR.txt` | Author credit |
| `INSTALL.for-ai.md` | This playbook |

Keep the folder intact. Do not move `PicoWirelessAdb.exe` without its `platform-tools\` sibling.

## Prerequisites

- Windows 10/11 PC on the same Wi-Fi/LAN as the Pico.
- Pico Developer Mode / USB debugging allowed when using a cable.
- USB-C cable for the **first** enable after factory reset (or when wireless ADB stops working).
- No Android Studio required (adb is bundled).

## Procedure A — Fresh PC + fresh headset (recommended)

### A1. Stage files

1. Copy the entire `Pico ADB Development` folder to a stable path, e.g. `%USERPROFILE%\Tools\Pico ADB Development`.
2. Working directory for all commands below: that folder.

### A2. Install headset APK (USB)

1. Plug Pico into PC via USB.
2. On headset, allow USB debugging if prompted.
3. Run either:

```bat
Install-APK-USB.bat
```

or:

```bat
platform-tools\adb.exe devices
platform-tools\adb.exe install -r Pico-WirelessADB.apk
platform-tools\adb.exe shell am start -n com.spacetime.host.pico/com.spacetime.host.WirelessAdbActivity
```

4. Verify: `platform-tools\adb.exe devices` shows a USB serial (no `:5555` yet) as `device`.

### A3. Read headset IP

1. On Pico, open launcher app **Pico Wireless ADB**.
2. Read the displayed endpoint: `<IP>:5555` (example `192.168.1.96:5555`).
3. Record `<IP>` for the PC tool Host field.

### A4. Enable wireless ADB once (USB still plugged)

1. Launch `PicoWirelessAdb.exe`.
2. Set **Host** = `<IP>` from A3.
3. Set **Port** = `5555`.
4. Click **Enable wireless ADB over USB (tcpip 5555)**.
5. Wait until status shows a successful `connect` / device list including `<IP>:5555`.
6. Leave **Auto-reconnect every 8s** checked.
7. Unplug USB.

### A5. Verify wireless

```bat
platform-tools\adb.exe connect <IP>:5555
platform-tools\adb.exe devices -l
```

Success criteria: a line containing `<IP>:5555` and `device`.

Optional:

```bat
platform-tools\adb.exe -s <IP>:5555 shell getprop ro.product.model
```

## Procedure B — PC already set up; headset only needs reconnect

1. Confirm Pico Wi-Fi is up; open **Pico Wireless ADB** and confirm `<IP>:5555`.
2. Run `PicoWirelessAdb.exe` → set Host/Port → **Connect**.
3. Or CLI:

```bat
platform-tools\adb.exe connect <IP>:5555
platform-tools\adb.exe devices -l
```

If connect fails with `failed to connect` / `Connection refused`, do **Procedure A steps A4–A5** (USB tcpip once).

## Procedure C — Agent-only CLI (no GUI)

Working directory = pack folder.

```bat
REM 1) USB present
platform-tools\adb.exe devices
platform-tools\adb.exe install -r Pico-WirelessADB.apk
platform-tools\adb.exe shell am start -n com.spacetime.host.pico/com.spacetime.host.WirelessAdbActivity

REM 2) Pick first USB serial that is NOT host:port
REM    (agent must parse `adb devices` output)

REM 3) Enable tcpip then connect (replace SERIAL and IP)
platform-tools\adb.exe -s SERIAL tcpip 5555
timeout /t 2 /nobreak >nul
platform-tools\adb.exe connect IP:5555
platform-tools\adb.exe devices -l
```

Persist defaults (optional JSON the GUI also uses):

Path: `%USERPROFILE%\.config\pico-wireless-adb\widget.json`

```json
{
  "ConnectHost": "IP",
  "ConnectPort": "5555",
  "AutoReconnect": true
}
```

## Do not

- Do not require a Pico **Wireless debugging** settings page (often missing).
- Do not point headset browsers at DGX `:8443` for this tool (unrelated).
- Do not delete `platform-tools\` from the pack.
- Do not assume Pair-with-pairing-code UI exists on Pico.
- Do not open new Studio browser tabs for this workflow.

## Failure matrix

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| `adb.exe not found` in GUI | `platform-tools` missing next to exe | Restore pack layout |
| `no devices/emulators` on USB | Cable / USB debugging not allowed | Replug; accept prompt; retry |
| `unauthorized` | USB auth rejected | Revoke USB debugging auths on headset; replug; Allow |
| `failed to connect to IP:5555` | tcpip not enabled after reset | Re-run USB Enable (A4) |
| APK install `signatures do not match` | Different signing key already installed | `adb uninstall com.spacetime.host.pico` then reinstall |
| Wrong IP | Headset on different network / DHCP change | Re-open Pico Wireless ADB; update Host |

## Package identity

- Windows product name: **Pico Wireless ADB**
- Headset launcher label: **Pico Wireless ADB**
- Android component for helper activity: `com.spacetime.host.pico/com.spacetime.host.WirelessAdbActivity`
- Author: **Alfa Omega Grafx**
- License: **MIT** (`LICENSE.txt`)

## Done checklist (agent must confirm)

- [ ] `Pico-WirelessADB.apk` installed
- [ ] Headset app **Pico Wireless ADB** shows `<IP>:5555`
- [ ] `adb devices -l` lists `<IP>:5555` as `device`
- [ ] USB unplugged and wireless still works (or Auto-reconnect recovers)
