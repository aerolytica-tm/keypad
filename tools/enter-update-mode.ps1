# Sends the maker's hidden update-mode command (03 EF EF) once, then watches what appears on USB.
# Without -Send it only checks that the keypad answers and its settings can be read.
# READ firmware/README.md FIRST. It worked on one keypad with board AX-@12key_VT3_V20. On another it could do anything.
param([switch]$Send)
$ErrorActionPreference = 'Stop'
$src = Get-Content "$PSScriptRoot\read-keypad.ps1" -Raw
$cs = [regex]::Match($src, "(?s)Add-Type -TypeDefinition @'\r?\n(.*?)\r?\n'@").Groups[1].Value
$cs = $cs.Replace('public void Dispose()', @'
public void EnterUpdateMode() {
    var msg = new byte[65]; msg[0] = 3; msg[1] = 0xef; msg[2] = 0xef;
    if (!fs.WriteAsync(msg, 0, 65).Wait(2000)) throw new TimeoutException("The keypad did not accept the message");
  }
  public void Dispose()
'@)
Add-Type -TypeDefinition $cs
function ConvertTo-Bytes([string]$hex) { ,[byte[]]($hex -split '\s+' | Where-Object { $_ } | ForEach-Object { [Convert]::ToByte($_, 16) }) }
$tail = [regex]::Match($src, "\`$tail = '([^']+)'").Groups[1].Value
function Get-Usb { @(Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match '^(USB|USBSTOR|SCSI|HID)\\' } | ForEach-Object { "$($_.InstanceId)  [$($_.FriendlyName), $($_.Status)]" }) }
$dev = @(Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like 'HID\VID_1189&PID_8840&MI_00\*' })
if ($dev.Count -ne 1) { throw "Expected one keypad, found $($dev.Count)" }
$pad = New-Object PadReader ('\\?\' + ($dev[0].InstanceId -replace '\\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}')
try {
  $now = @(1..3 | ForEach-Object { $pad.Query((ConvertTo-Bytes ('03 fa 0c 03 {0:x2} {1}' -f $_, $tail)), 600) } | Where-Object { $_ -like '03-FA*' })
  "Read $($now.Count) settings"
  if ($now.Count -ne 63) { throw 'The keypad did not report all 63 settings, so nothing was sent' }
  if (-not $Send) { 'Check only. Nothing was sent.'; return }
  $before = Get-Usb
  # The keypad restarts so fast that Windows can report the send as failed.
  try { $pad.EnterUpdateMode(); "Sent 03 EF EF at $(Get-Date -Format 'HH:mm:ss')" } catch { "Windows reported a send error, which is normal if the keypad restarted: $($_.Exception.Message)" }
} finally { $pad.Dispose() }
$last = ''
foreach ($i in 1..15) {
  Start-Sleep -Seconds 1
  $diff = @(Compare-Object $before (Get-Usb) | ForEach-Object { "  $(if ($_.SideIndicator -eq '=>') { 'NEW ' } else { 'GONE' }) $($_.InputObject)" }) -join "`n"
  if ($diff -ne $last) { "After about ${i} s:"; $(if ($diff) { $diff } else { '  back to how it was' }); $last = $diff }
}
if (-not $last) { 'Nothing changed on USB in 15 seconds.' }
Get-Volume | Where-Object DriveType -eq 'Removable' | Format-Table DriveLetter, FileSystemLabel, Size | Out-String
