# Presses the real installer's buttons on this PC: update, already installed, damaged copy, clean reinstall. Keeps the user's list.
$dist = "$PSScriptRoot\..\dist"; $log = "$dist\test-ui.log"; Set-Content $log 'start' -Encoding utf8
function Say($t) { Add-Content $log $t -Encoding utf8; Write-Host $t }
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public class U{public delegate bool D(IntPtr h,IntPtr l);[StructLayout(LayoutKind.Sequential)]public struct R{public int L,T,Rt,B;}
[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,out R r);[DllImport("user32.dll")]public static extern bool PrintWindow(IntPtr h,IntPtr d,uint f);
[DllImport("user32.dll")]public static extern bool EnumChildWindows(IntPtr h,D d,IntPtr l);[DllImport("user32.dll")]public static extern bool EnumWindows(D d,IntPtr l);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);[DllImport("user32.dll")]public static extern IntPtr GetDlgItem(IntPtr h,int i);
[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,StringBuilder s);[DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);
public static string Text(IntPtr h){var s=new StringBuilder(400);SendMessage(h,13,(IntPtr)400,s);return s.ToString().Replace("\n"," / ").Replace("\r","");}
public static string Kids(IntPtr h){var o=new List<string>();EnumChildWindows(h,(c,l)=>{if(IsWindowVisible(c)&&Text(c)!="")o.Add(Text(c));return true;},IntPtr.Zero);return string.Join(" | ",o);}
public static bool Click(IntPtr h,string t){var r=false;EnumChildWindows(h,(c,l)=>{if(IsWindowVisible(c)&&Text(c)==t){PostMessage(c,0xF5,IntPtr.Zero,IntPtr.Zero);r=true;return false;}return true;},IntPtr.Zero);return r;}
public static IntPtr Dialog(uint pid){var r=IntPtr.Zero;EnumWindows((c,l)=>{uint p;GetWindowThreadProcessId(c,out p);var s=new StringBuilder(50);GetClassName(c,s,50);if(p==pid&&s.ToString()=="#32770"&&IsWindowVisible(c)){r=c;return false;}return true;},IntPtr.Zero);return r;}}
'@
function Open-Setup { $p = Start-Process "$dist\Azouz-Downloader-Setup.exe" -PassThru; for ($i = 0; $i -lt 40 -and $p.MainWindowHandle -eq 0; $i++) { Start-Sleep -Milliseconds 100; $p.Refresh() }; Start-Sleep -Milliseconds 500; $p }
function Save-Shot($p, $n) { $r = New-Object U+R; [void][U]::GetWindowRect($p.MainWindowHandle, [ref]$r); $m = New-Object Drawing.Bitmap ($r.Rt - $r.L), ($r.B - $r.T); $g = [Drawing.Graphics]::FromImage($m); $c = $g.GetHdc(); [void][U]::PrintWindow($p.MainWindowHandle, $c, 2); $g.ReleaseHdc($c); $m.Save("$dist\test-ui-$n.png") }
function Answer($p, $button) { for ($i = 0; $i -lt 40; $i++) { $d = [U]::Dialog($p.Id); if ($d -ne [IntPtr]::Zero) { Start-Sleep -Milliseconds 500; $t = [U]::Kids($d); [void][U]::PostMessage([U]::GetDlgItem($d, $button), 0xF5, [IntPtr]::Zero, [IntPtr]::Zero); return $t }; Start-Sleep -Milliseconds 100 }; 'NO DIALOG' }
function Version { (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoDownloader' -ErrorAction SilentlyContinue).DisplayVersion }
function Jobs { for ($i = 0; $i -lt 40; $i++) { try { return @((Invoke-RestMethod http://127.0.0.1:8765/api/jobs).jobs).Count } catch { Start-Sleep -Milliseconds 250 } }; 'down' }
$app = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoDownloader').InstallLocation; New-Item -ItemType Directory -Force "$dist\backup" | Out-Null; Copy-Item "$app\jobs.json", "$app\settings.json" "$dist\backup"

$p = Open-Setup; Say "1 older installed: $([U]::Kids($p.MainWindowHandle))"
Say "  press update: $([U]::Click($p.MainWindowHandle, 'تحديث'))"; [void]$p.WaitForExit(30000); Start-Sleep 1; Say "  version $(Version), jobs $(Jobs)"
$p = Open-Setup; Say "2 same version: $([U]::Kids($p.MainWindowHandle))"; Save-Shot $p 'installed'
Say "  press open: $([U]::Click($p.MainWindowHandle, 'افتح البرنامج')), setup closed $($p.WaitForExit(5000)), programs $(@(Get-Process 'Azouz Downloader').Count)"
Rename-Item "$app\confirm.html" 'x.html'; $p = Open-Setup; Say "3 file missing: $([U]::Kids($p.MainWindowHandle))"; Stop-Process $p.Id; Rename-Item "$app\x.html" 'confirm.html'
$p = Open-Setup; [void][U]::Click($p.MainWindowHandle, 'امسح القديم ونزّله من جديد'); Start-Sleep -Milliseconds 500; Say "4 asks in the window: $([U]::Kids($p.MainWindowHandle))"; Save-Shot $p 'redo'
[void][U]::Click($p.MainWindowHandle, 'رجوع'); Start-Sleep -Milliseconds 400; Say "  back: $([U]::Kids($p.MainWindowHandle))"
[void][U]::Click($p.MainWindowHandle, 'امسح القديم ونزّله من جديد'); Start-Sleep -Milliseconds 400
Say "  press change: $([U]::Click($p.MainWindowHandle, 'غيّر المكان')), folder window: $(Answer $p 1)"; Start-Sleep 1
Say "  press remove and install: $([U]::Click($p.MainWindowHandle, 'امسح وسطّب من جديد'))"; Start-Sleep -Milliseconds 700; Say "  while working: $([U]::Kids($p.MainWindowHandle))"; Save-Shot $p 'working'
Say "  finished by itself: $($p.WaitForExit(40000))"; Start-Sleep 1; Say "  version $(Version), jobs $(Jobs) (0 = clean)"
# put the user's list back
$q = $null; if ([Threading.EventWaitHandle]::TryOpenExisting('Local\VideoDownloader.Quit', [ref]$q)) { [void]$q.Set(); $q.Dispose() }; for ($i = 0; $i -lt 40 -and (Get-Process 'Azouz Downloader' -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 200 }
Copy-Item "$dist\backup\*" $app -Force; Start-Process "$app\Azouz Downloader.exe"; Start-Sleep 1; Say "5 list restored: jobs $(Jobs)"
Say 'END'
