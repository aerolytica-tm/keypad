using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
namespace KeyPadApp;

/// One thing a key opens. Mods and Key are what the keypad sends (Windows' own numbers).
record OpenItem(string Where, uint Mods, uint Key, string Kind, string Target);

/// Listens for the key presses the keypad sends for "Open something" and opens the right thing.
sealed class Launcher : NativeWindow, IDisposable
{
    [DllImport("user32.dll", SetLastError = true)] static extern bool RegisterHotKey(IntPtr w, int id, uint mods, uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr w, int id);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    readonly Dictionary<int, OpenItem> items = [];
    public Action<string>? Failed;

    public Launcher() => CreateHandle(new CreateParams());

    /// Returns the places whose key press another program has already taken.
    public List<string> Set(IEnumerable<OpenItem> list)
    {
        foreach (var id in items.Keys) UnregisterHotKey(Handle, id);
        items.Clear();
        var taken = new List<string>(); int n = 1;
        foreach (var o in list)
        {
            if (o.Mods == 0 || o.Key is < 0x7C or > 0x87) continue;      // only F13 to F24 with Ctrl, Shift or Alt
            if (RegisterHotKey(Handle, n, o.Mods | 0x4000, o.Key)) items[n++] = o; else taken.Add(o.Where);
        }
        return taken;
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == 0x312 && items.TryGetValue((int)m.WParam, out var o)) _ = Pressed(o);
        base.WndProc(ref m);
    }

    async Task Pressed(OpenItem o)
    {
        // Some programs start differently while Ctrl, Shift or Alt is down, so wait for the keypad to let go.
        for (int i = 0; i < 60 && new[] { 0x10, 0x11, 0x12 }.Any(k => GetAsyncKeyState(k) < 0); i++) await Task.Delay(15);
        try { Open(o.Kind, o.Target); } catch (Exception e) { Failed?.Invoke(e.Message); }
    }

    public static void Open(string kind, string target)
    {
        target = target.Trim();
        ProcessStartInfo p;
        if (kind == "web")
        {
            if (!target.Contains("://")) target = "https://" + target;
            if (!Uri.TryCreate(target, UriKind.Absolute, out var u) || (u.Scheme != "http" && u.Scheme != "https")) throw new Exception($"{target} isn't a website address");
            p = new(u.AbsoluteUri);
        }
        else if (kind == "file")
        {
            target = target.Trim('"');
            if (!Path.IsPathFullyQualified(target)) throw new Exception($"{target} isn't a full file or folder path");
            if (!File.Exists(target) && !Directory.Exists(target)) throw new Exception($"{target} can't be found");
            p = new(target) { WorkingDirectory = Path.GetDirectoryName(target) ?? "" };
        }
        else if (kind == "app") p = new("shell:AppsFolder\\" + target);
        else throw new Exception("Nothing is chosen to open");
        p.UseShellExecute = true;
        try { using var _ = Process.Start(p); }
        catch (System.ComponentModel.Win32Exception e) when (e.NativeErrorCode == 1223) { }   // the user said no to Windows' own question
        catch (System.ComponentModel.Win32Exception) { throw new Exception($"Windows couldn't open {(kind == "app" ? "that app" : target)}"); }
    }

    /// Everything in the Start menu's list of apps.
    public static List<object> Apps()
    {
        var found = new List<object>();
        var t = new Thread(() =>
        {
            try
            {
                dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application")!)!;
                foreach (dynamic i in shell.NameSpace("shell:AppsFolder").Items()) found.Add(new { name = (string)i.Name, id = (string)i.Path });
            }
            catch { }
        });
        t.SetApartmentState(ApartmentState.STA); t.Start(); t.Join(15000);
        return found;
    }

    public void Dispose() { Set([]); DestroyHandle(); }
}
