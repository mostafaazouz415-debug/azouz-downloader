const $ = id => document.getElementById(id);
const EN = { 'أعلى جودة': 'Best quality', 'جودة 1080': '1080p', 'جودة 720': '720p', 'جودة 480': '480p', 'صوت بس MP3': 'Audio only MP3', 'حمّل فيديو الصفحة دي': 'Download this page\'s video',
  'وافق من الشباك اللي ظهر.': 'Confirm in the window that opened.', 'الأداة مقفولة. شغّلها من أيقونة Azouz Downloader الأول.': 'The tool is closed. Open Azouz Downloader from the desktop first.',
  'اتلقط من الصفحة:': 'Found on this page:', 'فيديو بث': 'Stream', 'ملف ': 'File ', ' ميجا': ' MB', 'الجودة': 'Quality', 'امسك أي ملف المتصفح بينزّله': 'Catch every file the browser downloads' };
let words = {};
const T = s => words[s] || s;
(async () => {
  if ((await chrome.storage.local.get('lang')).lang === 'en') {
    words = EN; document.documentElement.lang = 'en'; document.documentElement.dir = 'ltr';
    for (const e of document.querySelectorAll('option, #page, label span')) e.textContent = T(e.textContent);
    $('q').ariaLabel = T('الجودة');
  }
  $('q').value = (await chrome.storage.local.get('quality')).quality || 'best'; // also used by the button over videos
  $('q').onchange = () => chrome.storage.local.set({ quality: $('q').value });
  $('files').checked = (await chrome.storage.local.get('files')).files !== false;
  $('files').onchange = () => chrome.storage.local.set({ files: $('files').checked });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const add = async (url, title) => {
    const ok = await chrome.runtime.sendMessage({ type: 'job', job: { url, title, referer: tab.url, quality: $('q').value } }).catch(() => false);
    $('msg').textContent = T(ok ? 'وافق من الشباك اللي ظهر.' : 'الأداة مقفولة. شغّلها من أيقونة Azouz Downloader الأول.');
  };
  $('page').onclick = () => add(tab.url);
  const k = 't' + tab.id, found = (await chrome.storage.session.get(k))[k] || [];
  if (found.length) $('list').textContent = T('اتلقط من الصفحة:');
  for (const f of found.reverse()) {
    const b = document.createElement('button');
    b.textContent = (f.stream ? T('فيديو بث') : T('ملف ') + (f.size ? (f.size / 1e6).toFixed(1) + T(' ميجا') : '')) + ' - ' + new URL(f.url).pathname.split('/').pop();
    b.title = f.url; b.onclick = () => add(f.url, tab.title); $('list').append(b);
  }
})();
