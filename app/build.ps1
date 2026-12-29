# Builds "Azouz Downloader.exe" here and dist\Azouz-Downloader-Setup.exe, using the C# compiler that ships with Windows.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot; $csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"; $dist = "$root\dist"; $tmp = "$dist\tmp"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }; New-Item -ItemType Directory -Force "$tmp\bin" | Out-Null
Add-Type -AssemblyName System.Drawing
function New-Png($n) {
  $b = New-Object Drawing.Bitmap $n, $n; $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'; $g.ScaleTransform($n / 64, $n / 64)
  $p = New-Object Drawing.Drawing2D.GraphicsPath; $p.AddArc(2, 2, 28, 28, 180, 90); $p.AddArc(34, 2, 28, 28, 270, 90); $p.AddArc(34, 34, 28, 28, 0, 90); $p.AddArc(2, 34, 28, 28, 90, 90); $p.CloseFigure()
  $g.FillPath((New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(29, 78, 216))), $p)
  $w = New-Object Drawing.Pen ([Drawing.Color]::White), 6; $w.StartCap = 'Round'; $w.EndCap = 'Round'; $w.LineJoin = 'Round'
  $g.DrawLine($w, 32, 15, 32, 37); $g.DrawLines($w, [Drawing.PointF[]]@((New-Object Drawing.PointF 22, 28), (New-Object Drawing.PointF 32, 38), (New-Object Drawing.PointF 42, 28))); $g.DrawLine($w, 18, 49, 46, 49)
  $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); , $m.ToArray()
}
$sizes = 16, 32, 48, 256; $pngs = $sizes | ForEach-Object { , (New-Png $_) }
$w = New-Object IO.BinaryWriter ([IO.File]::Create("$tmp\app.ico")); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count); $at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) { $s = [byte]($sizes[$i] % 256); $w.Write($s); $w.Write($s); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$at); $at += $pngs[$i].Length }
$pngs | ForEach-Object { $w.Write([byte[]]$_) }; $w.Close()
[IO.File]::WriteAllBytes("$root\extension\icon.png", (New-Png 128))
function Build($out, $src, $more) { & $csc /nologo /codepage:65001 /optimize /target:winexe "/win32icon:$tmp\app.ico" /r:Microsoft.CSharp.dll /r:System.IO.Compression.dll "/out:$out" @more $src; if ($LASTEXITCODE) { throw "csc failed: $src" } }
Build "$root\Azouz Downloader.exe" "$PSScriptRoot\Launcher.cs" @()
Build "$tmp\uninstall.exe" "$PSScriptRoot\Setup.cs" @()

$node = "$root\bin\node.exe"; if (-not (Test-Path $node)) { $node = "$env:ProgramFiles\nodejs\node.exe" }
$files = [ordered]@{ 'uninstall.exe' = "$tmp\uninstall.exe"; 'bin/node.exe' = $node }
'Azouz Downloader.exe', 'server.js', 'i18n.js', 'index.html', 'confirm.html', 'steps.png', 'front.ps1', 'setup.ps1', 'LICENSES.txt', 'bin/yt-dlp.exe', 'bin/ffmpeg.exe', 'bin/ffprobe.exe' | ForEach-Object { $files[$_] = "$root\$_" }
Get-ChildItem "$root\extension" -File | ForEach-Object { $files["extension/$($_.Name)"] = $_.FullName }
[IO.File]::WriteAllLines("$tmp\files.txt", [string[]](@($files.Keys) + 'files.txt')); $files['files.txt'] = "$tmp\files.txt"
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open("$tmp\payload.zip", 'Create')
foreach ($k in $files.Keys) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $files[$k], $k, 'Optimal') }; $zip.Dispose()
Build "$dist\Azouz-Downloader-Setup.exe" "$PSScriptRoot\Setup.cs" @("/resource:$tmp\payload.zip,payload.zip")
Remove-Item $tmp -Recurse -Force
Get-Item "$dist\Azouz-Downloader-Setup.exe" | Select-Object Name, @{n = 'MB'; e = { [math]::Round($_.Length / 1MB) } }
