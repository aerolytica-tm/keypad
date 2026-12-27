using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Win32;
namespace KeyPadApp;

static class Program
{
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

    [STAThread]
    static void Main(string[] args)
    {
        string? After(string flag) { int i = Array.IndexOf(args, flag); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }
        var practice = After("--practice");                 // the KeyPad folder: use a pretend keypad (for testing)
        var data = After("--data") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "KeyPad");
        var name = "KeyPad-" + (practice == null ? "main" : "practice");
        using var one = new Mutex(true, name, out bool first);
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-show");
        if (!first) { AllowSetForegroundWindow(-1); show.Set(); return; }
        ApplicationConfiguration.Initialize();
        var app = new App(new Store(data), practice, After("--address-file"));
        ThreadPool.RegisterWaitForSingleObject(show, (_, _) => app.OnUi(app.ShowWindow), null, -1, false);
        if (!args.Contains("--hidden")) app.ShowWindow();
        Application.Run();
        app.Dispose(); GC.KeepAlive(one);
    }
}

sealed class App : IDisposable
{
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr w, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    readonly Store store; readonly string? practice; readonly Server server; readonly Hid hid = new(); readonly Launcher launcher = new();
    readonly NotifyIcon tray; readonly Control ui = new(); readonly System.Windows.Forms.Timer watch = new() { Interval = 1000 };
    readonly ToolStripMenuItem startItem = new("Start with Windows");
    bool connected;

    public App(Store store, string? practice, string? addressFile)
    {
        this.store = store; this.practice = practice; _ = ui.Handle;
        using var pic = typeof(App).Assembly.GetManifestResourceStream("keypad.ico")!;
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open KeyPad", null, (_, _) => ShowWindow());
        startItem.Click += (_, _) => { Startup = !Startup; server!.Tell(new { @event = "startup", on = Startup }); };
        menu.Items.Add(startItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit", null, (_, _) => Application.Exit());
        menu.Opening += (_, _) => startItem.Checked = Startup;
        tray = new NotifyIcon { Icon = new Icon(pic, SystemInformation.SmallIconSize), Text = "KeyPad", ContextMenuStrip = menu, Visible = true };
        tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) ShowWindow(); };
        launcher.Failed = why => { server!.Tell(new { @event = "openFailed", why }); tray.ShowBalloonTip(5000, "KeyPad couldn't open that", why, ToolTipIcon.Warning); };
        hid.Received += b => server!.Tell(new { @event = "input", hex = Convert.ToHexString(b) });
        server = new Server(Answer, practice);
        if (addressFile != null) File.WriteAllText(addressFile, server.Address);
        try { if (store.Read("opens.json") is { } o) launcher.Set(JsonSerializer.Deserialize<List<OpenItem>>(o)!); } catch (JsonException) { store.SetAside("opens.json"); }
        connected = practice != null || Hid.Find() != null;
        watch.Tick += (_, _) => { if (practice != null) return; var now = Hid.Find() != null; if (now != connected) { connected = now; if (!now) hid.Close(); server.Tell(new { @event = "pad", connected }); } };
        watch.Start();
    }

    public void OnUi(Action a) => ui.BeginInvoke(a);
    Task<T> Ui<T>(Func<T> f) => ui.InvokeAsync(f);

    bool Startup
    {
        get { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue("KeyPad") is string; }
        set { using var k = Registry.CurrentUser.CreateSubKey(RunKey); if (value) k.SetValue("KeyPad", $"\"{Environment.ProcessPath}\" --hidden"); else k.DeleteValue("KeyPad", false); }
    }

    /// The window is Microsoft Edge without its tabs and address bar, kept separate from the user's own browsing.
    public void ShowWindow()
    {
        if (server.PageOpen)
        {
            var w = Process.GetProcessesByName("msedge").FirstOrDefault(p => { try { return p.MainWindowTitle == "KeyPad"; } catch { return false; } });
            if (w != null) { if (IsIconic(w.MainWindowHandle)) ShowWindow(w.MainWindowHandle, 9); SetForegroundWindow(w.MainWindowHandle); return; }
        }
        var edge = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe", "", null) as string;
        if (edge == null || !File.Exists(edge)) { MessageBox.Show("KeyPad needs Microsoft Edge to show its window, and it couldn't be found.", "KeyPad"); return; }
        var p = new ProcessStartInfo(edge) { UseShellExecute = false };
        foreach (var a in new[] { "--app=" + server.Address, "--user-data-dir=" + Path.Combine(store.Folder, "window"), "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-extensions", "--window-size=1376,960" }) p.ArgumentList.Add(a);
        Process.Start(p)?.Dispose();
    }

    T? Dialog<T>(Func<IWin32Window, T?> show) where T : class
    {
        using var front = new Form { TopMost = true, ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None, Size = new(1, 1), StartPosition = FormStartPosition.CenterScreen, Opacity = 0 };
        front.Show(); front.Activate(); return show(front);
    }

    async Task<object?> Answer(string op, JsonElement q)
    {
        string S(string n) => q.GetProperty(n).GetString() ?? "";
        switch (op)
        {
            case "load":
                return new { settings = store.Read("settings.json"), connected, startup = Startup, practice = practice != null, keyboard = ((long)GetKeyboardLayout(0) & 0xffff) == 0x409 ? "us" : "uk" };
            case "save": store.Write("settings.json", S("text")); return true;
            case "setAside": store.SetAside("settings.json"); return true;
            case "opens":
                var list = JsonSerializer.Deserialize<List<OpenItem>>(q.GetProperty("list").GetRawText())!;
                store.Write("opens.json", JsonSerializer.Serialize(list)); return await Ui(() => launcher.Set(list));
            case "hidOpen": hid.Open(); return true;
            case "hidSend": await hid.Send(Convert.FromHexString(S("hex"))); return true;
            case "addCopy": return store.AddCopy(S("text"));
            case "copies": return store.ListCopies();
            case "readCopy": return store.ReadCopy(S("name"));
            case "apps": return await Task.Run(Launcher.Apps);
            case "exists": return File.Exists(S("path")) || Directory.Exists(S("path"));
            case "run": await Ui(() => { Launcher.Open(S("kind"), S("target")); return true; }); return true;
            case "startup": Startup = q.GetProperty("on").GetBoolean(); return Startup;
            case "pickFile": return await Ui(() => Dialog(o => { using var d = new OpenFileDialog { Title = "Choose a file to open", DereferenceLinks = false }; return d.ShowDialog(o) == DialogResult.OK ? d.FileName : null; }));
            case "pickFolder": return await Ui(() => Dialog(o => { using var d = new FolderBrowserDialog { Description = "Choose a folder to open", UseDescriptionForTitle = true }; return d.ShowDialog(o) == DialogResult.OK ? d.SelectedPath : null; }));
            case "export":
                return await Ui(() => Dialog(o => { using var d = new SaveFileDialog { Title = "Save this setup", FileName = S("name"), Filter = "KeyPad setup|*.keypad.json" }; if (d.ShowDialog(o) != DialogResult.OK) return null; File.WriteAllText(d.FileName, S("text")); return d.FileName; }));
            case "import":
                return await Ui(() => Dialog(o => { using var d = new OpenFileDialog { Title = "Open a setup", Filter = "KeyPad setup|*.json" }; if (d.ShowDialog(o) != DialogResult.OK) return null; if (new FileInfo(d.FileName).Length > 1_000_000) throw new Exception("That file is too big to be a KeyPad setup"); return File.ReadAllText(d.FileName); }));
            default: throw new Exception("Unknown request");
        }
    }

    public void Dispose() { watch.Stop(); tray.Visible = false; tray.Dispose(); launcher.Dispose(); hid.Dispose(); }
}
