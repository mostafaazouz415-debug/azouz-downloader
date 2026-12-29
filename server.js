// Local download manager: direct files use 8 resumable connections, everything else goes to yt-dlp.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');

const DIR = process.env.DM_DIR || __dirname, PORT = +process.env.DM_PORT || 8765;
// an installed copy saves to the user's Downloads; a folder that already has its own downloads keeps using it
const OWN = path.join(DIR, 'downloads'), OUT = fs.existsSync(OWN) ? OWN : path.join(require('os').homedir(), 'Downloads', 'Azouz Downloader'), TMP = path.join(DIR, '.partial'), DB = path.join(DIR, 'jobs.json'), SET = path.join(DIR, 'settings.json');
const BIN = path.join(__dirname, 'bin'), YT = path.join(BIN, 'yt-dlp.exe');
const MAX_ACTIVE = 3, CONNECTIONS = 8;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(TMP, { recursive: true });

for (const f of fs.readdirSync(TMP)) if (f.startsWith('info-')) fs.rmSync(path.join(TMP, f)); // left by unanswered dialogs
let folder = OUT; // the last folder the user picked
let lang = 'ar', linked = false; // linked: the browser extension has talked to us
try { const s = JSON.parse(fs.readFileSync(SET, 'utf8')); folder = s.folder || OUT; lang = s.lang === 'en' ? 'en' : 'ar'; linked = !!s.linked; } catch {}
const saveSettings = () => fs.writeFileSync(SET, JSON.stringify({ folder, lang, linked }));

let jobs = [];
if (fs.existsSync(DB)) jobs = JSON.parse(fs.readFileSync(DB, 'utf8'));
for (const j of jobs) if (j.status === 'running') j.status = 'queued'; // closed mid-download: carry on
const active = new Map();

function save() {
  // segs on disk come from the last flushed snapshot, so a power cut never leaves holes in the file
  const data = jobs.map(({ saved, ...j }) => (saved ? { ...j, segs: saved } : j));
  fs.writeFileSync(DB + '.tmp', JSON.stringify(data));
  fs.renameSync(DB + '.tmp', DB);
}
const tmpDir = j => path.join(TMP, j.id);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function pump() {
  for (const j of jobs) {
    if (active.size >= MAX_ACTIVE) break;
    if (j.status === 'queued' && !active.has(j.id)) start(j);
  }
  save();
}
function start(j) {
  const ctl = new AbortController();
  active.set(j.id, ctl);
  Object.assign(j, { status: 'running', error: '', speed: 0, eta: null });
  run(j, ctl.signal)
    .then(() => { Object.assign(j, { status: 'done', percent: 100 }); if (j.file && fs.existsSync(j.file)) j.total = fs.statSync(j.file).size; fs.rmSync(tmpDir(j), { recursive: true, force: true }); })
    .catch(e => { if (!ctl.signal.aborted) { j.status = 'error'; j.error = e.message; } })
    .finally(() => {
      active.delete(j.id); j.speed = 0; j.eta = null;
      if (!jobs.includes(j)) fs.rmSync(tmpDir(j), { recursive: true, force: true, maxRetries: 5 });
      pump();
    });
}
async function run(j, signal) {
  fs.mkdirSync(tmpDir(j), { recursive: true });
  try { fs.mkdirSync(j.dir ||= OUT, { recursive: true }); } catch { throw new Error('مش قادر أوصل لمكان الحفظ: ' + j.dir); }
  const p = j.quality === 'mp3' ? null : await probe(j, signal).catch(e => { if (signal.aborted || j.segs) throw e; return null; });
  if (p) return direct(j, p, signal);
  if (j.segs) throw new Error('اللينك انتهت صلاحيته أو الموقع رفضه. افتح الصفحة تاني وابعت الفيديو من جديد.');
  return ytdlp(j, signal);
}

/* ---------- direct files ---------- */
const headers = (j, range) => ({ 'user-agent': UA, 'accept-encoding': 'identity', range, ...(j.referer && { referer: j.referer }) });

async function probe(j, signal) {
  const r = await fetch(j.url, { headers: headers(j, 'bytes=0-0'), signal });
  await r.body?.cancel();
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !type || /html|mpegurl|dash\+xml|json|xml|^text\//i.test(type) || /\.(m3u8|mpd)$/i.test(new URL(r.url).pathname)) return null;
  const total = r.status === 206 ? +(r.headers.get('content-range') || '').split('/')[1] || 0 : 0;
  return { total, tag: r.headers.get('etag') || r.headers.get('last-modified') || '', name: fileName(j, r, type) };
}
const clean = s => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
function fileName(j, r, type) {
  const cd = r.headers.get('content-disposition') || '';
  const m = /filename\*=(?:UTF-8'')([^;]+)/i.exec(cd) || /filename="?([^";]+)/i.exec(cd);
  let n = m ? m[1] : path.posix.basename(new URL(r.url).pathname);
  try { n = decodeURIComponent(n); } catch {}
  let ext = path.extname(n);
  if (!ext) ext = '.' + (type.split(/[/;]/)[1] || 'bin').replace('quicktime', 'mov').replace('mpeg', 'mp3').replace('octet-stream', 'bin');
  const base = !m && j.pageTitle ? j.pageTitle : path.basename(n, path.extname(n));
  return (clean(base).slice(0, 150).replace(/^[. ]+|[. ]+$/g, '') || 'video') + clean(ext).slice(0, 10).trim();
}
async function direct(j, p, signal) {
  const file = path.join(tmpDir(j), 'data.part');
  const fresh = !p.total || !j.segs || j.total !== p.total || j.tag !== p.tag || !fs.existsSync(file);
  if (fresh) {
    const n = p.total > 1e6 ? CONNECTIONS : 1, size = Math.ceil(p.total / n);
    j.segs = p.total ? Array.from({ length: n }, (_, i) => ({ start: i * size, pos: i * size, end: Math.min((i + 1) * size, p.total) - 1 }))
      : [{ start: 0, pos: 0, end: null }];
    delete j.saved;
  }
  Object.assign(j, { total: p.total, tag: p.tag, title: p.name, noResume: !p.total });
  const fh = await fs.promises.open(file, fresh ? 'w+' : 'r+');
  const flush = async () => { const s = structuredClone(j.segs); await fh.datasync(); j.saved = s; };
  const stop = new AbortController(), sig = AbortSignal.any([signal, stop.signal]);
  let last = received(j), flushing = Promise.resolve();
  const tick = setInterval(() => {
    const now = received(j);
    j.speed = now - last; last = now;
    if (j.total) { j.percent = now / j.total * 100; j.eta = j.speed ? (j.total - now) / j.speed : null; }
    flushing = flushing.then(flush).then(save).catch(() => {});
  }, 1000);
  try {
    if (fresh && p.total) await fh.truncate(p.total);
    const parts = j.segs.map(s => segment(j, s, fh, sig));
    try { await Promise.all(parts); } catch (e) { stop.abort(); await Promise.allSettled(parts); throw e; }
  } finally {
    clearInterval(tick); await flushing;
    try { await flush(); } finally { await fh.close(); }
    save();
  }
  let dest = path.join(j.dir, p.name);
  for (let i = 1; fs.existsSync(dest); i++) { const x = path.parse(p.name); dest = path.join(j.dir, `${x.name} (${i})${x.ext}`); }
  try { fs.renameSync(file, dest); } catch (e) {
    if (e.code !== 'EXDEV') throw e; // another drive: copy, then the temp folder is removed
    try { await fs.promises.copyFile(file, dest, fs.constants.COPYFILE_EXCL); } catch (e) { if (e.code !== 'EEXIST') fs.rmSync(dest, { force: true }); throw e; }
  }
  j.file = dest;
}
const received = j => j.segs.reduce((a, s) => a + s.pos - s.start, 0);

async function segment(j, s, fh, signal) {
  for (let tries = 0; s.end === null || s.pos <= s.end;) {
    const before = s.pos;
    try {
      if (s.end === null) s.pos = 0;
      const r = await fetch(j.url, { headers: headers(j, s.end === null ? 'bytes=0-' : `bytes=${s.pos}-${s.end}`), signal });
      const from = /^bytes (\d+)-/.exec(r.headers.get('content-range') || '');
      if (s.end === null ? !r.ok : r.status !== 206 || !from || +from[1] !== s.pos) { await r.body?.cancel(); throw new Error('السيرفر رد بكود ' + r.status); }
      for await (let chunk of r.body) {
        if (s.end !== null) chunk = chunk.subarray(0, s.end + 1 - s.pos);
        for (let o = 0; o < chunk.length;) { const { bytesWritten } = await fh.write(chunk, o, chunk.length - o, s.pos); o += bytesWritten; s.pos += bytesWritten; }
      }
      if (s.end === null) return;
      if (s.pos <= s.end) throw new Error('الاتصال اتقطع');
    } catch (e) {
      if (signal.aborted) throw e;
      tries = s.pos > before && s.end !== null ? 1 : tries + 1;
      if (tries > 6) throw new Error('التحميل وقف: ' + e.message + '. دوس استكمال لما النت يرجع.');
      await sleep(Math.min(1000 * 2 ** tries, 15000));
      signal.throwIfAborted();
    }
  }
}

/* ---------- sites (YouTube, Pinterest, Behance, HLS...) ---------- */
const COMMON = ['--ignore-config', '--encoding', 'utf-8', '--no-playlist', '--js-runtimes', 'node:' + process.execPath, '--ffmpeg-location', BIN];
const formatArgs = q => q === 'mp3' ? ['-x', '--audio-format', 'mp3']
  : ['--merge-output-format', 'mp4/mkv', '-S', (q === 'best' ? 'res' : 'res:' + q) + ',fps,vcodec:h264,acodec:m4a']; // h264 plays everywhere, AV1 does not
const needEngine = () => { if (!fs.existsSync(YT)) throw new Error('محرك المواقع مش متثبت. اقفل البرنامج وافتحه تاني.'); };
const killTree = c => spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true });
function explain(err, url) {
  if (/403/.test(err) && /behance\.net/.test(url)) return 'بيهانس مش بيسمح بالتحميل من لينك الصفحة. شغّل الفيديو في Chrome ودوس زرار «حمّل الفيديو» اللي فوقه.';
  return /DRM/i.test(err) ? 'الفيديو محمي بـ DRM ومش هينفع يتحمّل.' : err;
}
function ytdlp(j, signal) {
  needEngine();
  const args = [...COMMON, ...formatArgs(j.quality), '--newline', '--progress', '--no-simulate', '--continue',
    '-N', String(CONNECTIONS), '--retries', '20', '--fragment-retries', '20',
    '-P', 'home:' + j.dir, '-P', 'temp:' + tmpDir(j), '--windows-filenames', '-o', j.pageTitle ? `${clean(j.pageTitle).slice(0, 100).trim().replace(/%/g, '%%')} [${j.id.slice(0, 4)}].%(ext)s` : '%(title).120B [%(id)s].%(ext)s',
    '--print', 'before_dl:@T@%(title)s', '--print', 'after_move:@F@%(filepath)s',
    '--progress-template', 'download:@P@%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s'];
  if (j.referer) args.push('--referer', j.referer);
  args.push('--', j.url);
  return new Promise((resolve, reject) => {
    const c = spawn(YT, args, { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
    const kill = () => killTree(c);
    signal.addEventListener('abort', kill, { once: true });
    if (signal.aborted) kill();
    let err = '';
    const line = l => {
      const v = l.slice(3);
      if (l.startsWith('@T@')) j.title = j.pageTitle || v;
      else if (l.startsWith('@F@')) j.file = v;
      else if (l.startsWith('@P@')) {
        const [done, total, est, speed, eta] = v.split('|').map(x => parseFloat(x) || 0);
        j.total = total || est; j.percent = j.total ? Math.min(100, done / j.total * 100) : 0; j.speed = speed; j.eta = eta || null;
      } else if (l.startsWith('ERROR')) err = l;
    };
    for (const s of [c.stdout, c.stderr]) require('readline').createInterface({ input: s }).on('line', line);
    c.on('error', reject);
    c.on('close', code => {
      signal.removeEventListener('abort', kill);
      if (code === 0 && !signal.aborted) return resolve();
      reject(new Error(explain(err, j.url) || 'المحرك وقف بكود ' + code));
    });
  });
}

/* ---------- confirm dialog ---------- */
const pending = new Map(); // id -> request waiting for the user's answer
const infoFile = id => path.join(TMP, 'info-' + id + '.json');
const drop = id => { pending.delete(id); fs.rmSync(infoFile(id), { force: true }); };
const waiting = id => { const p = pending.get(id); if (!p) throw new Error('الطلب ده خلص. ابعت الفيديو من جديد.'); return p; };

function ytJson(args, url) {
  needEngine();
  return new Promise((ok, no) => {
    const c = spawn(YT, [...COMMON, '-J', ...args], { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
    const out = [], err = [], timer = setTimeout(() => killTree(c), 90000);
    c.stdout.on('data', d => out.push(d)); c.stderr.on('data', d => err.push(d));
    c.on('error', no);
    c.on('close', code => {
      clearTimeout(timer);
      const last = Buffer.concat(err).toString().split(/\r?\n/).filter(l => l.startsWith('ERROR')).pop();
      if (code) return no(new Error(explain(last || 'معرفتش أجيب معلومات الفيديو.', url)));
      try { ok(JSON.parse(Buffer.concat(out))); } catch (e) { no(e); }
    });
  });
}
async function inspect(p, quality) {
  if (p.direct === undefined) p.direct = await probe(p, AbortSignal.timeout(20000)).catch(() => null);
  if (p.direct && quality !== 'mp3') return { title: p.direct.name, size: p.direct.total, direct: true };
  const saved = infoFile(p.id), ref = p.referer ? ['--referer', p.referer] : [];
  let v = await ytJson(fs.existsSync(saved) ? [...formatArgs(quality), '--load-info-json', saved] : [...formatArgs(quality), ...ref, '-I', '1', '--', p.url], p.url);
  const count = v._type === 'playlist' ? v.playlist_count || v.entries.length : 1;
  if (v._type === 'playlist') { const name = v.title; v = v.entries[0]; if (!v) throw new Error('مفيش فيديو في الصفحة دي.'); if (count > 1) v.title = name || v.title; }
  if (count === 1 && pending.has(p.id) && !fs.existsSync(saved)) fs.writeFileSync(saved, JSON.stringify(v));
  const parts = v.requested_formats || v.requested_downloads || [v], sizes = parts.map(f => f.filesize || f.filesize_approx || 0);
  return { title: p.pageTitle || v.title, count, duration: v.duration, width: quality === 'mp3' ? 0 : v.width, height: quality === 'mp3' ? 0 : v.height, fps: v.fps,
    size: count === 1 && sizes.every(Boolean) ? sizes.reduce((a, b) => a + b, 0) : 0, approx: quality === 'mp3' || !parts.every(f => f.filesize) };
}
function request({ url, quality, referer, title }) {
  const web = u => { try { return /^https?:$/.test(new URL(u).protocol); } catch { return false; } };
  if (!web(url)) throw new Error('اللينك مش صحيح');
  return { id: crypto.randomUUID(), url, title: title ? String(title) : url, pageTitle: title ? String(title) : '', referer: web(referer) ? referer : '', quality: okQuality(quality) };
}
const okQuality = q => (['1080', '720', '480', 'mp3'].includes(q) ? q : 'best');
const enqueue = p => jobs.push({ id: p.id, url: p.url, title: p.title, pageTitle: p.pageTitle, referer: p.referer, quality: p.quality, dir: p.dir || folder, status: 'queued', percent: 0 });

let picking = false;
async function pickFolder(start) {
  if (picking) throw new Error('شباك اختيار المكان مفتوح بالفعل.');
  picking = true;
  try {
    return await new Promise((ok, no) => {
      const c = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms
        $top=New-Object Windows.Forms.Form -Property @{TopMost=$true;ShowInTaskbar=$false;Opacity=0;StartPosition='CenterScreen'}; $top.Show(); $top.Activate()
        $d=New-Object Windows.Forms.FolderBrowserDialog -Property @{SelectedPath=$env:DM_START;Description='Save video to'}
        if($d.ShowDialog($top) -eq 'OK'){[Console]::Write($d.SelectedPath)}; $top.Close()`], { windowsHide: true, env: { ...process.env, DM_START: start } });
      const out = []; c.stdout.on('data', d => out.push(d)); c.on('error', no);
      c.on('close', () => ok(Buffer.concat(out).toString().replace(/^\uFEFF/, '').trim()));
    });
  } finally { picking = false; }
}

/* ---------- local API ---------- */
const MEDIA = /\.(mp4|mkv|webm|mov|avi|flv|m4v|ts|3gp|mp3|m4a|opus|ogg|wav|aac|flac)$/i;
function finished(id) {
  const j = jobs.find(j => j.id === id && j.status === 'done');
  if (!j?.file || !fs.existsSync(j.file)) throw new Error('الملف مش موجود. غالبًا اتنقل أو اتمسح أو اتغيّر اسمه.');
  return j;
}
const show = (mode, file, arg = '') => spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'front.ps1')],
  { windowsHide: true, stdio: 'ignore', env: { ...process.env, DM_MODE: mode, DM_FILE: file, DM_ARG: arg } }).on('error', () => {});
const actions = {
  add(b) { enqueue(request(b)); },
  pause({ id }) { const j = jobs.find(j => j.id === id); if (j && ['running', 'queued'].includes(j.status)) { j.status = 'paused'; active.get(id)?.abort(); } },
  resume({ id }) { const j = jobs.find(j => j.id === id); if (j && ['paused', 'error'].includes(j.status)) j.status = 'queued'; },
  remove({ id }) { // finished files stay on disk
    const j = jobs.find(j => j.id === id); if (!j) return;
    jobs = jobs.filter(x => x !== j);
    if (active.has(id)) active.get(id).abort(); else fs.rmSync(tmpDir(j), { recursive: true, force: true });
  },
  prepare(b) {
    const p = request(b); p.dir = folder;
    for (const id of [...pending.keys()].slice(0, -19)) drop(id);
    pending.set(p.id, p);
    p.info = { quality: p.quality, result: inspect(p, p.quality) }; p.info.result.catch(() => {});
    return { id: p.id };
  },
  async info({ id, quality, retry }) {
    const p = waiting(id), q = okQuality(quality || p.quality);
    if (retry || p.info.quality !== q) { await p.info.result.catch(() => {}); p.info = { quality: q, result: inspect(p, q) }; }
    const r = await p.info.result;
    p.title = r.title || p.title;
    return { quality: q, dir: p.dir, ...r };
  },
  peek({ id }) { const p = waiting(id); return { title: p.pageTitle || p.url, quality: p.quality, dir: p.dir }; },
  async pick({ id }) {
    const p = waiting(id), d = await pickFolder(p.dir);
    if (d) { fs.accessSync(d, fs.constants.W_OK); p.dir = folder = d; saveSettings(); }
    return { dir: p.dir };
  },
  accept({ id, quality }) { const p = waiting(id); p.quality = okQuality(quality); drop(id); enqueue(p); },
  cancel({ id }) { drop(id); },
  play({ id }) { const { file } = finished(id); show(MEDIA.test(file) ? 'play' : 'reveal', file); }, // never run a downloaded program
  reveal({ id }) { show('reveal', finished(id).file); },
  async trash({ id }) { // Recycle Bin, so a wrong click can be undone
    const { file } = finished(id);
    await new Promise((ok, no) => spawn('powershell.exe', ['-NoProfile', '-Command',
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:DM_FILE,'OnlyErrorDialogs','SendToRecycleBin')"],
      { windowsHide: true, env: { ...process.env, DM_FILE: file } }).on('error', no).on('close', c => c || fs.existsSync(file) ? no(new Error('الملف متمسحش. اقفله لو مفتوح في برنامج تاني وجرّب تاني.')) : ok()));
    actions.remove({ id });
  },
  lang({ lang: l }) { lang = l === 'en' ? 'en' : 'ar'; saveSettings(); },
  hello() {}, // sent by the extension when it is installed
  extension() { // Chrome blocks silent installs and blocks opening its extensions page from outside, so front.ps1 types it
    const e = process.env, at = (...p) => p.map(([root, rest]) => root && path.join(root, rest)).find(f => f && fs.existsSync(f));
    const chrome = at(...[e.ProgramFiles, e['ProgramFiles(x86)'], e.LOCALAPPDATA].map(r => [r, 'Google/Chrome/Application/chrome.exe']));
    const edge = at(...[e['ProgramFiles(x86)'], e.ProgramFiles].map(r => [r, 'Microsoft/Edge/Application/msedge.exe']));
    if (!chrome && !edge) throw new Error('ملقتش Chrome ولا Edge على الجهاز.');
    // with several accounts the browser shows its account picker, which has no address bar: open the last used account directly
    let profile = 'Default';
    try { profile = JSON.parse(fs.readFileSync(path.join(e.LOCALAPPDATA, chrome ? 'Google/Chrome' : 'Microsoft/Edge', 'User Data/Local State'), 'utf8')).profile.last_used; } catch {}
    show('extensions', path.normalize(chrome || edge), (/^[\w ]+$/.test(profile) ? `--profile-directory="${profile}" ` : '') + '--new-window');
  },
  folder() { show('folder', folder); },
};
http.createServer(async (req, res) => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'x-frame-options': 'DENY' }); res.end(type === 'text/html' ? body : JSON.stringify(body)); };
  // websites open in the browser must not be able to drive this server
  const hosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`], origin = req.headers.origin;
  if (!hosts.includes(req.headers.host) || (origin && !hosts.some(h => origin === 'http://' + h) && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin))) return send(403, { error: 'forbidden' });
  if (!linked && origin?.startsWith('chrome-extension:')) { linked = true; saveSettings(); }
  const page = f => send(200, fs.readFileSync(path.join(__dirname, f), 'utf8').replace('<html lang="ar" dir="rtl">', lang === 'en' ? '<html lang="en" dir="ltr">' : '$&'), 'text/html');
  try {
    if (req.method === 'GET' && req.url === '/steps.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(fs.readFileSync(path.join(__dirname, 'steps.png')));
    if (req.method === 'GET' && req.url === '/icon.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(fs.readFileSync(path.join(__dirname, 'extension', 'icon.png')));
    if (req.method === 'GET' && req.url === '/i18n.js') return res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(fs.readFileSync(path.join(__dirname, 'i18n.js')));
    if (req.method === 'GET' && req.url === '/') return page('index.html');
    if (req.method === 'GET' && req.url.split('?')[0] === '/confirm') return page('confirm.html');
    if (req.method === 'GET' && req.url === '/api/jobs') return send(200, { engine: fs.existsSync(YT), linked, out: folder, extension: path.join(__dirname, 'extension'),
      jobs: jobs.map(({ id, title, status, percent, speed, eta, total, error, noResume }) => ({ id, title, status, percent, speed, eta, total, error, noResume })) });
    const act = req.url.replace('/api/', '');
    if (req.method !== 'POST' || !Object.hasOwn(actions, act)) return send(404, { error: 'not found' });
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'json only' });
    let body = '';
    for await (const c of req) if ((body += c).length > 1e5) return send(413, { error: 'too big' });
    const r = await actions[act](JSON.parse(body || '{}')); pump(); send(200, { ok: true, ...r });
  } catch (e) { send(400, { error: e.message }); }
}).on('error', e => { console.log(e.code === 'EADDRINUSE' ? 'Already running.' : e); process.exit(e.code === 'EADDRINUSE' ? 0 : 1); })
  .listen(PORT, '127.0.0.1', () => { console.log(`Running on http://127.0.0.1:${PORT} - keep this window open.`); pump(); });
