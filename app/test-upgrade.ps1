# Installs the released v1.8, leaves it running with one finished download in its list, updates it with the new installer, and checks the result.
# For the build machine only: it installs for real and removes the program at the end.
$ErrorActionPreference = 'Stop'
$app = "$env:SystemDrive\Azouz Downloader"; $api = 'http://127.0.0.1:8765/api'; $old = "$env:TEMP\v1.8.exe"
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\VideoDownloader'
function Must($ok, $what) { if (-not $ok) { throw "FAIL $what" }; Write-Host "  ok   $what" }
function Jobs { for ($i = 0; $i -lt 60; $i++) { try { return Invoke-RestMethod "$api/jobs" } catch { Start-Sleep -Milliseconds 500 } }; throw 'FAIL the program did not start' }
Must (-not (Test-Path $app)) 'starts clean'
$ProgressPreference = 'SilentlyContinue'
Invoke-WebRequest 'https://github.com/mostafaazouz415-debug/azouz-downloader/releases/download/v1.8/Azouz-Downloader-Setup.exe' -OutFile $old
$p = Start-Process $old '/quiet' -PassThru -Wait; Must ($p.ExitCode -eq 0) 'v1.8 installs'
[IO.File]::WriteAllText("$app\jobs.json", '[{"id":"old1","url":"https://example.com/a.mp4","title":"a.mp4","quality":"best","status":"done","percent":100,"total":1000,"file":"a.mp4"}]')
Start-Process "$app\Azouz Downloader.exe"; Must (@((Jobs).jobs).Count -eq 1) 'v1.8 runs with its list'
$p = Start-Process "$PSScriptRoot\..\dist\Azouz-Downloader-Setup.exe" '/quiet' -PassThru -Wait; Must ($p.ExitCode -eq 0) 'the update installs over a running v1.8'
Must ((Get-ItemProperty $reg).DisplayVersion -eq '2.1') 'Windows shows version 2.1'
Start-Process "$app\Azouz Downloader.exe"; $j = @((Jobs).jobs)
Must ($j.Count -eq 1 -and $j[0].title -eq 'a.mp4' -and $j[0].status -eq 'done') 'the old list is kept'
Must ($j[0].PSObject.Properties.Name -contains 'finishedAt') 'the new engine is the one running'
Must ((Invoke-WebRequest 'http://127.0.0.1:8765/' -UseBasicParsing).Content -match '<table|role="table"|role="grid"') 'the new window is served'
$p = Start-Process "$app\uninstall.exe" '/uninstall /quiet' -PassThru -Wait; Start-Sleep 4
Must ($p.ExitCode -eq 0 -and -not (Test-Path $app) -and -not (Test-Path $reg)) 'uninstall leaves nothing behind'
