// node test.js : downloads from a slow local server, pauses, hard-kills the app, resumes, compares hashes.
// Then one check per way a resume can go wrong (LAB) and per figure shown in the list.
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
const boot = async () => { const c = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, DM_DIR: dir, DM_PORT: 8799, DM_STALL: 1500, DM_RETRY: 800, DM_BIN: path.join(dir, 'bin') }, stdio: 'inherit' }); await sleep(1000); return c; };
const post = (a, b, h = {}) => fetch(`${api}/api/${a}`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
const list = async () => (await (await fetch(api + '/api/jobs')).json()).jobs;
const wait = async (i, st) => { for (let n = 0; n < 60; n++) { const j = (await list())[i]; if (j.status === st) return j; assert(j.status !== 'error', j.error); await sleep(500); } throw new Error('timeout ' + st); };
/* ---------- LAB: one connection at about 320 KB/s, and every file can misbehave on its own ---------- */
const lab = {}, CHUNK = 16384, RATE = CHUNK / 0.05, some = (n = 9e5) => crypto.randomBytes(n);
const labUrl = p => 'http://127.0.0.1:8797/' + p, out = f => path.join(dir, 'downloads', f);
const labSrv = http.createServer(async (q, r) => {
  const f = lab[q.url.slice(1)]; if (!f || f.down) return r.writeHead(f?.down || 404).end();
  f.hits = (f.hits || 0) + 1;
  const m = f.ranges !== false && /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), s = m ? +m[1] : 0, e = m && m[2] ? +m[2] : f.data.length - 1;
  r.writeHead(m ? 206 : 200, { 'content-type': f.type || 'video/mp4', ...(!f.endless && { 'content-length': e - s + 1 }), ...(f.cd && { 'content-disposition': f.cd }), ...(f.tag && { etag: typeof f.tag === 'function' ? f.tag() : f.tag }), ...(f.lm && { 'last-modified': f.lm() }), ...(m && { 'content-range': `bytes ${s}-${e}/${f.data.length}` }) });
  f.sent ||= 0;
  for (let i = s; i <= e && !r.destroyed; i += CHUNK) {
    while (f.hang && e > s && !r.destroyed) await sleep(20); // the line went quiet without closing
    if (f.cut && e > s) return r.destroy();
    const c = f.data.subarray(i, Math.min(i + CHUNK, e + 1)); r.write(c); if (e > s) { f.sent += c.length; await sleep(50); }
  }
  while (f.endless && e > s && !r.destroyed) { r.write(Buffer.alloc(CHUNK)); await sleep(20); }
  r.end();
});
const byId = async id => (await list()).find(j => j.id === id);
const add = async p => { await post('add', { url: labUrl(p) }); return (await list()).at(-1).id; };
const until = async (id, ok, ms = 20000) => { let j; for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (ok(j = await byId(id))) return j; throw new Error('timeout at ' + JSON.stringify(j)); };
const partly = async (p, f) => { lab[p] = { data: some(), tag: `"${p}"`, ...f }; const id = await add(p); await until(id, j => j.percent > 25); await post('pause', { id }); await sleep(200); return id; };
const done = async (id, p) => { const j = await until(id, j => { assert(j.status !== 'error', j.error); return j.status === 'done'; }); assert.equal(sha(fs.readFileSync(out(p))), sha(lab[p].data), 'file is corrupt'); return j; };
const partFile = id => sha(fs.readFileSync(path.join(dir, '.partial', id, 'data.part')));
const near = (v, a, b, what) => assert(v >= a && v <= b, `${what}: ${v} not in ${a}..${b}`);
const failed = []; let app;
const t = async (name, fn) => { try { await fn(); console.log('  ok   ' + name); } catch (e) { failed.push(name); console.log('  FAIL ' + name + ': ' + String(e.message).split('\n')[0]); } };
const restart = async (edit = () => {}) => { app.kill('SIGKILL'); await sleep(300); edit(path.join(dir, 'jobs.json')); app = await boot(); };

async function figures() {
  await t('dates, sizes and speed of a plain download', async () => {
    lab['a.mp4'] = { data: some(), tag: '"a"' }; const t0 = Date.now(), id = await add('a.mp4'), j = await done(id, 'a.mp4');
    assert(t0 <= j.addedAt && j.addedAt <= j.startedAt && j.startedAt < j.finishedAt && j.finishedAt <= Date.now(), 'dates');
    assert.deepEqual([j.received, j.total, j.host, j.ext, j.quality, j.resumable], [9e5, 9e5, '127.0.0.1', 'mp4', 'best', true]);
    near(j.avgSpeed, RATE * 0.6, RATE * 1.15, 'avgSpeed'); assert(j.peakSpeed >= j.avgSpeed, 'peak below average'); near(j.activeMs, 2000, j.finishedAt - j.startedAt + 50, 'activeMs');
  });
  await t('a paused and crashed job keeps honest figures', async () => {
    const id = await partly('b.mp4'), a = await byId(id); await sleep(1500);
    const b = await byId(id); assert(a.activeMs > 0); assert.equal(b.activeMs, a.activeMs, 'the pause was counted'); assert.equal(b.received, a.received);
    await post('resume', { id }); await sleep(1100); await restart();
    const j = await byId(id); assert(j.activeMs >= a.activeMs, 'lost time'); assert.equal(j.startedAt, a.startedAt);
    const d = await done(id, 'b.mp4'); near(d.avgSpeed, RATE * 0.6, RATE * 1.15, 'avgSpeed'); near(d.peakSpeed, d.avgSpeed, RATE * 1.4, 'peakSpeed'); assert.equal(d.startedAt, a.startedAt);
  });
  await t('average speed never spikes while running', async () => {
    lab['c.mp4'] = { data: some(), tag: '"c"' }; const id = await add('c.mp4');
    await until(id, j => { if (j.avgSpeed !== null) near(j.avgSpeed, 0, RATE * 1.3, 'avgSpeed'); return j.status === 'done'; });
  });
  await t('v1.8 list loads with nulls and an old job resumes', async () => {
    const id = await partly('d.mp4');
    await restart(db => {
      const v18 = JSON.parse(fs.readFileSync(db)).map(j => { for (const k of ['addedAt', 'startedAt', 'finishedAt', 'bytes', 'activeMs', 'peakSpeed', 'received']) delete j[k]; return j; });
      fs.writeFileSync(db, JSON.stringify([...v18, { id: 'old', url: 'https://www.example.com/x', title: 'Part 2.5 intro', pageTitle: '', referer: '', quality: 'best', dir: out(''), status: 'done', percent: 100, speed: 0, eta: null, error: '', total: 5 }]));
    });
    const o = await byId('old'); assert.deepEqual(['addedAt', 'startedAt', 'finishedAt', 'avgSpeed', 'peakSpeed', 'activeMs', 'resumable'].map(k => o[k]), Array(7).fill(null));
    assert.deepEqual([o.received, o.host, o.ext, o.quality], [5, 'example.com', '', 'best']);
    const p = await byId(id); assert(p.received > 2e5); assert.equal(p.avgSpeed, null);
    await post('resume', { id }); const j = await done(id, 'd.mp4'); assert.equal(j.addedAt, null); assert.equal(j.startedAt, null, 'invented a first start'); assert(j.finishedAt); assert.deepEqual([j.activeMs, j.avgSpeed, j.peakSpeed], [null, null, null], 'time before v2 is unknown');
  });
}
async function resuming() {
  await t('a silent line is dropped and picked up again', async () => {
    lab['stall.mp4'] = { data: some(), tag: '"s"' }; const id = await add('stall.mp4'); await until(id, j => j.percent > 25);
    lab['stall.mp4'].hang = true; await sleep(300); const ms = (await byId(id)).activeMs; setTimeout(() => { lab['stall.mp4'].hang = false; }, 1500);
    const h = lab['stall.mp4'].hits; await until(id, () => lab['stall.mp4'].hits > h, 5000); await done(id, 'stall.mp4'); assert(ms > 0);
  });
  await t('an outage longer than a few retries does not stop the job', async () => {
    lab['net.mp4'] = { data: some(), tag: '"n"' }; const id = await add('net.mp4'); await until(id, j => j.percent > 25);
    lab['net.mp4'].cut = true; await new Promise(r => { labSrv.close(r); labSrv.closeAllConnections(); }); await sleep(6500);
    lab['net.mp4'].cut = false; await new Promise(r => labSrv.listen(8797, '127.0.0.1', r)); await done(id, 'net.mp4'); near(lab['net.mp4'].sent, 9e5, 12e5, 'bytes sent');
  });
  await t('starting again while offline waits for the network', async () => {
    const id = await partly('boot.mp4'); await new Promise(r => { labSrv.close(r); labSrv.closeAllConnections(); });
    await post('resume', { id }); await sleep(1500); const s = (await byId(id)).status;
    await new Promise(r => labSrv.listen(8797, '127.0.0.1', r)); assert.equal(s, 'running'); await done(id, 'boot.mp4'); near(lab['boot.mp4'].sent, 9e5, 12e5, 'bytes sent');
  });
  await t('file changed on the server mid-download is never mixed', async () => {
    const f = lab['mix.mp4'] = { data: some(), tag: '"1"' }; const id = await add('mix.mp4'); await until(id, j => j.percent > 25);
    Object.assign(f, { data: some(), tag: '"2"', cut: true }); await sleep(200); f.cut = false;
    const j = await until(id, j => ['done', 'error'].includes(j.status)); assert.equal(j.status, 'error', 'reported done with a mixed file'); assert(/اتغيّر/.test(j.error), j.error);
  });
  for (const [name, change] of [['a changed file', { data: some(), tag: '"new"' }], ['a server that stopped taking ranges', { ranges: false }]]) await t('resume against ' + name + ' keeps the old part and says so', async () => {
    const p = name.length + '.mp4', id = await partly(p), before = partFile(id), old = { ...lab[p] }; Object.assign(lab[p], change); await post('resume', { id });
    const j = await until(id, j => ['done', 'error'].includes(j.status)); assert.equal(j.status, 'error'); assert.equal(partFile(id), before, 'part was wiped');
    Object.assign(lab[p], old, { ranges: true }); await post('resume', { id }); await done(id, p);
  });
  const stamp = () => new Date().toUTCString(), old = () => new Date(Date.now() - 1e8).toUTCString(), sparse = () => Buffer.concat([some(1e5), Buffer.alloc(8e5)]);
  for (const [name, before, after] of [['no tag', { tag: '' }, { data: some() }], ['no tag and mostly empty', { tag: '', data: sparse() }, { data: sparse() }], ['a new date', { tag: '', lm: old }, { data: some(), lm: stamp }],
    ['a tag that went away', {}, { data: some(), tag: '' }], ['a tag that appeared', { tag: '' }, { data: some(), tag: '"new"' }]]) await t('same-size replacement, ' + name + ': refused on resume', async () => {
    const p = name.replace(/ /g, '-') + '.mp4', id = await partly(p, before), part = partFile(id); Object.assign(lab[p], after); await post('resume', { id });
    const j = await until(id, j => ['done', 'error'].includes(j.status)); assert.equal(j.status, 'error', 'reported done with a mixed file'); assert(/اتغيّر/.test(j.error), j.error); assert.equal(partFile(id), part, 'part was touched');
  });
  for (const tag of ['', '"m"']) await t(`same-size replacement mid-download, ${tag ? 'tag went away' : 'never had a tag'}: refused`, async () => {
    const p = tag ? 'gone.mp4' : 'none.mp4', f = lab[p] = { data: some(), tag }, id = await add(p); await until(id, j => j.percent > 25);
    Object.assign(f, { data: some(), tag: '', cut: true }); await sleep(200); f.cut = false;
    const j = await until(id, j => ['done', 'error'].includes(j.status)); assert.equal(j.status, 'error', 'reported done with a mixed file'); assert(/اتغيّر/.test(j.error), j.error);
  });
  await t('a tag that comes and goes on the same file does not stop it', async () => {
    const f = lab['flip.mp4'] = { data: some(), tag: '"f"' }, id = await add('flip.mp4'); await until(id, j => j.percent > 25);
    Object.assign(f, { tag: '', cut: true }); await sleep(200); f.cut = false; await until(id, j => j.percent > 60); await post('pause', { id }); await sleep(200);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'))).find(j => j.id === id).tag, '"f"', 'good tag was lost'); await post('resume', { id }); await done(id, 'flip.mp4');
  });
  await t('a reply that never ends stops at the last byte', async () => { lab['endless.mp4'] = { data: some(1e5), tag: '"e"', endless: true }; const id = await add('endless.mp4'); await until(id, j => j.status === 'done', 6000); await done(id, 'endless.mp4'); });
  await t('file names from the server are safe on Windows', async () => {
    for (const [sent, want] of [['x\u202e4pm.exe', 'x4pm.exe'], ['dots.mp4. . ', 'dots.mp4'], ['CON.mp4', '_CON.mp4'], ['nul', '_nul.mp4'], ['com1.tar.gz', '_com1.tar.gz'], ['Lpt\u00b9 .mp4', '_Lpt\u00b9.mp4'], ['desktop.ini', '_desktop.ini'], ['console.mp4', 'console.mp4'], ['\u0641\u064a\u062f\u064a\u0648.mp4', '\u0641\u064a\u062f\u064a\u0648.mp4']]) {
      lab.n = { data: some(100), tag: '"n"', cd: "attachment; filename*=UTF-8''" + encodeURIComponent(sent) }; const id = await add('n'); await until(id, j => j.status === 'done' || assert(j.status !== 'error', j.error));
      assert(fs.readdirSync(out('')).includes(want), JSON.stringify([sent, want, (await byId(id)).title]));
    }
  });
  if (process.platform === 'win32') await t('a finished file carries the mark of the web', async () => {
    lab['web.mp4'] = { data: some(1e4), tag: '"w"' }; await done(await add('web.mp4'), 'web.mp4'); assert(/ZoneId=3/.test(fs.readFileSync(out('web.mp4') + ':Zone.Identifier', 'utf8')));
  }); else console.log('  SKIP mark of the web: needs Windows');
  await t('a server that stamps every reply with the current time still resumes', async () => {
    const id = await partly('now.mp4', { tag: '', lm: () => new Date().toUTCString() }); await sleep(1100); await post('resume', { id }); await done(id, 'now.mp4'); near(lab['now.mp4'].sent, 9e5, 12e5, 'bytes sent');
  });
  let turn = 0; const fresh = () => `"t${++turn}"`;
  await t('a server with a new tag on every reply: fresh download and resume both finish', async () => {
    lab['turn.mp4'] = { data: some(), tag: fresh }; await done(await add('turn.mp4'), 'turn.mp4');
    const id = await partly('turn2.mp4', { tag: fresh }); await post('resume', { id }); await done(id, 'turn2.mp4'); near(lab['turn2.mp4'].sent, 9e5, 12e5, 'bytes sent');
  });
  await t('same-size replacement, a new tag on every reply: refused on resume', async () => {
    const id = await partly('turn3.mp4', { tag: fresh }), part = partFile(id); lab['turn3.mp4'].data = some(); await post('resume', { id });
    const j = await until(id, j => ['done', 'error'].includes(j.status)); assert.equal(j.status, 'error', 'reported done with a mixed file'); assert(/اتغيّر/.test(j.error), j.error); assert.equal(partFile(id), part, 'part was touched');
  });
  await t('no range support: marked, restarts from zero, shorter second copy leaves no tail', async () => {
    lab['nr.mp4'] = { data: some(), ranges: false }; const id = await add('nr.mp4'); await until(id, j => j.received > 3e5); assert.equal((await byId(id)).resumable, false);
    Object.assign(lab['nr.mp4'], { data: some(1e5), cut: true }); await sleep(200); lab['nr.mp4'].cut = false; const j = await done(id, 'nr.mp4'); near(j.avgSpeed, 1, RATE * 1.3, 'avgSpeed');
  });
  await t('pausing during a retry frees the slot at once', async () => {
    const ids = []; for (const p of ['w1.mp4', 'w2.mp4', 'w3.mp4']) { lab[p] = { data: some(), tag: '"w"' }; ids.push(await add(p)); }
    for (const id of ids) await until(id, j => j.percent > 10); for (const p of ['w1.mp4', 'w2.mp4', 'w3.mp4']) Object.assign(lab[p], { cut: true, down: 503 });
    lab['slot.mp4'] = { data: some(), tag: '"slot"' }; const id = await add('slot.mp4'); await sleep(1500); // all three are now sleeping between retries
    for (const x of ids) await post('pause', { id: x }); await sleep(100); assert.equal((await byId(id)).status, 'running'); await done(id, 'slot.mp4');
  });
  await t('an unreadable list does not stop the app and is kept', async () => {
    let good; await restart(db => { good = fs.readFileSync(db); fs.writeFileSync(db, Buffer.alloc(200)); });
    assert.deepEqual(await list(), []); const bad = fs.readdirSync(dir).find(f => f.startsWith('jobs.json.bad')); assert(bad && fs.statSync(path.join(dir, bad)).size === 200);
    await restart(db => fs.writeFileSync(db, good)); assert((await list()).length > 5);
  });
}
async function listActions() {
  await t('pauseAll and resumeAll', async () => {
    const ids = []; for (const p of ['p1.mp4', 'p2.mp4', 'p3.mp4', 'p4.mp4']) { lab[p] = { data: some(), tag: `"${p}"` }; ids.push(await add(p)); }
    await sleep(800); assert.equal((await byId(ids[3])).status, 'queued'); assert.equal((await post('pauseAll', {})).status, 200); await sleep(300);
    for (const id of ids) assert.equal((await byId(id)).status, 'paused');
    assert.equal((await post('resumeAll', {})).status, 200); for (const [i, id] of ids.entries()) await done(id, `p${i + 1}.mp4`);
  });
  await t('relink: same file continues, anything else is refused and the part stays', async () => {
    const id = await partly('r.mp4'), before = partFile(id), data = lab['r.mp4'].data, url = labUrl('r2.mp4'), tag = '"r.mp4"';
    lab['r.mp4'].down = 403; await post('resume', { id }); const x = await until(id, j => j.status === 'error'); assert.equal(x.errorCode, 'expired');
    const refused = async (why, f, says = /محفوظ/) => { lab['r2.mp4'] = f; const r = await post('relink', { id, url }), e = (await r.json()).error; assert.equal(r.status, 400, why); assert(/محفوظ/.test(e) && says.test(e), why + ': ' + e); assert.equal(partFile(id), before, why + ' touched the part'); };
    await refused('other tag', { data, tag: '"z"' }, /ملف تاني/); await refused('other size', { data: some(8e5), tag }, /ملف تاني/); await refused('web page', { data, tag, type: 'text/html' });
    await refused('no ranges', { data, tag, ranges: false }); await refused('no tag, other content', { data: some() }, /ملف تاني/); await refused('dead link', undefined);
    assert.equal((await post('relink', { id, url: 'file:///etc/passwd' })).status, 400); assert.equal((await post('relink', { id: 'nope', url })).status, 400);
    assert.equal((await byId(id)).errorCode, 'expired'); lab['r2.mp4'] = { data, tag };
    assert.equal((await post('relink', { id, url })).status, 200); const j = await until(id, j => { assert(j.status !== 'error', j.error); assert.equal(j.errorCode, null); return j.status === 'done'; });
    assert.equal(sha(fs.readFileSync(out('r2.mp4'))), sha(data)); assert(lab['r2.mp4'].sent < 8e5, 'started again: ' + lab['r2.mp4'].sent); assert.equal((await post('relink', { id: j.id, url })).status, 400, 'finished job');
  });
  await t('relink without tags compares the content itself', async () => {
    const id = await partly('u.mp4', { tag: '' }); lab['u2.mp4'] = { data: lab['u.mp4'].data }; lab['u.mp4'].down = 403;
    assert.equal((await post('relink', { id, url: labUrl('u2.mp4') })).status, 200); await until(id, j => { assert(j.status !== 'error', j.error); return j.status === 'done'; }); assert.equal(sha(fs.readFileSync(out('u2.mp4'))), sha(lab['u2.mp4'].data));
  });
  await t('relink to a server without tags keeps the good tag', async () => {
    const id = await partly('k.mp4'); lab['k2.mp4'] = { data: lab['k.mp4'].data }; assert.equal((await post('relink', { id, url: labUrl('k2.mp4') })).status, 200);
    await until(id, j => { assert(j.status !== 'error', j.error); return j.status === 'done'; }); assert.equal(sha(fs.readFileSync(out('k2.mp4'))), sha(lab['k2.mp4'].data));
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'))).find(j => j.id === id).tag, '"k.mp4"');
  });
  await t('a link that expires mid-download is reported as expired', async () => {
    lab['e.mp4'] = { data: some(), tag: '"e"' }; const id = await add('e.mp4'); await until(id, j => j.percent > 25); Object.assign(lab['e.mp4'], { cut: true, down: 403 });
    const j = await until(id, j => j.status === 'error'); assert.equal(j.errorCode, 'expired'); assert(j.received > 2e5);
    Object.assign(lab['e.mp4'], { cut: false, down: 0 }); await post('resume', { id }); assert.equal((await byId(id)).errorCode, null); await done(id, 'e.mp4');
  });
  await t('clearDone empties the list only', async () => {
    const id = await partly('keep.mp4'), files = fs.readdirSync(out('')); assert.equal((await post('clearDone', {})).status, 200);
    const l = await list(); assert(l.every(j => j.status !== 'done')); assert(l.some(j => j.id === id)); assert.deepEqual(fs.readdirSync(out('')), files);
  });
}
async function sites() { // stand-in for yt-dlp printing the lines the real one prints: a 1 MB video stream, then 200 KB of audio
  if (process.platform === 'win32') return console.log('  SKIP site figures: the stand-in engine is a script, Windows needs a real .exe');
  fs.mkdirSync(path.join(dir, 'bin')); fs.writeFileSync(path.join(dir, 'bin', 'yt-dlp.exe'), `#!${process.execPath}
    const fs = require('fs'), a = process.argv, tmp = a.find(x => x.startsWith('temp:')).slice(5), home = a.find(x => x.startsWith('home:')).slice(5), at = f => { try { return +fs.readFileSync(tmp + '/' + f, 'utf8'); } catch { return 0; } };
    fs.writeFileSync(home + '/args.json', JSON.stringify(a));
    (async () => { console.log('@T@Two streams'); await new Promise(r => setTimeout(r, 1500));
      console.log('@S@1|1|[{"filesize": 1000000}, {"filesize_approx": 200000}]|1200000');
      for (const [f, size] of [['v|1.mp4', 1e6], ['a.m4a', 2e5]]) { if (at(f) === size) { console.log('@P@NA|' + size + '|NA|NA|' + f); continue; }
        for (let n = at(f); n < size;) { n = Math.min(size, n + 20000); fs.writeFileSync(tmp + '/' + f, String(n)); console.log('@P@' + n + '|' + size + '|NA|NA|' + f); await new Promise(r => setTimeout(r, 50)); } }
      fs.writeFileSync(home + '/two.mp4', Buffer.alloc(1190000)); console.log('@F@' + home + '/two.mp4'); })();`, { mode: 0o755 });
  await t('a page title cannot expand variables in the engine\'s file name', async () => {
    await post('add', { url: labUrl('page2'), title: '~/${HOME} $HOME %USERNAME%\u202e' }); lab['page2'] = lab['page'] = { data: Buffer.from('<html>'), type: 'text/html' };
    const id = (await list()).at(-1).id, f = out('args.json'); for (let i = 0; i < 60 && !fs.existsSync(f); i++) await sleep(100); await sleep(100); const a = JSON.parse(fs.readFileSync(f)), o = a[a.indexOf('-o') + 1];
    await post('remove', { id }); assert(!/\$|^~|\u202e|(^|[^%])%USER/.test(o), o); assert(/HOME/.test(o), o); await sleep(300);
  });
  await t('site job: total covers both streams, percent never drops, resume is not counted twice', async () => {
    lab['page'] = { data: Buffer.from('<html>'), type: 'text/html' }; const id = await add('page'); let last = 0, paused = false;
    const j = await until(id, j => {
      assert(j.status !== 'error', j.error); assert(j.percent >= last, `percent fell from ${last} to ${j.percent}`); last = j.percent;
      if (j.status === 'running' && j.percent) { assert.equal(j.total, 12e5); near(j.received, j.percent * 12e3 - 1, j.percent * 12e3 + 1, 'received'); if (j.avgSpeed) near(j.avgSpeed, 1e5, 4.4e5, 'avgSpeed'); }
      if (j.percent > 40 && !paused) { paused = true; post('pause', { id }).then(() => sleep(600)).then(() => post('resume', { id })); }
      return j.status === 'done';
    });
    assert(paused); assert.deepEqual([j.total, j.received, j.ext, j.resumable], [1190000, 1190000, 'mp4', null]); near(j.avgSpeed, 2e5, 4.2e5, 'avgSpeed'); near(j.activeMs, 2000, 5000, 'activeMs');
  });
}

{ // every Arabic string in the pages and server has an English one
  const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8'), { WORDS, ERRORS } = new Function(read('i18n.js') + ';return { WORDS, ERRORS }')();
  const ui = read('index.html') + read('confirm.html'), found = [...ui.matchAll(/T\('([^']*)'\)|>([^<>\n]*[ء-ي][^<>\n]*)<|(?:aria-label|title)="([^"]*[ء-ي][^"]*)"/g)].map(m => (m[1] ?? m[2] ?? m[3]));
  const missing = found.filter(t => !Object.hasOwn(WORDS, t)).concat([...read('server.js').matchAll(/'([^'\n]*[ء-ي][^'\n]*)'/g)].map(m => m[1]).filter(t => !Object.hasOwn(ERRORS, t)));
  assert(found.length > 40); assert.deepEqual(missing, []);
}
(async () => {
  await new Promise(r => src.listen(8798, '127.0.0.1', r));
  await new Promise(r => labSrv.listen(8797, '127.0.0.1', r)); app = await boot();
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
    if (process.platform === 'win32') { assert.equal((await post('trash', { id: plain })).status, 200); assert(!fs.existsSync(path.join(dir, 'downloads', 'plain.mp4'))); assert.equal((await list()).length, 1); }
    else console.log('  SKIP trash: the Recycle Bin step needs Windows');
    fs.unlinkSync(path.join(dir, 'downloads', 'فيديو_ تجربة.mp4')); assert.equal((await post('play', { id })).status, 400);
    await figures(); await resuming(); await listActions(); await sites();
    assert.deepEqual(failed, []);
    console.log('OK', { size: data.length, sentWithRetries: sent - data.length });
  } finally { app.kill('SIGKILL'); src.close(); src.closeAllConnections(); labSrv.close(); labSrv.closeAllConnections(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; });
