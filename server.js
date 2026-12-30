// Local download manager: direct files use 8 resumable connections, everything else goes to yt-dlp.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');

const DIR = process.env.DM_DIR || __dirname, PORT = +process.env.DM_PORT || 8765;
// an installed copy saves to the user's Downloads; a folder that already has its own downloads keeps using it
const OWN = path.join(DIR, 'downloads'), OUT = fs.existsSync(OWN) ? OWN : path.join(require('os').homedir(), 'Downloads', 'Azouz Downloader'), TMP = path.join(DIR, '.partial'), DB = path.join(DIR, 'jobs.json'), SET = path.join(DIR, 'settings.json');
const BIN = process.env.DM_BIN || path.join(__dirname, 'bin'), YT = path.join(BIN, 'yt-dlp.exe');
const MAX_ACTIVE = 3, CONNECTIONS = 8;
const STALL = +process.env.DM_STALL || 30000, RETRY = +process.env.DM_RETRY || 15000; // ms: silence before a connection counts as dead, longest wait between retries
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(TMP, { recursive: true });

for (const f of fs.readdirSync(TMP)) if (f.startsWith('info-')) fs.rmSync(path.join(TMP, f)); // left by unanswered dialogs
let folder = OUT; // the last folder the user picked
let lang = 'ar', linked = false; // linked: the browser extension has talked to us
try { const s = JSON.parse(fs.readFileSync(SET, 'utf8')); folder = s.folder || OUT; lang = s.lang === 'en' ? 'en' : 'ar'; linked = !!s.linked; } catch {}
const saveSettings = () => fs.writeFileSync(SET, JSON.stringify({ folder, lang, linked }));

let jobs = [];
if (fs.existsSync(DB)) try { jobs = JSON.parse(fs.readFileSync(DB, 'utf8')); if (!Array.isArray(jobs)) throw new Error('not a list'); }
catch (e) { console.log('jobs.json is unreadable, kept as jobs.json.bad: ' + e.message); jobs = []; fs.renameSync(DB, DB + '.bad-' + Date.now()); } // a power cut must not stop the app from opening
for (const j of jobs) if (j.status === 'running') j.status = 'queued'; // closed mid-download: carry on
const active = new Map();

function save() {
  // segs on disk come from the last flushed snapshot, so a power cut never leaves holes in the file
  const data = jobs.map(({ saved, ...j }) => (saved ? { ...j, segs: saved } : j));
  try {
    fs.writeFileSync(DB + '.tmp', JSON.stringify(data), { flush: true });
    fs.renameSync(DB + '.tmp', DB);
  } catch (e) { console.log('could not save the list, trying again soon: ' + e.message); } // full disk or an antivirus holding the file
}
const tmpDir = j => path.join(TMP, j.id);
const sleep = (ms, signal) => require('timers/promises').setTimeout(ms, undefined, { signal });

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
  Object.assign(j, { status: 'running', error: '', errorCode: null, speed: 0, eta: null });
  if (j.activeMs === undefined && !j.percent && !receivedBytes(j)) j.bytes = j.activeMs = 0; // a v1.8 job with progress keeps unknown time: its first part was never timed
  if (j.addedAt) j.startedAt ||= Date.now(); // a v1.8 job may have started before, so its first start stays unknown
  run(j, ctl.signal)
    .then(() => { Object.assign(j, { status: 'done', percent: 100, finishedAt: Date.now() }); if (j.file && fs.existsSync(j.file)) j.total = fs.statSync(j.file).size; fs.rmSync(tmpDir(j), { recursive: true, force: true }); })
    .catch(e => { if (!ctl.signal.aborted) { j.status = 'error'; j.error = e.message; j.errorCode = e.message === EXPIRED ? 'expired' : null; } })
    .finally(() => {
      active.delete(j.id); j.speed = 0; j.eta = null;
      if (!jobs.includes(j)) fs.rmSync(tmpDir(j), { recursive: true, force: true, maxRetries: 5 });
      pump();
    });
}
async function run(j, signal) {
  fs.mkdirSync(tmpDir(j), { recursive: true });
  try { fs.mkdirSync(j.dir ||= OUT, { recursive: true }); } catch { throw new Error('مش قادر أوصل لمكان الحفظ: ' + j.dir); }
  let p = null;
  for (let tries = 1; j.quality !== 'mp3'; tries++) {
    try { p = await probe(j, signal); if (p && j.segs) p.same = await same(j, p.total, p.tag, j.url, signal); break; } catch (e) {
      if (signal.aborted) throw e;
      if (!j.segs) break; // nothing downloaded yet: let yt-dlp try
      if (tries > OFFLINE_TRIES) throw stopped('الاتصال اتقطع');
      await sleep(Math.min(1000 * 2 ** tries, RETRY), signal);
    }
  }
  if (p) return direct(j, p, signal);
  if (j.segs) throw new Error(EXPIRED);
  return ytdlp(j, signal);
}

/* ---------- figures ---------- */
// Bytes and time are only added together, once a second, so a crash or a request in between never sees one without the other.
// Silence longer than 10 s (network down, laptop asleep) is not download time.
function meter(j, onTick) {
  let at = performance.now(), idle = 0;
  const sample = () => {
    const now = performance.now(), ms = now - at, got = m.got; at = now; m.got = 0; idle += ms;
    if (got && j.activeMs !== undefined) { j.bytes += got; j.activeMs += Math.min(idle, 10000); }
    if (got) idle = 0;
    if (ms < 500) return; // too short to read a speed from
    j.speed = got / ms * 1000; j.peakSpeed = Math.max(j.peakSpeed || 0, j.speed);
    j.eta = j.total && j.speed ? Math.max(0, j.total - receivedBytes(j)) / j.speed : null;
  };
  const timer = setInterval(() => { sample(); onTick(); }, 1000);
  const m = { got: 0, stop() { clearInterval(timer); sample(); } };
  return m;
}
const receivedBytes = j => (j.status === 'done' ? j.total || j.received || null : j.segs ? received(j) : j.received ?? (j.addedAt ? 0 : null));
function view(j) {
  const avg = j.activeMs ? Math.round(j.bytes / j.activeMs * 1000) : null, name = j.file || (j.segs ? j.title : '');
  let host = ''; try { host = new URL(j.url).hostname.replace(/^www\./, ''); } catch {}
  return { id: j.id, title: j.title, status: j.status, percent: j.percent, speed: j.speed, eta: j.eta, total: j.total, error: j.error, errorCode: j.errorCode ?? null, noResume: j.noResume,
    addedAt: j.addedAt ?? null, startedAt: j.startedAt ?? null, finishedAt: j.finishedAt ?? null, received: receivedBytes(j),
    avgSpeed: avg, peakSpeed: avg && Math.max(avg, Math.round(j.peakSpeed || 0)), activeMs: j.activeMs === undefined ? null : Math.round(j.activeMs),
    host, ext: path.extname(name).slice(1).toLowerCase(), quality: j.quality ?? null, resumable: j.noResume === undefined ? null : !j.noResume };
}

/* ---------- direct files ---------- */
const OFFLINE_TRIES = 25; // about 6 minutes, enough for a router restart
const EXPIRED = 'اللينك انتهت صلاحيته أو الموقع رفضه. افتح الصفحة تاني وابعت الفيديو من جديد.';
const CHANGED = 'الملف اتغيّر على السيرفر أو السيرفر مبقاش بيقبل الاستكمال. اللي نزل محفوظ: غيّر اللينك، أو امسح التحميل وضيفه من جديد.';
const stopped = why => new Error('التحميل وقف: ' + why + '. دوس استكمال لما النت يرجع.');
const bare = tag => tag.replace(/^W\//, '');
// two tags decide, unless the server makes up a new one for every reply; then, or with either one missing, only the content can tell
const shifting = async (j, url, tag, signal) => { const p = await probe({ ...j, url }, signal); return !!p?.tag && bare(p.tag) !== bare(tag); };
const same = async (j, total, tag, url, signal, segs) => total > 0 && j.total === total
  && (j.tag && tag && (bare(j.tag) === bare(tag) || !await shifting(j, url, tag, signal)) ? bare(j.tag) === bare(tag) : sameBytes(j, url, signal, segs));
function tagOf(r) {
  const mod = r.headers.get('last-modified') || '', now = Date.parse(r.headers.get('date')) || Date.now();
  return r.headers.get('etag') || (now - Date.parse(mod) < 60000 ? '' : mod); // some servers stamp every reply with the current time: that identifies nothing
}
const headers = (j, range) => ({ 'user-agent': UA, 'accept-encoding': 'identity', range, ...(j.referer && { referer: j.referer }) });

async function probe(j, signal) {
  const r = await fetch(j.url, { headers: headers(j, 'bytes=0-0'), signal: AbortSignal.any([signal, AbortSignal.timeout(STALL)]) });
  await r.body?.cancel();
  const type = r.headers.get('content-type') || '';
  if (!r.ok || !type || /html|mpegurl|dash\+xml|json|xml|^text\//i.test(type) || /\.(m3u8|mpd)$/i.test(new URL(r.url).pathname)) return null;
  const total = r.status === 206 ? +(r.headers.get('content-range') || '').split('/')[1] || 0 : 0;
  return { total, length: total || (r.status === 200 && +r.headers.get('content-length')) || 0, tag: tagOf(r), name: fileName(j, r, type) };
}
const clean = s => s.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[<>:"/\\|?*\x00-\x1f\x7f-\x9f]/g, '_'); // the first set can make movie[RLO]4pm.exe read as movieexe.mp4
const RESERVED = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³])\s*(?:\.|$)|^desktop\.ini$/i; // Windows devices, whatever the extension
function fileName(j, r, type) {
  const cd = r.headers.get('content-disposition') || '';
  const m = /filename\*=(?:UTF-8'')([^;]+)/i.exec(cd) || /filename="?([^";]+)/i.exec(cd);
  let n = m ? m[1] : path.posix.basename(new URL(r.url).pathname);
  try { n = decodeURIComponent(n); } catch {}
  let ext = path.extname(n);
  if (!ext) ext = '.' + (type.split(/[/;]/)[1] || 'bin').replace('quicktime', 'mov').replace('mpeg', 'mp3').replace('octet-stream', 'bin');
  const base = !m && j.pageTitle ? j.pageTitle : path.basename(n, path.extname(n));
  const name = ((clean(base).slice(0, 150).replace(/^[.\s]+|[.\s]+$/g, '') || 'video') + clean(ext).slice(0, 10)).replace(/[.\s]+$/, '');
  return RESERVED.test(name) ? '_' + name : name;
}
async function direct(j, p, signal) {
  const file = path.join(tmpDir(j), 'data.part');
  const kept = j.segs && fs.existsSync(file), fresh = !kept || !p.same;
  if (fresh && kept && j.total && received(j)) throw new Error(CHANGED); // never wipe a part that could have been continued
  if (fresh) {
    const n = p.total > 1e6 ? CONNECTIONS : 1, size = Math.ceil(p.total / n);
    j.segs = p.total ? Array.from({ length: n }, (_, i) => ({ start: i * size, pos: i * size, end: Math.min((i + 1) * size, p.total) - 1 }))
      : [{ start: 0, pos: 0, end: null }];
  }
  if (fresh || !j.saved) j.saved = structuredClone(j.segs); // what is on disk now, until the first flush
  Object.assign(j, { total: p.total, tag: p.tag || (!fresh && j.tag) || '', title: p.name, noResume: !p.total });
  const fh = await fs.promises.open(file, fresh ? 'w+' : 'r+');
  const flush = async () => { const s = structuredClone(j.segs); await fh.datasync(); j.saved = s; };
  const stop = new AbortController(), sig = AbortSignal.any([signal, stop.signal]);
  let flushing = Promise.resolve();
  const percent = () => { if (j.total) j.percent = received(j) / j.total * 100; };
  const m = meter(j, () => { percent(); flushing = flushing.then(flush).then(save).catch(() => {}); });
  try {
    if (fresh && p.total) await fh.truncate(p.total);
    const parts = j.segs.map(s => segment(j, s, fh, sig, m, p.tag));
    try { await Promise.all(parts); } catch (e) { stop.abort(); await Promise.allSettled(parts); throw e; }
  } finally {
    m.stop(); percent(); await flushing;
    try { await flush(); } finally { await fh.close(); }
    save();
  }
  const free = () => { let dest = path.join(j.dir, p.name); for (let i = 1; fs.existsSync(dest); i++) { const x = path.parse(p.name); dest = path.join(j.dir, `${x.name} (${i})${x.ext}`); } return dest; };
  let dest = free();
  try { fs.renameSync(file, dest); } catch (e) {
    if (e.code !== 'EXDEV') throw e; // another drive: copy under a temporary name, so a crash never leaves half a file that looks finished
    const copy = path.join(j.dir, j.id + '.part');
    try { await fs.promises.copyFile(file, copy); fs.renameSync(copy, dest = free()); } catch (e) { fs.rmSync(copy, { force: true }); throw e; }
  }
  j.file = dest;
  if (process.platform === 'win32') try { fs.writeFileSync(dest + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch {} // mark of the web, so SmartScreen checks programs; FAT drives have no streams
}
// Compares what is on disk with the link: per piece its first and last 16 KB and 4 random spots, or all of it when small.
// Any different video, archive or build shows up at once. shortcut: an edit of a few bytes outside those spots is missed; only a tag from the server or a full download can catch that.
const SPOT = 16384;
async function sameBytes(j, url, signal, segs = j.segs) {
  const parts = segs.filter(s => s.pos > s.start).map(s => ({ ...s })), all = j.segs.some(s => s.pos > s.start);
  if (!parts.length) return all ? sameBytes(j, url, signal) : true;
  const fh = await fs.promises.open(path.join(tmpDir(j), 'data.part'), 'r').catch(() => null); if (!fh) return false;
  const read = async (from, size) => { const b = Buffer.alloc(size); await fh.read(b, 0, size, from); return b; }, flat = b => b.every(x => x === b[0]);
  let telling = false; // a run of zeros is the same in every file and proves nothing
  const check = async ({ start, pos }) => {
    const last = pos - SPOT, spots = [];
    if (pos - start <= SPOT * 6) spots.push([start, pos - start]);
    else {
      spots.push([start, SPOT], [last, SPOT]);
      for (let i = 0; i < 4; i++) { let at; for (let n = 0; n < 8; n++) { at = crypto.randomInt(start, last); if (!flat(await read(at, SPOT))) break; } spots.push([at, SPOT]); }
    }
    for (const [at, size] of spots) {
      const old = await read(at, size), r = await fetch(url, { headers: headers(j, `bytes=${at}-${at + size - 1}`), signal: AbortSignal.any([signal, AbortSignal.timeout(STALL)]) });
      if (r.status !== 206 || !(r.headers.get('content-range') || '').startsWith(`bytes ${at}-`)) { await r.body?.cancel(); if (r.ok) return false; throw new Error('السيرفر رد بكود ' + r.status); }
      let n = 0;
      for await (const c of r.body) { const now = c.subarray(0, size - n); if (!old.subarray(n, n + now.length).equals(now)) return false; if ((n += now.length) === size) break; }
      if (n < size) throw new TypeError('short reply');
      telling ||= !flat(old);
    }
    return true;
  };
  try {
    const done = await Promise.allSettled(parts.map(check)), bad = done.find(d => d.reason);
    if (done.some(d => d.value === false)) return false;
    if (bad) throw bad.reason; // could not compare: that is not a different file
  } finally { await fh.close(); }
  return telling || (parts.length < j.segs.filter(s => s.pos > s.start).length && sameBytes(j, url, signal));
}
const received = j => j.segs.reduce((a, s) => a + s.pos - s.start, 0);

async function segment(j, s, fh, signal, m, probed) {
  for (let tries = 0; s.end === null || s.pos <= s.end;) {
    const before = s.pos, quiet = new AbortController(), timer = setTimeout(() => quiet.abort(new TypeError('stalled')), STALL);
    try {
      if (s.end === null) { s.pos = 0; await fh.truncate(0); }
      const r = await fetch(j.url, { headers: headers(j, s.end === null ? 'bytes=0-' : `bytes=${s.pos}-${s.end}`), signal: AbortSignal.any([signal, quiet.signal]) });
      const from = /^bytes (\d+)-/.exec(r.headers.get('content-range') || '');
      if (s.end === null ? !r.ok : r.status !== 206 || !from || +from[1] !== s.pos) { await r.body?.cancel(); throw Object.assign(new Error('السيرفر رد بكود ' + r.status), { final: s.end !== null && [401, 403, 404, 410].includes(r.status) && EXPIRED }); }
      const total = +r.headers.get('content-range')?.split('/')[1];
      const tag = tagOf(r), sure = !tries && tag === probed; // the first request follows the probe, which was just compared
      if (s.end !== null && !(sure && (total || j.total) === j.total) && !await same(j, total || j.total, tag, j.url, signal, [s])) { await r.body?.cancel(); throw Object.assign(new Error(CHANGED), { final: CHANGED }); } // two versions must never end up in one file
      for await (let chunk of r.body) {
        timer.refresh();
        if (s.end !== null) chunk = chunk.subarray(0, s.end + 1 - s.pos);
        for (let o = 0; o < chunk.length;) { const { bytesWritten } = await fh.write(chunk, o, chunk.length - o, s.pos); o += bytesWritten; s.pos += bytesWritten; m.got += bytesWritten; }
        if (s.end !== null && s.pos > s.end) break; // the server may keep talking
      }
      if (s.end === null) return;
      if (s.pos <= s.end) throw new TypeError('short reply');
    } catch (e) {
      if (signal.aborted) throw e;
      tries = s.pos > before && s.end !== null ? 1 : tries + 1;
      const offline = e instanceof TypeError || e.name === 'TimeoutError'; // fetch and dead connections; a server that answers with an error gets fewer chances
      if (tries > (offline ? OFFLINE_TRIES : 6)) throw e.final ? new Error(e.final) : stopped(offline ? 'الاتصال اتقطع' : e.message);
      await sleep(Math.min(1000 * 2 ** tries, RETRY), signal);
    } finally { clearTimeout(timer); quiet.abort(); } // also closes a reply that was not read to its end
  }
}

/* ---------- sites (YouTube, Pinterest, Behance, HLS...) ---------- */
const COMMON = ['--ignore-config', '--encoding', 'utf-8', '--no-playlist', '--js-runtimes', 'node:' + process.execPath, '--ffmpeg-location', BIN];
const formatArgs = q => q === 'mp3' ? ['-x', '--audio-format', 'mp3']
  : ['--merge-output-format', 'mp4/mkv', '-S', (q === 'best' ? 'res' : 'res:' + q) + ',fps,vcodec:h264,acodec:m4a']; // h264 plays everywhere, AV1 does not
const needEngine = () => { if (!fs.existsSync(YT)) throw new Error('محرك المواقع مش متثبت. اقفل البرنامج وافتحه تاني.'); };
const killTree = c => (process.platform === 'win32' ? spawn('taskkill', ['/PID', String(c.pid), '/T', '/F'], { windowsHide: true }) : c.kill());
function explain(err, url) {
  if (/403/.test(err) && /behance\.net/.test(url)) return 'بيهانس مش بيسمح بالتحميل من لينك الصفحة. شغّل الفيديو في Chrome ودوس زرار «حمّل الفيديو» اللي فوقه.';
  return /DRM/i.test(err) ? 'الفيديو محمي بـ DRM ومش هينفع يتحمّل.' : err;
}
function ytdlp(j, signal) {
  needEngine();
  // yt-dlp expands %(field)s, $NAME, ${NAME} and a leading ~ in -o, and the title comes from the web page
  const args = [...COMMON, ...formatArgs(j.quality), '--newline', '--progress', '--no-simulate', '--continue',
    '-N', String(CONNECTIONS), '--retries', '20', '--fragment-retries', '20',
    '-P', 'home:' + j.dir, '-P', 'temp:' + tmpDir(j), '--windows-filenames', '-o', j.pageTitle ? `${clean(j.pageTitle).slice(0, 100).trim().replace(/%/g, '%%').replace(/\$/g, '＄').replace(/^~/, '～')} [${j.id.slice(0, 4)}].%(ext)s` : '%(title).120B [%(id)s].%(ext)s',
    '--print', 'before_dl:@T@%(title)s', '--print', 'before_dl:@S@%(playlist_autonumber|1)s|%(n_entries|1)s|%(requested_formats.:.{filesize,filesize_approx})j|%(filesize,filesize_approx|0)s', '--print', 'after_move:@F@%(filepath)s',
    '--progress-template', 'download:@P@%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.fragment_count)s|%(progress.filename)s'];
  if (j.referer) args.push('--referer', j.referer);
  args.push('--', j.url);
  return new Promise((resolve, reject) => {
    const c = spawn(YT, args, { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
    const kill = () => killTree(c);
    signal.addEventListener('abort', kill, { once: true });
    if (signal.aborted) kill();
    let err = '', m = null;
    // one video is usually two downloads, picture then sound: plan holds their expected sizes, seen what each has so far
    let plan = [0], video = [1, 1], seen = [], before = 0;
    const line = l => {
      const v = l.slice(3);
      if (l.startsWith('@T@')) j.title = j.pageTitle || v;
      else if (l.startsWith('@F@')) j.file = v;
      else if (l.startsWith('@S@')) {
        const [i, n, list, one] = v.split('|'), size = f => f.filesize || f.filesize_approx || 0;
        before += seen.reduce((a, s) => a + s.have, 0); seen = []; video = [+i || 1, +n || 1]; plan = [+one || 0];
        try { const p = JSON.parse(list); if (p.length) plan = p.map(size); } catch {}
      }
      else if (l.startsWith('@P@')) {
        const f = v.split('|'), [done, total, est, frags] = f.map(x => parseFloat(x) || 0), name = f.slice(4).join('|'), have = done || total; // no count: this stream was finished in an earlier run
        let s = seen.find(s => s.name === name);
        // the first line of a stream includes what an earlier run downloaded, so counting starts after it
        if (!s) { seen.push(s = { name, have }); m ||= meter(j, save); } else { m.got += Math.max(0, have - s.have); s.have = have; }
        s.size = total || plan[seen.indexOf(s)] || est;
        const n = Math.max(plan.length, seen.length), sizes = Array.from({ length: n }, (_, i) => seen[i]?.size || plan[i] || 0), got = seen.reduce((a, s) => a + s.have, 0);
        const whole = sizes.every(Boolean) ? sizes.reduce((a, b) => a + b, 0) : 0, part = whole ? got / whole : (seen.length - 1 + (s.size ? s.have / s.size : 0)) / n;
        j.received = before + got; j.total = video[1] > 1 ? 0 : whole; j.percent = Math.min(100, (video[0] - 1 + part) / video[1] * 100);
        if (frags) j.noResume = false; // finished pieces are kept whatever the server supports; for a single file only the site knows
      } else if (l.startsWith('ERROR')) err = l;
    };
    for (const s of [c.stdout, c.stderr]) require('readline').createInterface({ input: s }).on('line', line);
    c.on('error', reject);
    c.on('close', code => {
      m?.stop();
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
const enqueue = p => jobs.push({ id: p.id, url: p.url, title: p.title, pageTitle: p.pageTitle, referer: p.referer, quality: p.quality, dir: p.dir || folder, status: 'queued', percent: 0, addedAt: Date.now(), bytes: 0, activeMs: 0 });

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
  resume({ id }) { const j = jobs.find(j => j.id === id); if (j && ['paused', 'error'].includes(j.status)) { j.status = 'queued'; j.errorCode = null; } },
  pauseAll() { for (const j of jobs) actions.pause(j); },
  resumeAll() { for (const j of jobs) actions.resume(j); },
  clearDone() { jobs = jobs.filter(j => j.status !== 'done'); }, // list only, files stay
  async relink({ id, url }) { // a new link for the same file, then carry on; refuses rather than risk the part already downloaded
    const find = () => { const j = jobs.find(j => j.id === id); if (!j || j.status === 'done') throw new Error('التحميل ده خلص أو اتمسح من القايمة.'); return j; };
    const j = find(), n = request({ url, referer: j.referer });
    if (j.segs) {
      const p = await probe(n, AbortSignal.timeout(STALL)).then(async p => { if (p?.total) p.same = await same(j, p.total, p.tag, n.url, AbortSignal.timeout(60000)); return p; }).catch(() => null);
      if (!p) throw new Error('اللينك الجديد مش شغال أو مش لينك ملف مباشر. اللي نزل محفوظ زي ما هو.');
      if (!p.total || !j.total) throw new Error('السيرفر ده مش بيقبل الاستكمال، فاللينك متغيّرش. اللي نزل محفوظ زي ما هو.');
      if (!p.same) throw new Error('اللينك الجديد لملف تاني غير اللي بيتحمّل، فاللينك متغيّرش. اللي نزل محفوظ زي ما هو.');
      find().tag = p.tag || j.tag;
    } else if (active.has(id) || receivedBytes(j) !== 0) throw new Error('التحميل ده جاي من صفحة موقع، ومينفعش أتأكد إن اللينك الجديد لنفس الفيديو. اللي نزل محفوظ زي ما هو، وضيف اللينك كتحميل جديد.');
    j.url = n.url; actions.resume(j);
  },
  remove({ id }) { // finished files stay on disk
    const j = jobs.find(j => j.id === id); if (!j) return;
    jobs = jobs.filter(x => x !== j);
    if (active.has(id)) active.get(id).abort(); else fs.rmSync(tmpDir(j), { recursive: true, force: true });
  },
  async prepare(b) {
    const p = request(b); p.dir = folder;
    if (b.file) { // a download the browser already started: take it only if this program gets the same file without the browser's sign-in
      p.direct = await probe(p, AbortSignal.timeout(6000)).catch(() => null);
      if (!p.direct || (b.size > 0 && p.direct.length && p.direct.length !== b.size)) throw new Error('الملف ده المتصفح هو اللي هينزّله.');
    }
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
    if (req.method === 'GET' && req.url === '/rubik.woff2') return res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'max-age=86400' }).end(fs.readFileSync(path.join(__dirname, 'rubik.woff2')));
    if (req.method === 'GET' && req.url === '/i18n.js') return res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(fs.readFileSync(path.join(__dirname, 'i18n.js')));
    if (req.method === 'GET' && req.url === '/') return page('index.html');
    if (req.method === 'GET' && req.url.split('?')[0] === '/confirm') return page('confirm.html');
    if (req.method === 'GET' && req.url === '/api/jobs') return send(200, { engine: fs.existsSync(YT), linked, out: folder, extension: path.join(__dirname, 'extension'),
      jobs: jobs.map(view) });
    const act = req.url.replace('/api/', '');
    if (req.method !== 'POST' || !Object.hasOwn(actions, act)) return send(404, { error: 'not found' });
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(415, { error: 'json only' });
    let body = '';
    for await (const c of req) if ((body += c).length > 1e5) return send(413, { error: 'too big' });
    const r = await actions[act](JSON.parse(body || '{}')); pump(); send(200, { ok: true, ...r });
  } catch (e) { send(400, { error: e.message }); }
}).on('error', e => { console.log(e.code === 'EADDRINUSE' ? 'Already running.' : e); process.exit(e.code === 'EADDRINUSE' ? 0 : 1); })
  .listen(PORT, '127.0.0.1', () => { console.log(`Running on http://127.0.0.1:${PORT} - keep this window open.`); pump(); });
