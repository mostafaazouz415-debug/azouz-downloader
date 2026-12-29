// The program itself: runs the download server hidden, shows it in its own window, lives next to the clock.
using System; using System.Diagnostics; using System.Drawing; using System.IO; using System.Net; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Forms;
using Microsoft.Win32;

static class Launcher {
  const string Url = "http://127.0.0.1:8765/";
  static readonly string Dir = AppDomain.CurrentDomain.BaseDirectory;
  static Process server, window; static NotifyIcon tray;
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);

  static string T(string ar, string en) {
    try { return File.ReadAllText(Path.Combine(Dir, "settings.json")).Contains("\"lang\":\"en\"") ? en : ar; } catch { return ar; }
  }
  [STAThread] static void Main() {
    bool first;
    using (var one = new Mutex(true, @"Local\VideoDownloader.Running", out first))
    using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VideoDownloader.Show"))
    using (var quit = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\VideoDownloader.Quit")) {
      if (!first) { show.Set(); return; }
      Application.EnableVisualStyles();
      if (!File.Exists(Path.Combine(Dir, @"bin\yt-dlp.exe"))) // removed by an antivirus, or a copy without the engine
        try { Process.Start("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File \"" + Path.Combine(Dir, "setup.ps1") + "\"").WaitForExit(); } catch { }
      string node = Path.Combine(Dir, @"bin\node.exe");
      if (!File.Exists(node)) node = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"nodejs\node.exe");
      try { server = Process.Start(new ProcessStartInfo(node, "server.js") { WorkingDirectory = Dir, UseShellExecute = false, CreateNoWindow = true }); }
      catch (Exception e) { Fail(e.Message); return; }
      if (!Ready()) { Fail(T("البرنامج مقدرش يشتغل. جرّب تعيد تشغيل الجهاز.", "The program could not start. Try restarting the computer.")); Stop(); return; }

      var menu = new ContextMenuStrip();
      menu.Opening += delegate { Fill(menu); }; Fill(menu);
      tray = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = T("عزوز داونلودر", "Azouz Downloader"), ContextMenuStrip = menu, Visible = true };
      tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) Open(); };
      Open();
      bool told = false;
      var timer = new System.Windows.Forms.Timer { Interval = 300 };
      timer.Tick += delegate {
        if (show.WaitOne(0)) Open();
        if (quit.WaitOne(0)) Application.Exit();
        if (!told && window != null && window.HasExited) { told = true; Balloon(T("البرنامج لسه شغال جنب الساعة. كليك يمين على الأيقونة لو عايز تقفله.", "Still running next to the clock. Right-click the icon to quit.")); }
      };
      timer.Start();
      Application.ApplicationExit += delegate { tray.Visible = false; Stop(); };
      Application.Run();
      GC.KeepAlive(one);
    }
  }
  static void Fill(ContextMenuStrip m) {
    m.Items.Clear();
    m.RightToLeft = T("a", "e") == "a" ? RightToLeft.Yes : RightToLeft.No;
    m.Items.Add(T("افتح البرنامج", "Open"), null, delegate { Open(); });
    m.Items.Add(T("حدّث محرك المواقع", "Update site engine"), null, delegate { Update(); });
    m.Items.Add(T("اقفل البرنامج", "Quit"), null, delegate { Application.Exit(); });
  }
  static bool Ready() {
    for (int i = 0; i < 60; i++) {
      try { var r = (HttpWebRequest)WebRequest.Create(Url + "api/jobs"); r.Proxy = null; r.Timeout = 1000; using (r.GetResponse()) return true; } catch (WebException) { Thread.Sleep(200); }
    }
    return false;
  }
  static string Browser() {
    foreach (var exe in new[] { "msedge.exe", "chrome.exe" })
      foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
        using (var k = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe)) {
          var p = k == null ? null : k.GetValue(null) as string;
          if (p != null && File.Exists(p.Trim('"'))) return p.Trim('"');
        }
    return null;
  }
  static void Open() {
    if (window != null && !window.HasExited) {
      window.Refresh();
      var h = window.MainWindowHandle;
      if (h != IntPtr.Zero) { if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); return; }
    }
    var b = Browser();
    if (b == null) { Process.Start(Url); return; }
    // own profile: a clean window, separate from the user's browser
    window = Process.Start(new ProcessStartInfo(b, "--app=" + Url + " --user-data-dir=\"" + Path.Combine(Dir, ".window") + "\" --no-first-run --no-default-browser-check --disable-sync --disable-features=Translate,msEdgeTranslate --window-size=1000,760") { UseShellExecute = false });
  }
  static void Update() {
    Balloon(T("بحدّث محرك المواقع...", "Updating the site engine..."));
    var ui = SynchronizationContext.Current;
    ThreadPool.QueueUserWorkItem(delegate {
      bool ok = false;
      try { using (var p = Process.Start(new ProcessStartInfo(Path.Combine(Dir, @"bin\yt-dlp.exe"), "--ignore-config -U") { UseShellExecute = false, CreateNoWindow = true })) { p.WaitForExit(); ok = p.ExitCode == 0; } } catch { }
      ui.Post(delegate { Balloon(ok ? T("المحرك على آخر إصدار.", "The site engine is up to date.") : T("التحديث منجحش. اتأكد من النت وجرّب تاني.", "The update failed. Check your connection and try again.")); }, null);
    });
  }
  static void Balloon(string s) { tray.ShowBalloonTip(4000, T("عزوز داونلودر", "Azouz Downloader"), s, ToolTipIcon.None); }
  static void Fail(string s) { MessageBox.Show(s, "Azouz Downloader", MessageBoxButtons.OK, MessageBoxIcon.Error); }
  static void Kill(Process p) {
    if (p == null) return;
    try { if (!p.HasExited) Process.Start(new ProcessStartInfo("taskkill", "/PID " + p.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true }).WaitForExit(5000); } catch { }
  }
  static void Stop() { Kill(window); Kill(server); } // unfinished downloads continue next time
}
