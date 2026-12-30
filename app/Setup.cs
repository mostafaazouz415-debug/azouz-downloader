// One-file installer for the current user, no admin needed. /quiet installs or updates without questions. /dir=PATH only unpacks there. /uninstall removes it, never the videos.
using System; using System.Diagnostics; using System.Drawing; using System.IO; using System.IO.Compression; using System.Linq; using System.Reflection; using System.Security.AccessControl; using System.Security.Principal; using System.Threading; using System.Windows.Forms;
using Microsoft.Win32;

static class Setup {
  // Key and the Local\ names keep the first name, so older copies are found and upgraded
  const string Name = "Azouz Downloader", OldName = "Video Downloader", Ver = "2.1", Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoDownloader";
  static string Home = Registered("InstallLocation") ?? Path.Combine(Path.GetPathRoot(Environment.SystemDirectory), Name); // C:\Azouz Downloader
  static bool Installed = Complete();
  static bool Complete() { // really there: every file it came with exists and is not empty; otherwise installing again repairs it
    try { return Registered("InstallLocation") != null && File.ReadAllLines(Path.Combine(Home, "files.txt")).All(f => new FileInfo(Path.Combine(Home, f)).Length > 0); } catch (IOException) { return false; }
  }
  static bool Newer() { Version v; return !Version.TryParse(Registered("DisplayVersion"), out v) || new Version(Ver) > v; }
  static string Registered(string value) { using (var k = Registry.CurrentUser.OpenSubKey(Key)) return k == null ? null : k.GetValue(value) as string; }
  static readonly string[] Links = { Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Environment.GetFolderPath(Environment.SpecialFolder.Programs) };

  [STAThread] static int Main(string[] args) {
    Application.EnableVisualStyles();
    try {
      if (args.Contains("/uninstall")) return Uninstall(args.Contains("/quiet"));
      var to = args.FirstOrDefault(a => a.StartsWith("/dir="));
      if (to != null) { Unpack(Path.GetFullPath(to.Substring(5)), delegate { }); return 0; }
      if (args.Contains("/quiet")) { Install(delegate { }); return 0; }
    } catch (Exception e) { if (!args.Contains("/quiet")) MessageBox.Show(e.Message, Name); return 1; }
    Application.Run(Window());
    return 0;
  }
  static bool en;
  static string L(string ar, string e) { return en ? e : ar; }
  static Form Window() {
    var f = new Form { Text = Name, ClientSize = new Size(440, 270), FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, StartPosition = FormStartPosition.CenterScreen, BackColor = Color.White, Font = new Font("Segoe UI", 10), Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) };
    var title = new Label { Font = new Font("Segoe UI", 18, FontStyle.Bold), Bounds = new Rectangle(20, 16, 400, 40), TextAlign = ContentAlignment.MiddleCenter };
    var lang = new LinkLabel { Bounds = new Rectangle(12, 10, 80, 22), LinkColor = Color.FromArgb(0, 124, 120) };
    var text = new Label { Bounds = new Rectangle(20, 56, 400, 62), TextAlign = ContentAlignment.MiddleCenter };
    var place = new TextBox { Text = Home, ReadOnly = true, BackColor = Color.White, Bounds = new Rectangle(20, 124, 250, 28) };
    var pick = new Button { Bounds = new Rectangle(280, 122, 140, 30) };
    pick.Click += delegate {
      using (var d = new FolderBrowserDialog { SelectedPath = Path.GetDirectoryName(Home.TrimEnd((char)92)), Description = L("اختار مكان البرنامج", "Choose where to install") })
        if (d.ShowDialog(f) == DialogResult.OK) { // always its own folder, never loose files in the chosen one
          Home = Path.GetFileName(d.SelectedPath.TrimEnd('\\')) == Name ? d.SelectedPath : Path.Combine(d.SelectedPath, Name);
          place.Text = Home;
        }
    };
    var bar = new ProgressBar { Bounds = new Rectangle(20, 172, 400, 12), Visible = false };
    var go = new Button { Font = new Font("Segoe UI", 11, FontStyle.Bold), Bounds = new Rectangle(120, 204, 200, 42), BackColor = Color.FromArgb(0, 124, 120), ForeColor = Color.White, FlatStyle = FlatStyle.Flat };
    var again = new Button { Bounds = new Rectangle(70, 218, 300, 34), FlatStyle = FlatStyle.Flat, BackColor = Color.White };
    again.FlatAppearance.BorderColor = Color.Silver; go.FlatAppearance.BorderSize = 0; go.FlatAppearance.MouseOverBackColor = Color.FromArgb(0, 98, 95); go.FlatAppearance.MouseDownBackColor = Color.FromArgb(2, 77, 75);
    f.AcceptButton = go; f.Controls.AddRange(new Control[] { go, again, lang, title, text, place, pick, bar });
    bool busy = false, redo = false; // redo: the user chose to remove the old copy and install again
    f.FormClosing += (s, e) => e.Cancel = busy;
    Action label = delegate {
      bool choose = !Installed || redo;
      text.RightToLeft = go.RightToLeft = pick.RightToLeft = again.RightToLeft = en ? RightToLeft.No : RightToLeft.Yes;
      title.Text = L("عزوز داونلودر", Name); lang.Text = en ? "عربي" : "English"; pick.Text = L("غيّر المكان", "Change folder");
      pick.Visible = choose; place.Width = choose ? 250 : 400; place.Text = Home;
      again.Visible = Installed; go.Top = Installed ? 166 : 204; bar.Visible = false;
      go.Enabled = again.Enabled = pick.Enabled = lang.Enabled = true;
      text.Text = redo ? L("القديم وقايمة تحميلاته هيتمسحوا، ويتسطب من جديد هنا.\nالفيديوهات اللي نزلت هتفضل موجودة.", "The old copy and its list are removed, then installed again here.\nDownloaded videos stay.")
        : !Installed ? L("حمّل أي فيديو من الإنترنت بسهولة.\nالبرنامج هيتثبت في المكان ده:", "Download any video from the web.\nThe program will be installed here:")
        : Newer() ? L("البرنامج متسطب عندك بالفعل، وده إصدار أحدث.\nتحميلاتك هتفضل زي ما هي. مكانه:", "Already installed, and this is a newer version.\nYour downloads stay as they are. Location:")
        : L("البرنامج متسطب عندك بالفعل.\nمكانه:", "The program is already installed.\nLocation:");
      go.Text = redo ? L("امسح وسطّب من جديد", "Remove and install") : !Installed ? L("تثبيت", "Install") : Newer() ? L("تحديث", "Update") : L("افتح البرنامج", "Open program");
      again.Text = redo ? L("رجوع", "Back") : L("امسح القديم ونزّله من جديد", "Remove it and install again");
    };
    label(); lang.LinkClicked += delegate { en = !en; label(); };
    again.Click += delegate { redo = !redo; if (!redo) Home = Registered("InstallLocation") ?? Home; label(); };
    go.Click += delegate {
      if (Installed && !redo && !Newer()) { Process.Start(Path.Combine(Home, Name + ".exe")); f.Close(); return; }
      busy = true; go.Enabled = pick.Enabled = lang.Enabled = again.Visible = false; go.Top = 204; bar.Value = 0; bar.Visible = true;
      go.Text = L("استنى ثواني...", "Please wait...");
      text.Text = redo ? L("بمسح القديم...", "Removing the old copy...") : L("بيتثبت دلوقتي، ثواني ويفتح لوحده.", "Installing. It will open by itself in a moment.");
      new Thread(delegate() {
        string error = null;
        try {
          if (redo) RemoveOld();
          f.BeginInvoke((Action)(() => text.Text = L("بيتثبت دلوقتي، ثواني ويفتح لوحده.", "Installing. It will open by itself in a moment.")));
          Install(p => f.BeginInvoke((Action)(() => bar.Value = p)));
        } catch (Exception e) { error = e.Message; }
        f.BeginInvoke((Action)(() => {
          busy = false;
          if (error == null) { Process.Start(Path.Combine(Home, Name + ".exe")); f.Close(); return; }
          redo = false; Installed = Complete(); label();
          text.Text = L("التثبيت منجحش. جرّب تاني أو اختار مكان تاني.", "Install failed. Try again or choose another folder.") + "\n" + error;
        }));
      }) { IsBackground = true }.Start();
    };
    return f;
  }
  static void Install(Action<int> progress) {
    CloseRunning();
    if (!Directory.Exists(Home)) { // folders under C:\ are writable by every account on the PC, so keep this one to its owner
      var acl = new DirectorySecurity(); acl.SetAccessRuleProtection(true, false);
      foreach (var who in new IdentityReference[] { WindowsIdentity.GetCurrent().User, new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null) })
        acl.AddAccessRule(new FileSystemAccessRule(who, FileSystemRights.FullControl, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
      Directory.CreateDirectory(Home, acl);
    }
    Unpack(Home, progress);
    var settings = Path.Combine(Home, "settings.json");
    if (!File.Exists(settings)) File.WriteAllText(settings, en ? "{\"lang\":\"en\"}" : "{\"lang\":\"ar\"}");
    string exe = Path.Combine(Home, Name + ".exe"), un = Path.Combine(Home, "uninstall.exe");
    dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
    foreach (var d in Links) { dynamic l = shell.CreateShortcut(Path.Combine(d, Name + ".lnk")); l.TargetPath = exe; l.WorkingDirectory = Home; l.IconLocation = exe + ",0"; l.Save(); }
    RemoveLinks(OldName, Home); File.Delete(Path.Combine(Home, OldName + ".exe"));
    using (var k = Registry.CurrentUser.CreateSubKey(Key)) {
      k.SetValue("DisplayName", Name); k.SetValue("DisplayIcon", exe); k.SetValue("InstallLocation", Home); k.SetValue("DisplayVersion", Ver);
      k.SetValue("UninstallString", "\"" + un + "\" /uninstall"); k.SetValue("QuietUninstallString", "\"" + un + "\" /uninstall /quiet");
    }
  }
  static void RemoveLinks(string name, string dir) { // only shortcuts that point into this copy
    foreach (var d in Links) {
      var l = Path.Combine(d, name + ".lnk");
      try { dynamic s = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); if (File.Exists(l) && ((string)s.CreateShortcut(l).TargetPath).StartsWith(dir.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) File.Delete(l); } catch { }
    }
  }
  static void RemoveOld() {
    var un = Path.Combine(Registered("InstallLocation"), "uninstall.exe");
    using (var p = Process.Start(new ProcessStartInfo(un, "/uninstall /quiet") { UseShellExecute = false })) { p.WaitForExit(); if (p.ExitCode != 0) throw new Exception("uninstall: " + p.ExitCode); }
    for (int i = 0; i < 50 && File.Exists(un); i++) Thread.Sleep(200); // it deletes itself a moment later; do not race it
  }
  static void CloseRunning() {
    EventWaitHandle quit;
    if (EventWaitHandle.TryOpenExisting(@"Local\VideoDownloader.Quit", out quit)) using (quit) quit.Set();
    Mutex m;
    for (int i = 0; i < 50 && Mutex.TryOpenExisting(@"Local\VideoDownloader.Running", out m); i++) { m.Dispose(); Thread.Sleep(200); }
    Thread.Sleep(500);
  }
  static void Unpack(string dir, Action<int> progress) {
    dir = dir.TrimEnd('\\') + "\\";
    using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip")) using (var zip = new ZipArchive(s)) {
      long total = Math.Max(1, zip.Entries.Sum(e => e.Length)), done = 0; var buf = new byte[1 << 20];
      foreach (var e in zip.Entries) {
        var file = Path.GetFullPath(Path.Combine(dir, e.FullName));
        if (!file.StartsWith(dir, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException(e.FullName);
        if (e.Name == "") continue;
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        using (var i = e.Open()) using (var o = File.Create(file)) { int n; while ((n = i.Read(buf, 0, buf.Length)) > 0) { o.Write(buf, 0, n); done += n; progress((int)(done * 100 / total)); } }
      }
    }
  }
  static int Uninstall(bool quiet) {
    var dir = AppDomain.CurrentDomain.BaseDirectory;
    if (!File.Exists(Path.Combine(dir, "files.txt"))) return 1;
    if (!quiet && MessageBox.Show("تشيل البرنامج؟ الفيديوهات اللي نزلت هتفضل موجودة.\n\nRemove the program? Your videos stay.", Name, MessageBoxButtons.YesNo) != DialogResult.Yes) return 0;
    CloseRunning();
    // only what the program put here: a video saved inside this folder must survive
    foreach (var f in File.ReadAllLines(Path.Combine(dir, "files.txt")).Concat(new[] { "jobs.json", "jobs.json.tmp", "settings.json" })) try { if (f != "uninstall.exe") File.Delete(Path.Combine(dir, f)); } catch { }
    foreach (var d in new[] { ".partial", ".window" }) try { Directory.Delete(Path.Combine(dir, d), true); } catch { }
    foreach (var d in new[] { "bin", "extension" }) try { Directory.Delete(Path.Combine(dir, d)); } catch { }
    RemoveLinks(Name, dir);
    Registry.CurrentUser.DeleteSubKeyTree(Key, false);
    Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del \"" + Path.Combine(dir, "uninstall.exe") + "\" & rd \"" + dir.TrimEnd('\\') + "\"") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath() });
    if (!quiet) MessageBox.Show("البرنامج اتشال.\nRemoved.", Name);
    return 0;
  }
}
