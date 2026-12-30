# Azouz Downloader · عزوز داونلودر

A Windows video download manager with pause and resume, a download button on top of the video you are watching in Chrome, and a full Arabic (RTL) and English interface.

**[Download for Windows](../../releases/latest)** · one installer, no admin rights needed

![Azouz Downloader in English](docs/english.png)

## Features

- **Pause and resume**, even after closing the program or restarting the PC
- **Fast direct downloads** over up to 8 parallel connections per file
- **Browser button** that appears over a playing video in Chrome
- **Catches browser downloads**: any file you download in Chrome opens in the program, and Chrome carries on by itself when the program is closed or the file needs your sign-in
- **Confirm before downloading**: see the size, format and quality, change the folder, accept or cancel
- **Quality choice** up to the best available, or audio only as MP3
- **File actions**: play, show in folder, or move to the Recycle Bin
- **Arabic and English**, with the layout mirrored correctly for each
- **One-file installer** that installs, updates, repairs and uninstalls, and never deletes downloaded videos

![The same screen in Arabic](docs/arabic.png)

## Install

1. Download `Azouz-Downloader-Setup.exe` from [Releases](../../releases/latest) and run it.
2. The installer is not code-signed yet, so Windows may show "Windows protected your PC". Check that the file came from this page, then choose **More info → Run anyway**.
3. To get the button over videos, press **Browser button** in the program and follow the three illustrated steps.

Tested on Windows 10 (64-bit).

## How it is built

| Part | Technology |
| --- | --- |
| Download engine and local API | Node.js, with no npm dependencies |
| Interface | HTML, CSS and plain JavaScript |
| Browser button | Chrome extension (Manifest V3) |
| Launcher, tray icon and installer | C# (.NET Framework) |
| Site support and media processing | [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [FFmpeg](https://ffmpeg.org) |

The local server listens on `127.0.0.1` only, checks the `Host` and `Origin` of every request, never runs a downloaded program, and sends deleted files to the Recycle Bin.

### Run from source

Needs Windows and [Node.js](https://nodejs.org).

```powershell
powershell -ExecutionPolicy Bypass -File setup.ps1      # fetch yt-dlp and FFmpeg, checked by SHA-256
node server.js                                          # open http://127.0.0.1:8765
node test.js                                            # self-check: pause, resume, crash recovery, request security, translations
node test-ext.js                                        # the Chrome extension catching downloads; first: npx playwright-core@1.63.0 install chromium
node test-ui.js                                         # the window in a real browser; first: npm install --no-save playwright-core@1.63.0
powershell -ExecutionPolicy Bypass -File app\build.ps1  # build dist\Azouz-Downloader-Setup.exe
```

## Limits

- Files and videos behind a login are left to the browser.
- DRM-protected videos and videos that need a login are not supported.
- Download only what you own or have permission to download, and follow the terms of each site.

## بالعربي

برنامج ويندوز لتحميل الفيديوهات، بيدعم الإيقاف والاستكمال، وبيظهر زرار تحميل فوق الفيديو وإنت بتتفرج في Chrome. نزّل ملف التثبيت من [صفحة التحميل](../../releases/latest) وشغّله.

حمّل بس اللي ليك حق تحمّله.

## Author

**Mostafa Azouz** · [mostafa.azouz415@gmail.com](mailto:mostafa.azouz415@gmail.com)

Third-party components and their licenses are listed in [LICENSES.txt](LICENSES.txt).
