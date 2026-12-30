# Installs for real, downloads one short video, uninstalls, and reports. Close the program first.
# A copy already on this PC (in another folder) is hidden from the installer meanwhile, then registered again; its files are not touched.
param([string]$Log = "$PSScriptRoot\..\dist\test-install.log")
$ErrorActionPreference = 'Continue'
$app = "$env:SystemDrive\Azouz Downloader"; $api = 'http://127.0.0.1:8765/api'
$lnk = "$([Environment]::GetFolderPath('Desktop'))\Azouz Downloader.lnk"; $start = "$([Environment]::GetFolderPath('Programs'))\Azouz Downloader.lnk"
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoDownloader'
Set-Content $Log 'start' -Encoding utf8
function Say($t) { Add-Content $Log $t -Encoding utf8; Write-Host $t }
function Post($a, $b) { Invoke-RestMethod "$api/$a" -Method Post -ContentType 'application/json' -Body ($b | ConvertTo-Json) }
if (Test-Path $app) { Say 'STOP: already installed'; return }
$had = Test-Path $reg; if ($had) { reg export ($reg -replace '^HKCU:', 'HKCU') "$Log.reg" /y | Out-Null; if (-not (Test-Path "$Log.reg")) { Say 'STOP: could not save the registration'; return }; Remove-Item $reg }
$t = Get-Date
$p = Start-Process "$PSScriptRoot\..\dist\Azouz-Downloader-Setup.exe" '/quiet' -PassThru -Wait
Say "install exit $($p.ExitCode) in $([int]((Get-Date) - $t).TotalSeconds)s, files $((Get-ChildItem $app -Recurse -File).Count), desktop $(Test-Path $lnk), start menu $(Test-Path $start), registry $(Test-Path $reg)"
Say "access: $((Get-Acl $app).Access.IdentityReference -join ', ')"
Start-Process $lnk
for ($i = 0; $i -lt 40; $i++) { try { $s = Invoke-RestMethod "$api/jobs"; break } catch { Start-Sleep -Milliseconds 250 } }
Say "running: engine $($s.engine), saves to $($s.out), extension $($s.extension)"
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object CommandLine -like '*server.js*' | ForEach-Object { Say "node: $($_.ExecutablePath)" }
Post add @{ url = 'https://www.youtube.com/watch?v=jNQXAC9IVRw' } | Out-Null
Start-Sleep 3
Add-Type -AssemblyName System.Drawing
Add-Type 'using System;using System.Runtime.InteropServices;public class Shot{[StructLayout(LayoutKind.Sequential)]public struct R{public int L,T,Rt,B;}[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32.dll")]public static extern bool PrintWindow(IntPtr h,IntPtr d,uint f);}'
$w = Get-Process msedge, chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and (Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine -like '*\.window*' } | Select-Object -First 1
if ($w) {
  Say "window: $($w.ProcessName) '$($w.MainWindowTitle)'"
  $r = New-Object Shot+R; [void][Shot]::GetWindowRect($w.MainWindowHandle, [ref]$r)
  $b = New-Object Drawing.Bitmap ($r.Rt - $r.L), ($r.B - $r.T); $g = [Drawing.Graphics]::FromImage($b); $d = $g.GetHdc(); [void][Shot]::PrintWindow($w.MainWindowHandle, $d, 2); $g.ReleaseHdc($d); $b.Save([IO.Path]::ChangeExtension($Log, 'png'))
} else { Say 'window: NOT FOUND' }
for ($i = 0; $i -lt 60; $i++) { $j = @((Invoke-RestMethod "$api/jobs").jobs)[0]; if ($j.status -in 'done', 'error') { break }; Start-Sleep -Milliseconds 500 }
Say "download: $($j.title) $($j.status) $($j.total) $($j.error)"
$video = Get-ChildItem $s.out -Filter '*jNQXAC9IVRw*' | Select-Object -First 1; Say "file: $($video.FullName)"
Start-Process $lnk; Start-Sleep 1
Say "launchers after second click: $(@(Get-Process 'Azouz Downloader' -ErrorAction SilentlyContinue).Count)"
$p = Start-Process "$app\uninstall.exe" '/uninstall /quiet' -PassThru -Wait; Start-Sleep 4
Say "uninstall exit $($p.ExitCode), folder left $(Test-Path $app), desktop $(Test-Path $lnk), start menu $(Test-Path $start), registry $(Test-Path $reg), video kept $([bool]$video -and (Test-Path -LiteralPath $video.FullName))"
if (Test-Path $app) { Get-ChildItem $app -Recurse -Force | Select-Object -First 10 | ForEach-Object { Say "  left: $($_.FullName)" } }
if ($video) { Remove-Item -LiteralPath $video.FullName }
if ($had) { reg import "$Log.reg" 2>$null; Say "earlier copy registered again: $((Get-ItemProperty $reg).DisplayVersion) in $((Get-ItemProperty $reg).InstallLocation)"; Remove-Item "$Log.reg" }
Say 'END'
