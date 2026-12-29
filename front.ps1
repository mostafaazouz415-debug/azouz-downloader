# Opens $env:DM_FILE in front of other windows. Windows only lets the foreground program do that,
# so this helper becomes the foreground program for a moment and then launches the file or folder.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int hh, bool r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, IntPtr e);
  // key codes, not characters, so an Arabic keyboard layout does not matter
  public static void Press(params byte[] k) { foreach (var x in k) keybd_event(x, 0, 0, IntPtr.Zero); Array.Reverse(k); foreach (var x in k) keybd_event(x, 0, 2, IntPtr.Zero); }
  public static bool Front(IntPtr h) {
    SendInput(1, new INPUT[1], Marshal.SizeOf(typeof(INPUT))); // empty mouse event: gives this process the right to come forward
    if (IsIconic(h)) ShowWindow(h, 9);
    return SetForegroundWindow(h);
  }
}
'@
$before = [Win]::GetForegroundWindow() # the program's own window, where the user just clicked
$f = New-Object Windows.Forms.Form -Property @{ ShowInTaskbar = $false; FormBorderStyle = 'None'; Opacity = 0; Width = 1; Height = 1; StartPosition = 'CenterScreen' }
$f.Show(); [void][Win]::Front($f.Handle); [Windows.Forms.Application]::DoEvents()
$file = $env:DM_FILE
if ($env:DM_MODE -eq 'extensions') {
  # Browsers ignore their extensions address on the command line, so type it into a new window for the user.
  Start-Process -FilePath $file -ArgumentList $env:DM_ARG
  $name = [IO.Path]::GetFileNameWithoutExtension($file); $w = [IntPtr]::Zero
  for ($i = 0; $i -lt 60 -and $w -eq [IntPtr]::Zero; $i++) {
    [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 150
    $h = [Win]::GetForegroundWindow(); $id = [uint32]0; [void][Win]::GetWindowThreadProcessId($h, [ref]$id)
    if ($h -ne $before -and $h -ne $f.Handle -and (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName -eq $name) { $w = $h }
  }
  if ($w -ne [IntPtr]::Zero) {
    $a = [Windows.Forms.Screen]::FromHandle($w).WorkingArea; $half = [int]($a.Width / 2)
    foreach ($p in @($w, $a.Left), @($before, ($a.Left + $half))) { [void][Win]::ShowWindow($p[0], 9); [void][Win]::MoveWindow($p[0], $p[1], $a.Top, $half, $a.Height, $true) }
    Start-Sleep -Milliseconds 700
    [Windows.Forms.Clipboard]::SetText("$($name.Replace('msedge', 'edge'))://extensions/")
    if ([Win]::GetForegroundWindow() -eq $w) { [Win]::Press(0x11, 0x4C); Start-Sleep -Milliseconds 200; [Win]::Press(0x11, 0x56); Start-Sleep -Milliseconds 300; [Win]::Press(0x0D); Start-Sleep -Milliseconds 800 }
  }
  [Windows.Forms.Clipboard]::SetText((Join-Path $PSScriptRoot 'extension')) # ready to paste in the folder window
}
elseif ($env:DM_MODE -eq 'play') {
  Invoke-Item -LiteralPath $file
  for ($i = 0; $i -lt 50 -and [Win]::GetForegroundWindow() -eq $f.Handle; $i++) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 100 }
} else {
  $dir = $file
  if ($env:DM_MODE -eq 'reveal') { $dir = Split-Path -LiteralPath $file; Start-Process explorer.exe "/select,`"$file`"" } else { Start-Process explorer.exe "`"$file`"" }
  $shell = New-Object -ComObject Shell.Application
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 150; [Windows.Forms.Application]::DoEvents()
    $w = @($shell.Windows() | Where-Object { try { $_.Document.Folder.Self.Path -eq $dir.TrimEnd('\') -or $_.Document.Folder.Self.Path -eq $dir } catch { $false } }) | Select-Object -Last 1
    if ($w) { [void][Win]::Front([IntPtr]$w.HWND); Start-Sleep -Milliseconds 150; if ([Win]::GetForegroundWindow() -eq [IntPtr]$w.HWND) { break } }
  }
}
$f.Close()
