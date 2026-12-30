# Builds "Azouz Downloader.exe" here and dist\Azouz-Downloader-Setup.exe, using the C# compiler that ships with Windows.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot; $csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"; $dist = "$root\dist"; $tmp = "$dist\tmp"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }; New-Item -ItemType Directory -Force "$tmp\bin" | Out-Null
Add-Type -AssemblyName System.Drawing
# The name in square Kufic on a 9 x 9 grid. Small sizes keep strokes wider than gaps, so the word survives.
$grid = '100000111', '000000100', '111111111', '100000000', '100010111', '100000101', '100010111', '100010001', '101110111'
function New-Png($n) {
  $b = New-Object Drawing.Bitmap $n, $n; $g = [Drawing.Graphics]::FromImage($b)
  $at = switch ($n) { 16 { 1, 3, 4, 6, 7, 9, 10, 12, 13, 15 } 32 { 2, 6, 8, 12, 14, 18, 20, 24, 26, 30 } default { $u = [math]::Floor($n * 6 / 64); $m = ($n - 9 * $u) / 2; 0..9 | ForEach-Object { [int]($m + $_ * $u) } } }
  $d = [int]($n / 4); $p = New-Object Drawing.Drawing2D.GraphicsPath; $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($n - $d, 0, $d, $d, 270, 90); $p.AddArc($n - $d, $n - $d, $d, $d, 0, 90); $p.AddArc(0, $n - $d, $d, $d, 90, 90); $p.CloseFigure()
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'Half'; $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(0, 124, 120))), $p); $g.SmoothingMode = 'None'
  for ($y = 0; $y -lt 9; $y++) { for ($x = 0; $x -lt 9; $x++) { if ($grid[$y][$x] -eq '1') { $g.FillRectangle([Drawing.Brushes]::White, $at[$x], $at[$y], $at[$x + 1] - $at[$x], $at[$y + 1] - $at[$y]) } } }
  $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); , $m.ToArray()
}
$sizes = 16, 24, 32, 48, 256; $pngs = $sizes | ForEach-Object { , (New-Png $_) }
$w = New-Object IO.BinaryWriter ([IO.File]::Create("$tmp\app.ico")); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count); $at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) { $s = [byte]($sizes[$i] % 256); $w.Write($s); $w.Write($s); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$at); $at += $pngs[$i].Length }
$pngs | ForEach-Object { $w.Write([byte[]]$_) }; $w.Close()
[IO.File]::WriteAllBytes("$root\extension\icon.png", (New-Png 128))
function Build($out, $src, $more) { & $csc /nologo /codepage:65001 /optimize /target:winexe "/win32icon:$tmp\app.ico" /r:Microsoft.CSharp.dll /r:System.IO.Compression.dll "/out:$out" @more $src; if ($LASTEXITCODE) { throw "csc failed: $src" } }
Build "$root\Azouz Downloader.exe" "$PSScriptRoot\Launcher.cs" @()
Build "$tmp\uninstall.exe" "$PSScriptRoot\Setup.cs" @()

$node = "$root\bin\node.exe"; if (-not (Test-Path $node)) { $node = "$env:ProgramFiles\nodejs\node.exe" }
$files = [ordered]@{ 'uninstall.exe' = "$tmp\uninstall.exe"; 'bin/node.exe' = $node }
'Azouz Downloader.exe', 'server.js', 'i18n.js', 'rubik.woff2', 'index.html', 'confirm.html', 'steps.png', 'front.ps1', 'setup.ps1', 'LICENSES.txt', 'bin/yt-dlp.exe', 'bin/ffmpeg.exe', 'bin/ffprobe.exe' | ForEach-Object { $files[$_] = "$root\$_" }
Get-ChildItem "$root\extension" -File | ForEach-Object { $files["extension/$($_.Name)"] = $_.FullName }
[IO.File]::WriteAllLines("$tmp\files.txt", [string[]](@($files.Keys) + 'files.txt')); $files['files.txt'] = "$tmp\files.txt"
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open("$tmp\payload.zip", 'Create')
foreach ($k in $files.Keys) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $files[$k], $k, 'Optimal') }; $zip.Dispose()
Build "$dist\Azouz-Downloader-Setup.exe" "$PSScriptRoot\Setup.cs" @("/resource:$tmp\payload.zip,payload.zip")
Remove-Item $tmp -Recurse -Force
Get-Item "$dist\Azouz-Downloader-Setup.exe" | Select-Object Name, @{n = 'MB'; e = { [math]::Round($_.Length / 1MB) } }
