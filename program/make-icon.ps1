# Draws keypad.ico: a dark keypad with three dials and twelve keys, one of them lit.
Add-Type -AssemblyName System.Drawing
$sizes = 16, 24, 32, 48, 64, 256; $pngs = @()
foreach ($s in $sizes) {
  $b = New-Object Drawing.Bitmap $s, $s; $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'; $k = $s / 64.0
  function Add-Round($x, $y, $w, $h, $r, $c) {
    $p = New-Object Drawing.Drawing2D.GraphicsPath; $d = 2 * $r * $k; $x *= $k; $y *= $k; $w *= $k; $h *= $k
    $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90); $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90); $p.CloseFigure()
    $br = New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($c)); $g.FillPath($br, $p)
  }
  Add-Round 4 2 56 60 11 '#16191d'
  foreach ($i in 0..2) { Add-Round (10 + 16 * $i) 8 12 12 6 '#dfe3e6' }
  foreach ($r in 0..2) { foreach ($c in 0..2) { Add-Round (10 + 16 * $c) (24 + 12 * $r) 12 9 2.5 $(if ($r -eq 0 -and $c -eq 0) { '#4a90ff' } else { '#59626b' }) } }
  $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $pngs += , $m.ToArray(); $g.Dispose(); $b.Dispose()
}
$o = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $o
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count); $at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) { $n = [byte]($sizes[$i] % 256); $w.Write($n); $w.Write($n); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$at); $at += $pngs[$i].Length }
foreach ($p in $pngs) { $w.Write($p) }
[IO.File]::WriteAllBytes("$PSScriptRoot\keypad.ico", $o.ToArray())
