# Writes a saved profile to the keypad (longer-text firmware only), reads it back and compares.
# Uses the app's own code to work out the messages. Can only send key settings, never the update command.
param([Parameter(Mandatory)][string]$ProfileFile)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$src = Get-Content "$PSScriptRoot\read-keypad.ps1" -Raw
$cs = [regex]::Match($src, "(?s)Add-Type -TypeDefinition @'\r?\n(.*?)\r?\n'@").Groups[1].Value
$cs = $cs.Replace('public void Dispose()', @'
public void Write(byte[] m) {
    bool key = m[1]==0xfe && m[2]>=1 && m[2]<=24 && m[3]>=1 && m[3]<=3;
    bool end = (m[1]==0xaa && m[2]==0xaa) || (m[1]==0xfd && m[2]==0xfe && m[3]==0xff);
    if (m.Length > 65 || m[0] != 3 || !(key || end)) throw new InvalidOperationException("Refused: not a key setting");
    var msg = new byte[65]; Array.Copy(m, msg, m.Length);
    if (!fs.WriteAsync(msg, 0, 65).Wait(2000)) throw new TimeoutException("The keypad did not accept the message");
  }
  public void Dispose()
'@)
Add-Type -TypeDefinition $cs
function ConvertTo-Bytes([string]$hex) { ,[byte[]]($hex -split '\s+' | Where-Object { $_ } | ForEach-Object { [Convert]::ToByte($_, 16) }) }
$tail = [regex]::Match($src, "\`$tail = '([^']+)'").Groups[1].Value
$dev = @(Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like 'HID\VID_1189&PID_8840&MI_00\*' })
if ($dev.Count -ne 1) { throw "Expected one keypad, found $($dev.Count)" }
$pad = New-Object PadReader ('\\?\' + ($dev[0].InstanceId -replace '\\', '#') + '#{4d1e55b2-f16f-11cf-88cb-001111000030}')
$tmp = [IO.Path]::GetTempFileName()
# Prints the messages still needed to make the keypad match the profile. No output means it matches.
$js = "const fs=require('fs'),P=require('./protocol.js'),D=require('./device.js');const L=JSON.parse(fs.readFileSync(process.argv[1],'utf8').replace(/^\uFEFF/,''));const r=D.plan(P.cleanProfile(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))),L);if(r.blocked.length)throw new Error('blocked');for(const c of r.changes)for(const m of c.messages)console.log(Buffer.from(m).toString('hex').match(/../g).join(' '))"
function Get-Needed {
  $layers = foreach ($n in 1..3) { , @($pad.Query((ConvertTo-Bytes ('03 fa 0c 03 {0:x2} {1}' -f $n, $tail)), 600) | Where-Object { $_ -like '03-FA*' }) }
  if (($layers | ForEach-Object { $_.Count } | Measure-Object -Sum).Sum -ne 63) { throw 'The keypad did not report all 63 settings' }
  [IO.File]::WriteAllText($tmp, (ConvertTo-Json @($layers) -Depth 4))
  Push-Location $root; try { $out = @(node -e $js $tmp $ProfileFile); if ($LASTEXITCODE) { throw 'Could not work out the messages' } } finally { Pop-Location }
  , $out
}
try {
  $who = @($pad.Query((ConvertTo-Bytes '03 fb fb fb'), 600))[0]
  if ($who -notlike '03-FB-0C-03-4B-50*') { throw 'This is not the longer-text firmware' }
  $need = Get-Needed
  "Messages to send: $($need.Count)"
  foreach ($l in $need) { $pad.Write((ConvertTo-Bytes $l)); Start-Sleep -Milliseconds 50 }
  Start-Sleep -Milliseconds 500
  $left = Get-Needed
  if ($left.Count) { "NOT CONFIRMED: $($left.Count) messages still needed" } else { 'All settings in the profile are on the keypad and read back correctly.' }
} finally { $pad.Dispose(); Remove-Item $tmp }
