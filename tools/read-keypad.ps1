# Asks the keypad for its details and, with -Layers, its current key setup.
# Sends only the two read queries (03 fb and 03 fa). It never sends a write or save command.
param([switch]$Layers, [string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.IO; using System.Runtime.InteropServices; using System.Threading.Tasks; using Microsoft.Win32.SafeHandles;
public class PadReader : IDisposable {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr sec, uint d, uint f, IntPtr t);
  FileStream fs; Task<int> pending; byte[] buf = new byte[65];
  public PadReader(string path) {
    var h = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
    if (h.IsInvalid) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    // Buffer size 1: with 65, .NET holds the message in its own buffer and never sends it.
    fs = new FileStream(h, FileAccess.ReadWrite, 1, true);
  }
  public List<string> Query(byte[] q, int quietMs) {
    if (q.Length > 65 || q[0] != 3 || (q[1] != 0xfb && q[1] != 0xfa)) throw new InvalidOperationException("Only read queries are allowed");
    var got = new List<string>(); var msg = new byte[65]; Array.Copy(q, msg, q.Length);
    if (pending == null) pending = fs.ReadAsync(buf, 0, 65);
    if (!fs.WriteAsync(msg, 0, 65).Wait(2000)) throw new TimeoutException("The keypad did not accept the query");
    while (pending.Wait(quietMs)) { got.Add(BitConverter.ToString(buf, 0, pending.Result)); pending = fs.ReadAsync(buf, 0, 65); }
    return got;
  }
  public void Dispose() { fs.SafeFileHandle.Close(); }
}
'@
function ConvertTo-Bytes([string]$hex) { ,[byte[]]($hex -split '\s+' | Where-Object { $_ } | ForEach-Object { [Convert]::ToByte($_, 16) }) }
$who = ConvertTo-Bytes '03 fb fb fb 02 06 2c d0 80 00 dc cf 80 00 cc d2 21 01 e0 cf 80 00 2c d0 80 00 00 00 00 00 d0 0d 48 00 fc cf 80 00 c0 61 bc 06 38 d0 80 00 70 f5 1e 62 98 da 11 62 0c 80 00 00 48 09 00 06 ff ff ff'
$tail = '06 00 cc 80 00 c0 cc 80 00 7c f2 02 69 00 00 00 00 4d 00 14 06 c0 cc 80 00 49 01 00 00 06 01 00 00 00 00 00 00 b0 cc 80 00 40 cd 80 00 88 05 00 06 c0 0a 10 06 e0 cc 80 00 c7 b6 48'
$dev = @(Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like 'HID\VID_1189&PID_8840&MI_00\*' })
if ($dev.Count -ne 1) { throw "Expected one keypad, found $($dev.Count)" }
$pad = New-Object PadReader ('\\?\' + ($dev[0].InstanceId -replace '\\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}')
try {
  $info = @($pad.Query($who, 1000))
  "Details: $($info.Count) replies"; $info
  if (-not $Layers) { return }
  $id = @($info | Where-Object { $_ -like '03-FB*' })
  if (-not $id) { throw 'No usable details reply, so the layers were not requested' }
  $b = $id[0] -split '-' | ForEach-Object { [Convert]::ToByte($_, 16) }
  if ($b[2] -ne 12 -or $b[3] -ne 3) { throw "Expected 12 keys and 3 dials, keypad says $($b[2]) and $($b[3])" }
  $result = [ordered]@{ device = '1189:8840'; readAt = (Get-Date).ToString('o'); details = $info; layers = @() }
  foreach ($n in 1..3) {
    $q = ConvertTo-Bytes ('03 fa {0:x2} {1:x2} {2:x2} {3}' -f $b[2], $b[3], $n, $tail)
    $r = @($pad.Query($q, 1000)); "Layer ${n}: $($r.Count) replies"; $r
    $result.layers += , $r
  }
  if ($Out) {
    if (Test-Path $Out) { throw "$Out already exists" }
    [IO.File]::WriteAllText($Out, ($result | ConvertTo-Json -Depth 5)); "Saved $Out"
  }
} finally { $pad.Dispose() }
