---
title: WirelessADB — AI installation instructions
audience: [ai-agent, automation]
os: [windows]
product: WirelessADB
author: Alfa Omega Grafx
license: MIT
version: 1.8
updated: 2026-10-07
---

# WirelessADB — AI installation instructions

Install and enable untethered `adb` for Pico and other Android 11+ devices that lack a Wireless debugging UI.

Humans: see `README.txt` in this pack for product notes and what changed.

## Goal

1. Headset app shows `IP:5555` (read-only status).
2. PC widget Connect / USB tcpip on click.
3. Optional background keep-alive so drops recover with widgets closed.

## Artifacts

| Path | Role |
|------|------|
| `WirelessADB.exe` | PC UI (Connect / Devices / Disconnect / Enable over USB / keep-alive) |
| `WirelessADB-KeepAlive.exe` | Headless re-connect |
| `platform-tools\` | Bundled adb |
| `WirelessADB.apk` | Headset WirelessADB launcher + status activity |
| `README.txt` | Human-readable pack notes |
| `Install-APK-USB.bat` | One-click APK install over USB |

## Persistence

| Layer | Persists without UI? | Notes |
|-------|----------------------|-------|
| Headset `adb tcpip 5555` | Yes | Until reboot / `adb usb` |
| PC `adb connect IP:5555` | Yes | Held by Windows `adb` server after Connect |
| Optional keep-alive | Yes | `WirelessADB-KeepAlive.exe` (~45s) |

Closing **WirelessADB.exe** or the headset **WirelessADB** app does **not** disconnect.

## Procedure

1. Install APK (`Install-APK-USB.bat` or `adb install -r WirelessADB.apk`).
2. Open **WirelessADB** on the headset; note `IP:5555`. Refresh if Wi-Fi changed.
3. PC: USB once → **Enable wireless ADB over USB** (`adb tcpip 5555`) → unplug → **Connect** to that IP.
4. Optional: **Start background keep-alive**, then close the widget.
5. Stop keep-alive anytime via **Stop keep-alive** or `WirelessADB-KeepAlive.exe --stop`.

Log: `%USERPROFILE%\.config\wireless-adb\keepalive.log`  
Config: `%USERPROFILE%\.config\wireless-adb\widget.json`

## Agent rules

- When asked to enable untethered debug / wireless ADB: **do the enable work** (USB tcpip + connect); do not only report `adb_wifi_enabled=0`.
- On Surface use `platform-tools\adb.exe` next to the widget or Android SDK `adb.exe`.
- Headset app is display-only: do not add `adbd` restarts, background polling, or UDP discovery.
- PC **Connect** is click-only: do not add in-widget reconnect timers.
- Keep-alive stays optional, separate, and slow (~45s) when used.
- Repackage: `scripts/wireless-adb/package-wireless-adb.ps1` (Surface).

## Author / license

Alfa Omega Grafx — MIT (`LICENSE.txt` in the pack).
