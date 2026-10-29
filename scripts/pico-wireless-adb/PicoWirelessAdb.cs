// Pico Wireless ADB — standalone WinForms tool for team redistribution.
// Author: Alfa Omega Grafx
// Compile on Windows: csc /target:winexe /r:System.Windows.Forms.dll /r:System.Drawing.dll PicoWirelessAdb.cs
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("Pico Wireless ADB")]
[assembly: AssemblyProduct("Pico Wireless ADB")]
[assembly: AssemblyCompany("Alfa Omega Grafx")]
[assembly: AssemblyCopyright("Copyright (c) 2026 Alfa Omega Grafx. MIT License.")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace PicoWirelessAdb
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }

    sealed class MainForm : Form
    {
        readonly TextBox _status;
        readonly TextBox _host;
        readonly TextBox _port;
        readonly CheckBox _auto;
        readonly Timer _timer;
        string _adb;
        readonly string _configPath;

        static readonly Color Bg = Color.FromArgb(16, 20, 24);
        static readonly Color Fg = Color.FromArgb(236, 239, 241);
        static readonly Color Panel = Color.FromArgb(28, 34, 40);
        static readonly Color Btn = Color.FromArgb(45, 125, 210);
        static readonly Color Field = Color.FromArgb(40, 48, 56);

        public MainForm()
        {
            Text = "Pico Wireless ADB";
            ClientSize = new Size(480, 590);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = true;
            TopMost = true;
            BackColor = Bg;
            ForeColor = Fg;
            Font = new Font("Segoe UI", 9f);

            var cfgDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                ".config", "pico-wireless-adb");
            Directory.CreateDirectory(cfgDir);
            _configPath = Path.Combine(cfgDir, "widget.json");

            string host = "192.168.1.96", port = "5555";
            bool auto = true;
            LoadConfig(ref host, ref port, ref auto);

            int y = 12;
            Controls.Add(new Label { Text = "Status", Location = new Point(16, y), AutoSize = true, ForeColor = Fg });
            y += 22;

            _status = new TextBox
            {
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Vertical,
                Location = new Point(16, y),
                Size = new Size(448, 140),
                Font = new Font("Consolas", 9f),
                BackColor = Panel,
                ForeColor = Color.FromArgb(170, 230, 170)
            };
            Controls.Add(_status);
            y += 152;

            Controls.Add(new Label
            {
                Text = "Pico often has no Wireless debugging screen. After a headset reset: plug USB, click Enable over USB, then unplug and Connect. The Pico Wireless ADB app on the headset shows this IP.",
                Location = new Point(16, y),
                Size = new Size(448, 52),
                ForeColor = Color.FromArgb(170, 180, 190)
            });
            y += 58;

            var g1 = new GroupBox
            {
                Text = "Connect (no USB once enabled)",
                Location = new Point(16, y),
                Size = new Size(448, 100),
                ForeColor = Fg,
                BackColor = Bg
            };
            Controls.Add(g1);

            g1.Controls.Add(new Label { Text = "Host", Location = new Point(12, 28), AutoSize = true, ForeColor = Fg });
            _host = StyleField(new TextBox { Location = new Point(56, 24), Size = new Size(160, 26), Text = host });
            g1.Controls.Add(_host);

            g1.Controls.Add(new Label { Text = "Port", Location = new Point(230, 28), AutoSize = true, ForeColor = Fg });
            _port = StyleField(new TextBox { Location = new Point(270, 24), Size = new Size(70, 26), Text = port });
            g1.Controls.Add(_port);

            var btnConnect = StyleBtn(new Button { Text = "Connect", Location = new Point(350, 22), Size = new Size(84, 30) });
            btnConnect.Click += (s, e) => DoConnect();
            g1.Controls.Add(btnConnect);

            var btnDevices = StyleBtn(new Button { Text = "Devices", Location = new Point(12, 58), Size = new Size(90, 30) });
            btnDevices.Click += (s, e) => RefreshStatus();
            g1.Controls.Add(btnDevices);

            var btnDisconnect = StyleBtn(new Button { Text = "Disconnect", Location = new Point(110, 58), Size = new Size(100, 30) });
            btnDisconnect.Click += (s, e) =>
            {
                Log(InvokeAdb("disconnect", Target()));
                RefreshStatus();
            };
            g1.Controls.Add(btnDisconnect);

            _auto = new CheckBox
            {
                Text = "Auto-reconnect every 8s",
                Checked = auto,
                Location = new Point(230, 62),
                Size = new Size(200, 24),
                ForeColor = Fg
            };
            g1.Controls.Add(_auto);
            y += 112;

            var g2 = new GroupBox
            {
                Text = "After reset (USB required once)",
                Location = new Point(16, y),
                Size = new Size(448, 90),
                ForeColor = Fg,
                BackColor = Bg
            };
            Controls.Add(g2);
            g2.Controls.Add(new Label
            {
                Text = "Plug the Pico into this PC, allow USB debugging, then click:",
                Location = new Point(12, 24),
                Size = new Size(420, 20),
                ForeColor = Color.FromArgb(170, 180, 190)
            });
            var btnUsb = StyleBtn(new Button
            {
                Text = "Enable wireless ADB over USB (tcpip 5555)",
                Location = new Point(12, 48),
                Size = new Size(420, 32)
            });
            btnUsb.Click += (s, e) => DoUsbEnable();
            g2.Controls.Add(btnUsb);
            y += 102;

            var btnSave = StyleBtn(new Button { Text = "Save defaults", Location = new Point(16, y), Size = new Size(140, 34) });
            btnSave.Click += (s, e) => { SaveConfig(); Log("Saved " + _configPath); };
            Controls.Add(btnSave);

            var btnRefresh = StyleBtn(new Button { Text = "Refresh status", Location = new Point(168, y), Size = new Size(140, 34) });
            btnRefresh.Click += (s, e) => RefreshStatus();
            Controls.Add(btnRefresh);

            Controls.Add(new Label
            {
                Text = "Author: Alfa Omega Grafx  |  MIT License",
                Location = new Point(16, y + 42),
                Size = new Size(448, 20),
                TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = Color.FromArgb(120, 144, 156)
            });

            _timer = new Timer { Interval = 8000 };
            _timer.Tick += (s, e) =>
            {
                if (!_auto.Checked || string.IsNullOrEmpty(_adb)) return;
                var t = Target();
                var devs = InvokeAdb("devices");
                if (devs.IndexOf(t, StringComparison.OrdinalIgnoreCase) < 0)
                {
                    Log("Auto-reconnect " + t + " ...");
                    Log(InvokeAdb("connect", t));
                }
            };
            _timer.Start();

            Shown += (s, e) =>
            {
                _adb = FindAdb();
                if (!string.IsNullOrEmpty(_adb)) Log("adb: " + _adb);
                else Log("adb NOT FOUND — keep platform-tools next to this exe");
                RefreshStatus();
            };
            FormClosing += (s, e) => { _timer.Stop(); SaveConfig(); };
        }

        static TextBox StyleField(TextBox t)
        {
            t.BackColor = Field;
            t.ForeColor = Fg;
            t.BorderStyle = BorderStyle.FixedSingle;
            return t;
        }

        static Button StyleBtn(Button b)
        {
            b.FlatStyle = FlatStyle.Flat;
            b.FlatAppearance.BorderSize = 0;
            b.BackColor = Btn;
            b.ForeColor = Color.White;
            b.Height = 34;
            return b;
        }

        string Target()
        {
            return _host.Text.Trim() + ":" + _port.Text.Trim();
        }

        void Log(string msg)
        {
            _status.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + msg + "\r\n");
        }

        void DoConnect()
        {
            try
            {
                var t = Target();
                Log("Connecting " + t + " ...");
                Log(InvokeAdb("connect", t));
                RefreshStatus();
            }
            catch (Exception ex) { Log("Connect failed: " + ex.Message); }
        }

        void DoUsbEnable()
        {
            try
            {
                Log("Looking for USB device...");
                var devs = InvokeAdb("devices");
                Log(devs);
                string usb = null;
                foreach (var line in devs.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
                {
                    var m = Regex.Match(line, @"^(\S+)\s+device");
                    if (m.Success && m.Groups[1].Value.IndexOf(':') < 0)
                    {
                        usb = m.Groups[1].Value;
                        break;
                    }
                }
                if (usb == null)
                {
                    Log("No USB device. Plug Pico into this PC and allow USB debugging.");
                    return;
                }
                var port = _port.Text.Trim();
                if (string.IsNullOrEmpty(port)) port = "5555";
                Log("USB serial=" + usb + " -> adb tcpip " + port);
                Log(InvokeAdb("-s", usb, "tcpip", port));
                System.Threading.Thread.Sleep(2000);
                var ip = _host.Text.Trim();
                if (string.IsNullOrEmpty(ip)) ip = "192.168.1.96";
                var t = ip + ":" + port;
                Log("Connecting " + t + " ...");
                Log(InvokeAdb("connect", t));
                RefreshStatus();
                Log("Done. You can unplug USB; leave Auto-reconnect on.");
            }
            catch (Exception ex) { Log("USB enable failed: " + ex.Message); }
        }

        void RefreshStatus()
        {
            if (string.IsNullOrEmpty(_adb))
            {
                Log("ERROR: adb.exe not found (keep platform-tools next to this exe, or install Android SDK platform-tools)");
                return;
            }
            Log(InvokeAdb("devices", "-l"));
        }

        string InvokeAdb(params string[] args)
        {
            if (string.IsNullOrEmpty(_adb)) throw new InvalidOperationException("adb.exe not found");
            var psi = new ProcessStartInfo
            {
                FileName = _adb,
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

        static string FindAdb()
        {
            var baseDir = AppDomain.CurrentDomain.BaseDirectory;
            var bundled = new[]
            {
                Path.Combine(baseDir, "platform-tools", "adb.exe"),
                Path.Combine(baseDir, "adb.exe")
            };
            foreach (var p in bundled)
                if (File.Exists(p)) return p;

            var candidates = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Android", "Sdk", "platform-tools", "adb.exe"),
                Path.Combine(Environment.GetEnvironmentVariable("ANDROID_HOME") ?? "", "platform-tools", "adb.exe"),
                Path.Combine(Environment.GetEnvironmentVariable("ANDROID_SDK_ROOT") ?? "", "platform-tools", "adb.exe")
            };
            foreach (var p in candidates)
                if (!string.IsNullOrEmpty(p) && File.Exists(p)) return p;

            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "where",
                    Arguments = "adb",
                    RedirectStandardOutput = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                using (var p = Process.Start(psi))
                {
                    var line = p.StandardOutput.ReadLine();
                    p.WaitForExit();
                    if (!string.IsNullOrEmpty(line) && File.Exists(line.Trim())) return line.Trim();
                }
            }
            catch { }
            return null;
        }

        void LoadConfig(ref string host, ref string port, ref bool auto)
        {
            try
            {
                if (!File.Exists(_configPath)) return;
                var raw = File.ReadAllText(_configPath);
                var hm = Regex.Match(raw, "\"ConnectHost\"\\s*:\\s*\"([^\"]+)\"");
                var pm = Regex.Match(raw, "\"ConnectPort\"\\s*:\\s*\"([^\"]+)\"");
                var am = Regex.Match(raw, "\"AutoReconnect\"\\s*:\\s*(true|false)", RegexOptions.IgnoreCase);
                if (hm.Success) host = hm.Groups[1].Value;
                if (pm.Success) port = pm.Groups[1].Value;
                if (am.Success) auto = am.Groups[1].Value.Equals("true", StringComparison.OrdinalIgnoreCase);
            }
            catch { }
        }

        void SaveConfig()
        {
            try
            {
                var json = "{\r\n  \"ConnectHost\": \"" + Escape(_host.Text.Trim()) + "\",\r\n  \"ConnectPort\": \"" +
                    Escape(_port.Text.Trim()) + "\",\r\n  \"AutoReconnect\": " + (_auto.Checked ? "true" : "false") + "\r\n}\r\n";
                File.WriteAllText(_configPath, json);
            }
            catch (Exception ex) { Log("Save failed: " + ex.Message); }
        }

        static string Escape(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }
    }
}
