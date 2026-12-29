# Downloads yt-dlp and ffmpeg from the official yt-dlp GitHub releases into .\bin and checks their SHA-256.
$ErrorActionPreference = 'Stop'
$bin = Join-Path $PSScriptRoot 'bin'; $tmp = Join-Path $bin 'tmp'
New-Item -ItemType Directory -Force $tmp | Out-Null
function Get-Checked($base, $name, $sums) {
  $dest = Join-Path $tmp $name; $list = Join-Path $tmp $sums
  curl.exe -fL --retry 5 -o $list "$base/$sums"; if ($LASTEXITCODE) { throw "Download failed: $sums" }
  Write-Host "Downloading $name ..."
  curl.exe -fL --retry 5 -o $dest "$base/$name"; if ($LASTEXITCODE) { throw "Download failed: $name" }
  $line = Get-Content $list | Where-Object { ($_ -split '\s+')[1] -eq $name }
  if (-not $line -or (Get-FileHash $dest -Algorithm SHA256).Hash -ne ($line -split '\s+')[0]) { throw "Checksum mismatch: $name" }
  $dest
}
if (-not (Test-Path "$bin\ffmpeg.exe") -or -not (Test-Path "$bin\ffprobe.exe")) {
  $zip = Get-Checked 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest' 'ffmpeg-master-latest-win64-gpl.zip' 'checksums.sha256'
  Expand-Archive $zip $tmp -Force
  Get-ChildItem $tmp -Recurse -Include ffmpeg.exe, ffprobe.exe | Move-Item -Destination $bin -Force
}
$exe = Get-Checked 'https://github.com/yt-dlp/yt-dlp/releases/latest/download' 'yt-dlp.exe' 'SHA2-256SUMS'
Move-Item $exe "$bin\yt-dlp.exe" -Force
Remove-Item $tmp -Recurse -Force
Write-Host 'Done.'
