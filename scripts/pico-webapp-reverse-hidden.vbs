' Start the Pico adb-reverse keepalive with no console window.
' Task Scheduler flashes a window if it launches powershell.exe itself.
Option Explicit
Dim shell, scriptDir, extra, cmd
Set shell = CreateObject("Wscript.Shell")
scriptDir = Replace(WScript.ScriptFullName, WScript.ScriptName, "")
extra = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "watch" Then
    extra = " -Watch -IntervalSec 20"
  End If
End If
cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & scriptDir & "pico-webapp-reverse-keepalive.ps1""" & extra
shell.Run cmd, 0, False
