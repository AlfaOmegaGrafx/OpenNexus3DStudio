// WirelessADB keep-alive — runs in the background with no UI.
// Re-runs "adb connect HOST:PORT" only when the target is missing (every ~45s).
// Independent of WirelessADB.exe; close the widget anytime.
// Author: Alfa Omega Grafx — MIT License
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;

[assembly: AssemblyTitle("WirelessADB Keep-Alive")]
[assembly: AssemblyProduct("WirelessADB")]
[assembly: AssemblyCompany("Alfa Omega Grafx")]
[assembly: AssemblyCopyright("Copyright (c) 2026 Alfa Omega Grafx. MIT License.")]
[assembly: AssemblyVersion("1.2.0.0")]

namespace WirelessAdb
{
    static class KeepAliveProgram
    {
        const int IntervalMs = 45000;
        static readonly string ConfigDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".config", "wireless-adb");
        static readonly string ConfigPath = Path.Combine(ConfigDir, "widget.json");
        static readonly string LogPath = Path.Combine(ConfigDir, "keepalive.log");
        static readonly string PidPath = Path.Combine(ConfigDir, "keepalive.pid");

        [STAThread]
        static int Main(string[] args)
        {
            Directory.CreateDirectory(ConfigDir);

            bool stop = false;
            foreach (var a in args)
            {
                if (string.Equals(a, "--stop", StringComparison.OrdinalIgnoreCase)) stop = true;
            }
            if (stop)
            {
                StopExisting();
                return 0;
            }

            bool createdNew;
            using (var mutex = new Mutex(true, "Global\\WirelessADB-KeepAlive", out createdNew))
            {
                if (!createdNew)
                {
                    Log("keep-alive already running");
                    return 0;
                }

                File.WriteAllText(PidPath, Process.GetCurrentProcess().Id.ToString());
                string host = "192.168.1.96", port = "5555";
                LoadConfig(ref host, ref port);
                // Allow override: WirelessADB-KeepAlive.exe 192.168.1.96 5555
                if (args.Length >= 1 && args[0].IndexOf("--", StringComparison.Ordinal) < 0) host = args[0];
                if (args.Length >= 2 && args[1].IndexOf("--", StringComparison.Ordinal) < 0) port = args[1];

                var adb = FindAdb();
                if (adb == null)
                {
                    Log("ERROR: adb.exe not found next to keep-alive or in Android SDK");
                    return 1;
                }

                var target = host.Trim() + ":" + port.Trim();
                Log("started target=" + target + " adb=" + adb + " intervalMs=" + IntervalMs);

                while (true)
                {
                    try
                    {
                        // Reload host/port so widget Save defaults applies without restart.
                        LoadConfig(ref host, ref port);
                        target = host.Trim() + ":" + port.Trim();

                        var devices = InvokeAdb(adb, "devices");
                        if (devices.IndexOf(target, StringComparison.OrdinalIgnoreCase) < 0)
                        {
                            Log("missing " + target + " -> connect");
                            Log(InvokeAdb(adb, "connect", target));
                        }
                    }
                    catch (Exception ex)
                    {
                        Log("tick error: " + ex.Message);
                    }
                    Thread.Sleep(IntervalMs);
                }
            }
        }

        static void StopExisting()
        {
            try
            {
                if (File.Exists(PidPath))
                {
                    var pidText = File.ReadAllText(PidPath).Trim();
                    int pid;
                    if (int.TryParse(pidText, out pid))
                    {
                        try
                        {
                            var p = Process.GetProcessById(pid);
                            if (p.ProcessName.IndexOf("WirelessADB-KeepAlive", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                p.ProcessName.IndexOf("WirelessADB", StringComparison.OrdinalIgnoreCase) >= 0)
                            {
                                p.Kill();
                                Log("stopped pid=" + pid);
                            }
                        }
                        catch { }
                    }
                    File.Delete(PidPath);
                }
            }
            catch (Exception ex) { Log("stop failed: " + ex.Message); }

            // Fallback: kill by image name
            try
            {
                foreach (var p in Process.GetProcessesByName("WirelessADB-KeepAlive"))
                {
                    p.Kill();
                    Log("stopped process " + p.Id);
                }
            }
            catch { }
        }

        static void LoadConfig(ref string host, ref string port)
        {
            try
            {
                if (!File.Exists(ConfigPath)) return;
                var raw = File.ReadAllText(ConfigPath);
                var hm = Regex.Match(raw, "\"ConnectHost\"\\s*:\\s*\"([^\"]+)\"");
                var pm = Regex.Match(raw, "\"ConnectPort\"\\s*:\\s*\"([^\"]+)\"");
                if (hm.Success) host = hm.Groups[1].Value;
                if (pm.Success) port = pm.Groups[1].Value;
            }
            catch { }
        }

        static string FindAdb()
        {
            var baseDir = AppDomain.CurrentDomain.BaseDirectory;
            foreach (var p in new[]
            {
                Path.Combine(baseDir, "platform-tools", "adb.exe"),
                Path.Combine(baseDir, "adb.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Android", "Sdk", "platform-tools", "adb.exe")
            })
            {
                if (File.Exists(p)) return p;
            }
            return null;
        }

        static string InvokeAdb(string adb, params string[] args)
        {
            var psi = new ProcessStartInfo
            {
                FileName = adb,
                Arguments = string.Join(" ", args),
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            using (var p = Process.Start(psi))
            {
                var o = p.StandardOutput.ReadToEnd();
                var e = p.StandardError.ReadToEnd();
                p.WaitForExit();
                return (o + e).Trim();
            }
        }

        static void Log(string msg)
        {
            var line = "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + msg;
            try
            {
                File.AppendAllText(LogPath, line + Environment.NewLine);
            }
            catch { }
        }
    }
}
