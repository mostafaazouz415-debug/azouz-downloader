// Notes media responses per tab (kept in session memory only) so the popup can offer them.
let chain = Promise.resolve();
const update = (tab, fn) => { chain = chain.then(async () => {
  const k = 't' + tab, list = fn((await chrome.storage.session.get(k))[k] || []);
  await chrome.storage.session.set({ [k]: list });
  await chrome.action.setBadgeText({ tabId: tab, text: list.length ? String(list.length) : '' });
}).catch(() => {}); };

chrome.webRequest.onHeadersReceived.addListener(d => {
  if (d.tabId < 0) return;
  if (d.type === 'main_frame') update(d.tabId, () => []);
  const h = n => d.responseHeaders.find(x => x.name.toLowerCase() === n)?.value || '';
  const type = h('content-type'), p = new URL(d.url).pathname;
  const media = /^(video|audio)\/|mpegurl|dash\+xml/i.test(type) || /\.(m3u8|mpd|mp4|webm)$/i.test(p);
  const piece = /mp2t|iso\.segment/i.test(type) || /\.(ts|m4s|aac)$/i.test(p) || /\.googlevideo\.com$/.test(new URL(d.url).hostname);
  if (d.statusCode >= 400 || !media || piece) return;
  const size = +(h('content-range').split('/')[1] || h('content-length')) || 0, stream = /mpegurl|dash\+xml/i.test(type) || /\.(m3u8|mpd)$/i.test(p);
  update(d.tabId, l => l.some(x => x.url === d.url) ? l : [...l, { url: d.url, size: stream ? 0 : size, stream, frame: d.frameId, at: d.timeStamp }].slice(-20));
}, { urls: ['<all_urls>'] }, ['responseHeaders']);
chrome.tabs.onRemoved.addListener(id => { chain = chain.then(() => chrome.storage.session.remove('t' + id)).catch(() => {}); });

const hello = () => fetch('http://127.0.0.1:8765/api/hello', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
chrome.runtime.onStartup.addListener(hello);
chrome.runtime.onInstalled.addListener(hello);
chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.create({ id: 'dl', title: 'حمّل بعزوز داونلودر', contexts: ['link', 'video', 'audio', 'page'] }));
// Every download goes through the tool's confirm window (size, quality, folder).
async function send(job, ms = 30000) {
  try {
    const r = await fetch('http://127.0.0.1:8765/api/prepare', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(job), signal: AbortSignal.timeout(ms) });
    if (!r.ok) return false;
    const { id } = await r.json(), w = await chrome.windows.getLastFocused().catch(() => ({}));
    const at = w.width ? { left: Math.round(w.left + (w.width - 540) / 2), top: Math.round(w.top + Math.max(0, (w.height - 500) / 2)) } : {};
    const open = extra => chrome.windows.create({ url: 'http://127.0.0.1:8765/confirm?' + id, type: 'popup', width: 540, height: 500, ...extra });
    await open(at).catch(() => open({}));
    return true;
  } catch { return false; }
}

// Any file the browser starts to download. The browser holds it while the tool checks the link, and carries on by itself if the tool is closed or cannot get the same file.
chrome.downloads.onDeterminingFilename.addListener((d, suggest) => {
  const links = [...new Set([d.url, d.finalUrl])].filter(u => /^https?:/.test(u) && new URL(u).host !== '127.0.0.1:8765'); // the first link outlives the one it redirects to
  if (!links.length || d.byExtensionId || d.incognito) return;
  (async () => {
    if ((await chrome.storage.local.get('files')).files !== false)
      for (const url of links) if (await send({ url, referer: d.referrer, file: true, size: d.fileSize > 0 ? d.fileSize : d.totalBytes }, 8000)) {
        await chrome.downloads.cancel(d.id).catch(() => {}); return chrome.downloads.erase({ id: d.id });
      }
    suggest();
  })().catch(() => suggest());
  return true;
});

// Players also load per-quality playlists: prefer the master playlist, the one listing all qualities.
async function pickStream(streams, since) {
  const text = await Promise.all(streams.map(s => fetch(s.url, { signal: AbortSignal.timeout(4000) }).then(r => r.text(), () => '')));
  const masters = streams.filter((s, i) => /#EXT-X-STREAM-INF|<MPD/.test(text[i]));
  return (masters.find(s => s.at >= since - 5000) || masters.at(-1) || streams.at(-1))?.url;
}

// The button over a playing video: direct file, else the stream this frame loaded for it, else let yt-dlp read the page.
chrome.runtime.onMessage.addListener((m, from, reply) => {
  if (m.type === 'job' && !from.tab) { send(m.job).then(reply); return true; }
  if (m.type !== 'video' || !from.tab) return;
  (async () => {
    const k = 't' + from.tab.id, { quality } = await chrome.storage.local.get('quality');
    const streams = ((await chrome.storage.session.get(k))[k] || []).filter(x => x.stream && x.frame === from.frameId);
    const media = m.permalink ? '' : m.src || await pickStream(streams, m.since);
    reply(await send({ url: media || m.permalink || m.page, title: media ? from.tab.title : '', referer: media ? m.page : from.tab.url, quality }));
  })();
  return true;
});
chrome.storage.onChanged.addListener(c => c.lang && chrome.contextMenus.update('dl', { title: c.lang.newValue === 'en' ? 'Download with Azouz Downloader' : 'حمّل بعزوز داونلودر' }));
chrome.contextMenus.onClicked.addListener(async (i, tab) => {
  const src = /^https?:/.test(i.srcUrl || '') ? i.srcUrl : '', url = i.linkUrl || src || i.pageUrl;
  const ok = await send({ url, referer: i.pageUrl, title: !i.linkUrl && src ? tab.title : '' });
  chrome.action.setBadgeText({ tabId: tab.id, text: ok ? '✓' : '!' });
});
