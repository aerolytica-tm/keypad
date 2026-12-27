using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace KeyPadApp;

/// Finds the keypad (1189:8840, first interface) and passes messages to and from it.
sealed class Hid : IDisposable
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint how, uint flags, IntPtr template);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    static extern int CM_Get_Device_Interface_List_SizeW(out int len, ref Guid cls, string? id, int flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    static extern int CM_Get_Device_Interface_ListW(ref Guid cls, string? id, char[] buf, int len, int flags);

    public event Action<byte[]>? Received;
    FileStream? pad; string? path;
    readonly SemaphoreSlim sending = new(1, 1);

    public static string? Find()
    {
        var hid = new Guid("4d1e55b2-f16f-11cf-88cb-001111000030");
        if (CM_Get_Device_Interface_List_SizeW(out int len, ref hid, null, 0) != 0 || len < 2) return null;
        var buf = new char[len];
        if (CM_Get_Device_Interface_ListW(ref hid, null, buf, len, 0) != 0) return null;
        return new string(buf).Split('\0').FirstOrDefault(p => p.Contains("vid_1189&pid_8840&mi_00", StringComparison.OrdinalIgnoreCase));
    }

    public void Open()
    {
        var now = Find() ?? throw new IOException("The keypad isn't connected");
        if (pad != null && now == path) return;
        Close();
        var h = CreateFile(now, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
        if (h.IsInvalid) throw new IOException("Windows wouldn't open the keypad. Unplug it, plug it back in and try again");
        // Buffer size 1: with a larger one .NET keeps the message to itself and never sends it.
        var fs = new FileStream(h, FileAccess.ReadWrite, 1, true);
        pad = fs; path = now;
        _ = Listen(fs);
    }

    async Task Listen(FileStream fs)
    {
        var buf = new byte[65];
        try { while (true) { int n = await fs.ReadAsync(buf); if (n > 0) Received?.Invoke(buf[..n]); } }
        catch { if (pad == fs) Close(); }
    }

    /// Only the messages this program needs. In particular the keypad's hidden update command (EF EF) can't be sent.
    public static bool Allowed(byte[] m) => m.Length is > 2 and <= 65 && m[0] == 3 && (m[1] is 0xFA or 0xFB or 0xFD or 0xFE or 0xAA);

    public async Task Send(byte[] message)
    {
        if (!Allowed(message)) throw new IOException("That message isn't allowed");
        var fs = pad ?? throw new IOException("The keypad isn't connected");
        var all = new byte[65]; message.CopyTo(all, 0);
        await sending.WaitAsync();
        try { using var limit = new CancellationTokenSource(2000); await fs.WriteAsync(all, limit.Token); }
        catch (Exception e) when (e is OperationCanceledException or IOException or ObjectDisposedException) { Close(); throw new IOException("The keypad stopped answering"); }
        finally { sending.Release(); }
    }

    public void Close() { var fs = pad; pad = null; path = null; try { fs?.SafeFileHandle.Close(); } catch { } }
    public void Dispose() => Close();
}
