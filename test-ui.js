// node test-ui.js : the window in a real browser, on the real server with a temporary folder and a local file server.
// Needs playwright-core (CI installs it for the run) and Edge, Chrome or Playwright's Chromium. Without them it is skipped, except on CI, where it fails.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), assert = require('assert');
const { spawn } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-ui-')), out = path.join(dir, 'downloads'), data = crypto.randomBytes(12e6), url = 'http://127.0.0.1:8802', files = 'http://127.0.0.1:8801/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let expired = false, slow = 150; // ms between chunks
const src = http.createServer(async (q, r) => {
  const old = () => expired && q.url.includes('key=old'); if (old()) return r.writeHead(403).end();
  const [, a, b] = /bytes=(\d+)-(\d*)/.exec(q.headers.range), s = +a, e = b ? +b : data.length - 1;
  r.writeHead(206, { 'content-type': 'video/mp4', etag: '"x"', 'content-length': e - s + 1, 'content-range': `bytes ${s}-${e}/${data.length}` });
  for (let i = s; i <= e && !r.destroyed; i += 8192) { if (old()) return r.destroy(); r.write(data.subarray(i, Math.min(i + 8192, e + 1))); if (e > s) await sleep(slow); }
  r.end();
});
async function browser() {
  let pw; for (const m of ['playwright-core', 'playwright']) try { pw ||= require(m); } catch {}
  if (!pw) throw new Error('playwright-core is not installed');
  const why = []; for (const channel of ['msedge', 'chrome', undefined]) try { return await pw.chromium.launch({ channel }); } catch (e) { why.push(`${channel || 'chromium'}: ${e.message.split('\n')[0]}`); }
  throw new Error('no browser started. ' + why.join(' | '));
}
let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + ': ' + String(e.message).replace(/\s+/g, ' ').slice(0, 900)); } };

(async () => {
  let b; try { b = await browser(); } catch (e) { console.log((process.env.CI ? 'FAILED: ' : 'SKIPPED, the window was not tested: ') + e.message); fs.rmSync(dir, { recursive: true, force: true }); process.exit(process.env.CI ? 1 : 0); }
  console.log('browser ' + b.version());
  await new Promise(r => src.listen(8801, '127.0.0.1', r));
  fs.mkdirSync(out); fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ linked: true, lang: 'en' }));
  const app = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, DM_DIR: dir, DM_PORT: 8802, DM_RETRY: 300, DM_STALL: 3000, DM_BIN: path.join(dir, 'bin') }, stdio: 'ignore' });
  process.on('exit', () => app.kill('SIGKILL'));
  for (let i = 0; i < 50 && !await fetch(url).catch(() => 0); i++) await sleep(200);
  const p = await b.newPage({ viewport: { width: 1120, height: 700 } }), errors = []; p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && !/status of 400/.test(m.text()) && errors.push(m.text())); // 400: the bad link below
  const jobs = async () => (await (await fetch(url + '/api/jobs')).json()).jobs, row = (name, state = '') => p.locator(`#rows .row${state}`, { hasText: name });
  const counts = async want => { const get = () => p.$$eval('#lists .n', n => n.map(x => +x.textContent)); for (let i = 0; i < 40 && String(await get()) !== String(want); i++) await sleep(200); assert.deepEqual(await get(), want); };
  await p.goto(url); await p.waitForSelector('#empty h2');

  await t('several links: good ones are added, a bad one stays in the field', async () => {
    await p.fill('#url', files + 'one.mp4\nnonsense\n' + files + 'two.mp4?key=old'); assert.match(await p.innerText('#send'), /3$/); await p.click('#send');
    await row('one.mp4', '.running').waitFor(); await row('two.mp4', '.running').waitFor();
    assert.equal(await p.inputValue('#url'), 'nonsense'); assert(await p.innerText('#msg')); assert.equal((await jobs()).length, 2);
  });
  await t('pause and resume, from the toolbar and from the row', async () => {
    await row('one.mp4').locator('.stat').click();
    await p.click('#bPause'); await row('one.mp4', '.paused').waitFor(); await p.click('#bResume'); await row('one.mp4', '.running').waitFor();
    await row('one.mp4').locator('.go button').click(); await row('one.mp4', '.paused').waitFor(); await row('one.mp4').locator('.go button').click(); await row('one.mp4', '.running').waitFor();
    await p.click('#bPauseAll'); await counts([2, 0, 2, 0]); await p.click('#bResumeAll'); await counts([2, 2, 0, 0]);
  });
  await t('counts, and each list shows what it counts', async () => {
    await p.click('#bPause'); await counts([2, 1, 1, 0]);
    for (const [list, n] of [['run', 1], ['stop', 1], ['done', 0], ['all', 2]]) { await p.click(`#lists [data-k=${list}]`); assert.equal(await p.locator('#rows .row').count(), n, list); }
  });
  await t('delete asks: Cancel keeps the download, Yes removes it', async () => {
    await row('one.mp4').locator('.stat').click(); await p.keyboard.press('Delete'); await p.click('#askNo'); assert.equal((await jobs()).length, 2);
    await p.keyboard.press('Delete'); await p.click('#askYes'); await counts([1, 1, 0, 0]); assert.equal(await row('one.mp4').count(), 0);
  });
  await t('an expired link takes a new one and the file comes out whole', async () => {
    await p.waitForFunction(() => parseInt(document.querySelector('#rows .w').textContent.replace(/\D/g, '')) > 5);
    expired = true; await row('two.mp4', '.expired').waitFor({ timeout: 40000 }); const had = (await jobs())[0].received; assert(had > 0);
    await row('two.mp4').locator('.stat').click(); await p.fill('#rUrl', files + 'two.mp4?key=new'); await p.click('#rGo'); await p.waitForSelector('#rMsg.ok'); assert((await jobs())[0].received >= had, 'the saved part was lost');
    slow = 1; await row('two.mp4', '.done').waitFor({ timeout: 40000 }); assert(fs.readFileSync(path.join(out, 'two.mp4')).equals(data), 'file is corrupt');
  });
  await t('clear done asks, empties the list and keeps the file', async () => {
    await p.click('#bClear'); await p.click('#askYes'); await counts([0, 0, 0, 0]); assert(fs.existsSync(path.join(out, 'two.mp4')));
  });
  await t('an empty list shows the icon of its own state', async () => {
    for (const [k, i] of [['run', '#i-down'], ['stop', '#i-play'], ['done', '#i-check'], ['all', '#brand']]) { await p.click(`[data-k=${k}]`); assert.equal(await p.getAttribute('#empty use', 'href'), i, k); }
  });
  await t('no figure is cut short at 1120 and 760, in both languages', async () => {
    const now = Date.now(), j = (id, o) => ({ id, title: id, status: 'paused', percent: 88, speed: 0, eta: null, total: 100e9, error: '', errorCode: null, addedAt: now, startedAt: now, finishedAt: null, received: 88.88e9, avgSpeed: 888.8e6, peakSpeed: 888.8e6, activeMs: 5e6, host: 'example.com', ext: 'mp4', quality: '1080', resumable: true, ...o });
    const longest = [j('a'), j('b', { received: 888.8e6 }), j('c', { status: 'error' }), j('d', { status: 'error', errorCode: 'expired' }), j('e', { status: 'error', errorCode: 'expired', received: 888.8e6 }), j('f', { status: 'queued', received: 888.8e6 }), j('g', { status: 'error', resumable: false }),
      j('h', { status: 'running', speed: 888.8e6, eta: 3599 }), j('i', { status: 'running', total: 0, percent: 0, speed: 1e6 }), j('k', { status: 'done', finishedAt: new Date(2025, 11, 28, 22, 58).getTime(), addedAt: new Date(2025, 8, 28, 22, 58).getTime() })];
    await p.route('**/api/jobs', r => r.fulfill({ json: { engine: true, linked: true, extension: '', jobs: longest } })); const cut = [];
    for (const lang of ['en', 'ar']) {
      await fetch(url + '/api/lang', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang }) }); await p.reload(); await p.waitForSelector('#rows [data-id=k]');
      for (const width of [1120, 760]) { await p.setViewportSize({ width, height: 700 });
        for (const s of await p.$$eval('#rows .row > :not(.name), #rows .st > *, #rows .row > :not(.name) > .cut, #cols button', e => e.filter(x => x.offsetParent && x.scrollWidth > x.clientWidth).map(x => `"${x.innerText}" ${x.scrollWidth}/${x.clientWidth}`))) cut.push(`${lang} ${width} ${s}`); }
    }
    assert.deepEqual(cut, []);
  });
  await t('no errors on the page', async () => assert.deepEqual(errors, []));

  await b.close(); app.kill('SIGKILL'); src.closeAllConnections(); src.close(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  console.log(failed ? `${failed} FAILED` : 'OK'); process.exit(failed ? 1 : 0);
})().catch(e => { console.log(e); process.exit(1); });
