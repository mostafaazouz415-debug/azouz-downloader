// node test-ext.js : the real extension in Chromium, catching downloads for the real server. Uses the program's own port, so close the program first.
// Chrome and Edge no longer load an extension from the command line, so this needs Playwright's Chromium. Without it the test is skipped, except on CI, where it fails.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('assert');
const { spawn } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-ext-')), data = crypto.randomBytes(3e6), app = 'http://127.0.0.1:8765', site = 'http://127.0.0.1:8803/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const src = http.createServer((q, r) => {
  const p = q.url.slice(1), zip = { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${p}"` };
  if (!p) return r.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'in=1' }).end(['big.zip', 'move', 'plain.zip', 'private.zip', 'wrong.zip', 'closed.zip', 'off.zip'].map(f => `<a href="/${f}">${f}</a>`).join(' '));
  if (p === 'move') return r.writeHead(302, { location: '/moved.zip' }).end();
  if (p === 'private.zip' && !/in=1/.test(q.headers.cookie || '')) return r.writeHead(200, { 'content-type': 'text/html' }).end('sign in');
  const body = p === 'wrong.zip' && !q.headers.cookie ? data.subarray(9) : data, m = p !== 'plain.zip' && /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
  if (!m) return r.writeHead(200, { ...zip, 'content-length': body.length }).end(body);
  const s = +m[1], e = m[2] ? +m[2] : body.length - 1;
  r.writeHead(206, { ...zip, etag: '"z"', 'content-length': e - s + 1, 'content-range': `bytes ${s}-${e}/${body.length}` }).end(body.subarray(s, e + 1));
});
let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + ': ' + String(e.message).replace(/\s+/g, ' ').slice(0, 600)); } };
(async () => {
  let pw, c; for (const m of ['playwright-core', 'playwright']) try { pw ||= require(m); } catch {}
  const ext = path.join(__dirname, 'extension'); fs.mkdirSync(path.join(dir, 'downloads')); fs.mkdirSync(path.join(dir, 'profile/Default'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'profile/Default/Preferences'), JSON.stringify({ download: { default_directory: path.join(dir, 'browser'), prompt_for_download: false } }));
  try { c = await pw.chromium.launchPersistentContext(path.join(dir, 'profile'), { channel: 'chromium', acceptDownloads: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] }); }
  catch (e) { console.log((process.env.CI ? 'FAILED: ' : 'SKIPPED, the extension was not tested: ') + e.message.split('\n')[0]); fs.rmSync(dir, { recursive: true, force: true }); process.exit(process.env.CI ? 1 : 0); }
  const sw = c.serviceWorkers()[0] || await c.waitForEvent('serviceworker'); console.log('browser ' + c.browser()?.version());
  await new Promise(r => src.listen(8803, '127.0.0.1', r));
  if (await fetch(app).catch(() => 0)) throw new Error('close Azouz Downloader first, this test needs its port');
  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, DM_DIR: dir, DM_BIN: path.join(dir, 'bin') }, stdio: 'ignore' }); process.on('exit', () => srv.kill('SIGKILL'));
  for (let i = 0; i < 50 && !await fetch(app).catch(() => 0); i++) await sleep(200);
  const p = await c.newPage(); await p.goto(site);
  await (await c.newCDPSession(p)).send('Browser.setDownloadBehavior', { behavior: 'default' }); // Playwright's own handling skips the step where extensions are asked
  const jobs = async () => (await (await fetch(app + '/api/jobs')).json()).jobs, inBrowser = f => sw.evaluate(async f => (await chrome.downloads.search({})).filter(d => d.url.endsWith(f)).map(d => d.state), f);
  const until = async (fn, what) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await sleep(200); } throw new Error('timeout: ' + what); };
  const caught = async (link, name) => {
    const [w] = await Promise.all([c.waitForEvent('page', { timeout: 12000 }), p.click(`text="${link}"`)]);
    await w.waitForFunction(n => document.querySelector('#title').textContent === n, name); assert.match(await w.innerText('#dir'), /\S/);
    await until(async () => !(await inBrowser(link)).length, 'the browser still has it');
    await Promise.all([w.waitForEvent('close'), w.click('#ok')]); await until(async () => (await jobs()).some(j => j.title === name && j.status === 'done'), name + ' to finish');
    assert(fs.readFileSync(path.join(dir, 'downloads', name)).equals(data), 'file is corrupt');
  };
  const left = async f => { const n = (await jobs()).length, w = c.pages().length; await p.click(`text="${f}"`); await until(async () => (await inBrowser(f))[0] === 'complete', 'the browser to finish ' + f); assert.equal((await jobs()).length, n); assert.equal(c.pages().length, w, 'a window opened'); };
  await t('a clicked zip opens in the program, leaves the browser and arrives whole', () => caught('big.zip', 'big.zip'));
  await t('a link that redirects', () => caught('move', 'moved.zip'));
  await t('a server without ranges', () => caught('plain.zip', 'plain.zip'));
  await t('a file behind a sign-in stays with the browser', () => left('private.zip'));
  await t('a file that differs without the sign-in stays with the browser', () => left('wrong.zip'));
  await t('switched off: the browser downloads', async () => { await sw.evaluate(() => chrome.storage.local.set({ files: false })); await left('off.zip'); await sw.evaluate(() => chrome.storage.local.set({ files: true })); });
  await t('program closed: the browser downloads', async () => { srv.kill('SIGKILL'); await sleep(300); await p.click('text="closed.zip"'); await until(async () => (await inBrowser('closed.zip'))[0] === 'complete', 'the browser to finish'); });
  await c.close(); src.closeAllConnections(); src.close(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  console.log(failed ? `${failed} FAILED` : 'OK'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log(e); process.exit(1); });
