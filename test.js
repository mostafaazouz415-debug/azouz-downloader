// node test.js : downloads from a slow local server, pauses, hard-kills the app, resumes, compares hashes.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('assert');
const { spawn } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-')), data = crypto.randomBytes(12e6), sha = b => crypto.createHash('sha256').update(b).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms)), api = 'http://127.0.0.1:8799';
let sent = 0, drops = 0;
const src = http.createServer(async (q, r) => {
  const plain = q.url.startsWith('/plain'), [a, b] = (q.headers.range || 'bytes=0-').slice(6).split('-'), s = plain ? 0 : +a, e = plain || !b ? data.length - 1 : +b;
  r.writeHead(plain ? 200 : 206, { 'content-type': 'video/mp4', etag: '"x"', 'content-length': e - s + 1, ...(!plain && { 'content-range': `bytes ${s}-${e}/${data.length}` }) });
  for (let i = s; i <= e && !r.destroyed; i += 65536) {
    const c = data.subarray(i, Math.min(i + 65536, e + 1)); r.write(c); sent += c.length;
    if (!plain && i > s && drops < 2) { drops++; return r.destroy(); } // flaky network
    if (!plain) await sleep(100);
  }
  r.end();
});
fs.mkdirSync(path.join(dir, 'downloads'));
const boot = async () => { const c = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, DM_DIR: dir, DM_PORT: 8799 }, stdio: 'inherit' }); await sleep(1000); return c; };
const post = (a, b, h = {}) => fetch(`${api}/api/${a}`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
const list = async () => (await (await fetch(api + '/api/jobs')).json()).jobs;
const wait = async (i, st) => { for (let n = 0; n < 60; n++) { const j = (await list())[i]; if (j.status === st) return j; assert(j.status !== 'error', j.error); await sleep(500); } throw new Error('timeout ' + st); };
{ // every Arabic string in the pages and server has an English one
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8'), { WORDS, ERRORS } = new Function(read('i18n.js') + ';return { WORDS, ERRORS }')();
  const ui = read('index.html') + read('confirm.html'), found = [...ui.matchAll(/T\('([^']*)'\)|>([^<>\n]*[ء-ي][^<>\n]*)<|(?:aria-label|title)="([^"]*[ء-ي][^"]*)"/g)].map(m => (m[1] ?? m[2] ?? m[3]));
  const missing = found.filter(t => !Object.hasOwn(WORDS, t)).concat([...read('server.js').matchAll(/'([^'\n]*[ء-ي][^'\n]*)'/g)].map(m => m[1]).filter(t => !Object.hasOwn(ERRORS, t)));
  assert(found.length > 40); assert.deepEqual(missing, []);
}
(async () => {
  await new Promise(r => src.listen(8798, '127.0.0.1', r));
  let app = await boot();
  try {
    assert.equal((await post('add', { url: 'http://x.com' }, { origin: 'https://evil.com' })).status, 403);
    assert.equal((await post('add', { url: 'file:///c:/x' })).status, 400);
    await post('add', { url: 'http://127.0.0.1:8798/v.mp4', title: 'فيديو: تجربة' });
    await sleep(2500); const { id } = (await list())[0];
    await post('pause', { id }); await sleep(800);
    const p = (await list())[0]; assert.equal(p.status, 'paused'); assert(p.percent > 0 && p.percent < 100, 'percent ' + p.percent);
    const atPause = sent; await sleep(700); assert(sent - atPause < 1e6, 'still downloading while paused');
    await post('resume', { id }); await sleep(1800);
    app.kill('SIGKILL'); await sleep(500); app = await boot(); // crash, then auto-resume
    await wait(0, 'done');
    assert.equal(sha(fs.readFileSync(path.join(dir, 'downloads', 'فيديو_ تجربة.mp4'))), sha(data));
    assert(sent < data.length * 1.6, 'refetched too much: ' + sent);
    await post('add', { url: 'http://127.0.0.1:8798/plain.mp4' }); await wait(1, 'done');
    assert.equal(sha(fs.readFileSync(path.join(dir, 'downloads', 'plain.mp4'))), sha(data));
    const plain = (await list())[1].id;
    assert.equal((await post('trash', { id: plain })).status, 200); assert(!fs.existsSync(path.join(dir, 'downloads', 'plain.mp4'))); assert.equal((await list()).length, 1);
    fs.unlinkSync(path.join(dir, 'downloads', 'فيديو_ تجربة.mp4')); assert.equal((await post('play', { id })).status, 400);
    console.log('OK', { size: data.length, sentWithRetries: sent - data.length });
  } finally { app.kill('SIGKILL'); src.close(); src.closeAllConnections(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; });
