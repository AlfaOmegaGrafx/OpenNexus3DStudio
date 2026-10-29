# Pico Wireless ADB - Surface widget (fixed layout, ASCII only).
# Pico OS often has NO "Wireless debugging" UI. After a reset you need USB once:
#   click "Enable over USB" while the cable is plugged, then unplug and use Connect.
# Usage: Desktop shortcut "Pico Wireless ADB" or:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/pico-wireless-adb-widget.ps1

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

function Find-Adb {
    foreach ($p in @(
        "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe",
        "$env:USERPROFILE\AppData\Local\Android\Sdk\platform-tools\adb.exe",
        "$env:ANDROID_HOME\platform-tools\adb.exe",
        "$env:ANDROID_SDK_ROOT\platform-tools\adb.exe"
    )) {
        if ($p -and (Test-Path $p)) { return $p }
    }
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

$script:Adb = Find-Adb
$script:ConfigDir = Join-Path $env:USERPROFILE '.config\pico-wireless-adb'
$script:ConfigPath = Join-Path $script:ConfigDir 'widget.json'
if (-not (Test-Path $script:ConfigDir)) {
    New-Item -ItemType Directory -Force -Path $script:ConfigDir | Out-Null
}

function Load-Config {
    if (Test-Path $script:ConfigPath) {
        try { return Get-Content $script:ConfigPath -Raw | ConvertFrom-Json } catch {}
    }
    return [pscustomobject]@{
        ConnectHost = '192.168.1.96'
        ConnectPort = '5555'
        AutoReconnect = $true
    }
}

function Save-Config($cfg) {
    ($cfg | ConvertTo-Json) | Set-Content -Path $script:ConfigPath -Encoding UTF8
}

function Invoke-Adb([string[]]$ArgList) {
    if (-not $script:Adb) { throw 'adb.exe not found' }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:Adb
    $psi.Arguments = ($ArgList -join ' ')
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $p = [System.Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEnd()
    $err = $p.StandardError.ReadToEnd()
    $p.WaitForExit()
    return [pscustomobject]@{ Code = $p.ExitCode; Out = (($out + $err).Trim()) }
}

$cfg = Load-Config
$bg = [System.Drawing.Color]::FromArgb(16, 20, 24)
$fg = [System.Drawing.Color]::FromArgb(236, 239, 241)
$panel = [System.Drawing.Color]::FromArgb(28, 34, 40)
$btn = [System.Drawing.Color]::FromArgb(45, 125, 210)
$field = [System.Drawing.Color]::FromArgb(40, 48, 56)

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Pico Wireless ADB'
$form.ClientSize = New-Object System.Drawing.Size(480, 590)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $true
$form.TopMost = $true
$form.BackColor = $bg
$form.ForeColor = $fg
$form.Font = New-Object System.Drawing.Font('Segoe UI', 9)

function Style-Field($c) {
    $c.BackColor = $field
    $c.ForeColor = $fg
    $c.BorderStyle = 'FixedSingle'
}
function Style-Btn($b) {
    $b.FlatStyle = 'Flat'
    $b.FlatAppearance.BorderSize = 0
    $b.BackColor = $btn
    $b.ForeColor = [System.Drawing.Color]::White
    $b.Height = 34
}

$y = 12
$lblStatus = New-Object System.Windows.Forms.Label
$lblStatus.Text = 'Status'
$lblStatus.Location = New-Object System.Drawing.Point(16, $y)
$lblStatus.AutoSize = $true
$form.Controls.Add($lblStatus)
$y += 22

$status = New-Object System.Windows.Forms.TextBox
$status.Multiline = $true
$status.ReadOnly = $true
$status.ScrollBars = 'Vertical'
$status.Location = New-Object System.Drawing.Point(16, $y)
$status.Size = New-Object System.Drawing.Size(448, 140)
$status.Font = New-Object System.Drawing.Font('Consolas', 9)
$status.BackColor = $panel
$status.ForeColor = [System.Drawing.Color]::FromArgb(170, 230, 170)
$form.Controls.Add($status)
$y += 152

function Write-Status([string]$msg) {
    $ts = Get-Date -Format 'HH:mm:ss'
    $status.AppendText("[$ts] $msg`r`n")
}

$note = New-Object System.Windows.Forms.Label
$note.Text = "Pico often has no Wireless debugging screen. After a headset reset: plug USB, click Enable over USB, then unplug and Connect. The Pico Wireless ADB app on the headset shows this IP."
$note.Location = New-Object System.Drawing.Point(16, $y)
$note.Size = New-Object System.Drawing.Size(448, 52)
$note.ForeColor = [System.Drawing.Color]::FromArgb(170, 180, 190)
$form.Controls.Add($note)
$y += 58

# --- Connect row ---
$g1 = New-Object System.Windows.Forms.GroupBox
$g1.Text = 'Connect (no USB once enabled)'
$g1.Location = New-Object System.Drawing.Point(16, $y)
$g1.Size = New-Object System.Drawing.Size(448, 100)
$g1.ForeColor = $fg
$g1.BackColor = $bg
$form.Controls.Add($g1)

$lHost = New-Object System.Windows.Forms.Label
$lHost.Text = 'Host'
$lHost.Location = New-Object System.Drawing.Point(12, 28)
$lHost.AutoSize = $true
$g1.Controls.Add($lHost)

$connHost = New-Object System.Windows.Forms.TextBox
$connHost.Location = New-Object System.Drawing.Point(56, 24)
$connHost.Size = New-Object System.Drawing.Size(160, 26)
$connHost.Text = $cfg.ConnectHost
Style-Field $connHost
$g1.Controls.Add($connHost)

$lPort = New-Object System.Windows.Forms.Label
$lPort.Text = 'Port'
$lPort.Location = New-Object System.Drawing.Point(230, 28)
$lPort.AutoSize = $true
$g1.Controls.Add($lPort)

$connPort = New-Object System.Windows.Forms.TextBox
$connPort.Location = New-Object System.Drawing.Point(270, 24)
$connPort.Size = New-Object System.Drawing.Size(70, 26)
$connPort.Text = $cfg.ConnectPort
Style-Field $connPort
$g1.Controls.Add($connPort)

$btnConnect = New-Object System.Windows.Forms.Button
$btnConnect.Text = 'Connect'
$btnConnect.Location = New-Object System.Drawing.Point(350, 22)
$btnConnect.Size = New-Object System.Drawing.Size(84, 30)
Style-Btn $btnConnect
$g1.Controls.Add($btnConnect)

$btnDevices = New-Object System.Windows.Forms.Button
$btnDevices.Text = 'Devices'
$btnDevices.Location = New-Object System.Drawing.Point(12, 58)
$btnDevices.Size = New-Object System.Drawing.Size(90, 30)
Style-Btn $btnDevices
$g1.Controls.Add($btnDevices)

$btnDisconnect = New-Object System.Windows.Forms.Button
$btnDisconnect.Text = 'Disconnect'
$btnDisconnect.Location = New-Object System.Drawing.Point(110, 58)
$btnDisconnect.Size = New-Object System.Drawing.Size(100, 30)
Style-Btn $btnDisconnect
$g1.Controls.Add($btnDisconnect)

$chkAuto = New-Object System.Windows.Forms.CheckBox
$chkAuto.Text = 'Auto-reconnect every 8s'
$chkAuto.Checked = [bool]$cfg.AutoReconnect
$chkAuto.Location = New-Object System.Drawing.Point(230, 62)
$chkAuto.Size = New-Object System.Drawing.Size(200, 24)
$chkAuto.ForeColor = $fg
$g1.Controls.Add($chkAuto)

$y += 112

# --- USB enable ---
$g2 = New-Object System.Windows.Forms.GroupBox
$g2.Text = 'After reset (USB required once)'
$g2.Location = New-Object System.Drawing.Point(16, $y)
$g2.Size = New-Object System.Drawing.Size(448, 90)
$g2.ForeColor = $fg
$g2.BackColor = $bg
$form.Controls.Add($g2)

$usbNote = New-Object System.Windows.Forms.Label
$usbNote.Text = 'Plug the Pico into this PC, allow USB debugging, then click:'
$usbNote.Location = New-Object System.Drawing.Point(12, 24)
$usbNote.Size = New-Object System.Drawing.Size(420, 20)
$usbNote.ForeColor = [System.Drawing.Color]::FromArgb(170, 180, 190)
$g2.Controls.Add($usbNote)

$btnUsb = New-Object System.Windows.Forms.Button
$btnUsb.Text = 'Enable wireless ADB over USB (tcpip 5555)'
$btnUsb.Location = New-Object System.Drawing.Point(12, 48)
$btnUsb.Size = New-Object System.Drawing.Size(420, 32)
Style-Btn $btnUsb
$g2.Controls.Add($btnUsb)

$y += 102

$btnSave = New-Object System.Windows.Forms.Button
$btnSave.Text = 'Save defaults'
$btnSave.Location = New-Object System.Drawing.Point(16, $y)
$btnSave.Size = New-Object System.Drawing.Size(140, 34)
Style-Btn $btnSave
$form.Controls.Add($btnSave)

$btnRefresh = New-Object System.Windows.Forms.Button
$btnRefresh.Text = 'Refresh status'
$btnRefresh.Location = New-Object System.Drawing.Point(168, $y)
$btnRefresh.Size = New-Object System.Drawing.Size(140, 34)
Style-Btn $btnRefresh
$form.Controls.Add($btnRefresh)

$credit = New-Object System.Windows.Forms.Label
$credit.Text = 'Author: Alfa Omega Grafx  |  MIT License'
$credit.Location = New-Object System.Drawing.Point(16, ($y + 42))
$credit.Size = New-Object System.Drawing.Size(448, 20)
$credit.TextAlign = 'MiddleCenter'
$credit.ForeColor = [System.Drawing.Color]::FromArgb(120, 144, 156)
$form.Controls.Add($credit)

function Get-Target { return "$($connHost.Text.Trim()):$($connPort.Text.Trim())" }

function Refresh-Status {
    if (-not $script:Adb) {
        Write-Status 'ERROR: adb.exe not found (install Android SDK platform-tools)'
        return
    }
    $r = Invoke-Adb @('devices', '-l')
    Write-Status $r.Out
}

$btnConnect.Add_Click({
    try {
        $t = Get-Target
        Write-Status "Connecting $t ..."
        Write-Status (Invoke-Adb @('connect', $t)).Out
        Refresh-Status
    } catch { Write-Status "Connect failed: $_" }
})

$btnDevices.Add_Click({ Refresh-Status })
$btnDisconnect.Add_Click({
    Write-Status (Invoke-Adb @('disconnect', (Get-Target))).Out
    Refresh-Status
})
$btnRefresh.Add_Click({ Refresh-Status })
$btnSave.Add_Click({
    Save-Config ([pscustomobject]@{
        ConnectHost = $connHost.Text.Trim()
        ConnectPort = $connPort.Text.Trim()
        AutoReconnect = $chkAuto.Checked
    })
    Write-Status "Saved $($script:ConfigPath)"
})

$btnUsb.Add_Click({
    try {
        Write-Status 'Looking for USB device...'
        $devs = (Invoke-Adb @('devices')).Out
        Write-Status $devs
        $usb = $null
        foreach ($line in ($devs -split "`n")) {
            if ($line -match '^(\S+)\s+device' -and $Matches[1] -notmatch ':') {
                $usb = $Matches[1]
                break
            }
        }
        if (-not $usb) {
            Write-Status 'No USB device. Plug Pico into this PC and allow USB debugging.'
            return
        }
        $port = $connPort.Text.Trim()
        if (-not $port) { $port = '5555' }
        Write-Status "USB serial=$usb -> adb tcpip $port"
        Write-Status (Invoke-Adb @('-s', $usb, 'tcpip', $port)).Out
        Start-Sleep -Seconds 2
        $ip = $connHost.Text.Trim()
        if (-not $ip) { $ip = '192.168.1.96' }
        $t = "${ip}:${port}"
        Write-Status "Connecting $t ..."
        Write-Status (Invoke-Adb @('connect', $t)).Out
        Refresh-Status
        Write-Status 'Done. You can unplug USB; leave Auto-reconnect on.'
    } catch { Write-Status "USB enable failed: $_" }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 8000
$timer.Add_Tick({
    if (-not $chkAuto.Checked) { return }
    if (-not $script:Adb) { return }
    $t = Get-Target
    $devs = (Invoke-Adb @('devices')).Out
    if ($devs -notmatch [regex]::Escape($t)) {
        Write-Status "Auto-reconnect $t ..."
        Write-Status (Invoke-Adb @('connect', $t)).Out
    }
})
$timer.Start()

$form.Add_Shown({
    if ($script:Adb) { Write-Status "adb: $($script:Adb)" } else { Write-Status 'adb NOT FOUND' }
    Refresh-Status
})
$form.Add_FormClosing({
    $timer.Stop()
    Save-Config ([pscustomobject]@{
        ConnectHost = $connHost.Text.Trim()
        ConnectPort = $connPort.Text.Trim()
        AutoReconnect = $chkAuto.Checked
    })
})

[void]$form.ShowDialog()
