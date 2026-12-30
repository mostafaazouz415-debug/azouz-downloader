// Floating download button over the video that is playing.
(() => {
  const started = new WeakMap(), PERMA = /\/(watch\?v=|shorts\/|status\/\d|pin\/\d|reel\/|videos?\/\d)/;
  const TOOL = 'http://127.0.0.1:8765', TEXT = { ar: ['⬇ حمّل الفيديو', 'اخفي الزرار', 'وافق من الشباك', 'شغّل الأداة الأول'], en: ['⬇ Download video', 'Hide button', 'Confirm in the window', 'Open the tool first'] };
  let text = TEXT.ar;
  // the language is chosen in the tool's own page; remember it for every other site
  if (location.origin === TOOL) document.addEventListener('DOMContentLoaded', () => chrome.storage.local.set({ lang: document.documentElement.lang }));
  const setLang = l => { text = TEXT[l] || TEXT.ar; if (btn) { btn.textContent = btn.ariaLabel = text[0]; box.dir = l === 'en' ? 'ltr' : 'rtl'; } };
  chrome.storage.local.get('lang').then(s => setLang(s.lang));
  chrome.storage.onChanged.addListener(c => c.lang && setLang(c.lang.newValue));
  let video, dismissed, timer, host, btn, box;

  function permalink(v) {
    if (PERMA.test(location.href)) return location.href;
    // feeds: the nearest link around this video that points at a single post
    for (let e = v.parentElement, i = 0; e && i < 12; e = e.parentElement, i++) {
      const links = new Set([...e.querySelectorAll('a[href]')].map(a => a.href).filter(h => h.startsWith(location.origin) && PERMA.test(h)));
      if (links.size) return [...links][0];
    }
    return '';
  }
  function build() {
    host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;display:none';
    box = document.createElement('div');
    box.dir = text === TEXT.en ? 'ltr' : 'rtl';
    box.style.cssText = 'display:flex;background:#007c78;border-radius:6px;overflow:hidden;box-shadow:0 2px 10px #0006';
    const make = (text, pad, label) => {
      const b = document.createElement('button');
      b.textContent = text; b.ariaLabel = label;
      b.style.cssText = `all:unset;cursor:pointer;color:#fff;font:600 14px/36px "Segoe UI",Tahoma,sans-serif;padding:0 ${pad}px`;
      b.onmouseenter = () => { b.style.background = '#00625f'; }; b.onmouseleave = () => { b.style.background = ''; }; b.onmousedown = () => { b.style.background = '#024d4b'; }; b.onmouseup = b.onmouseenter;
      box.append(b); return b;
    };
    btn = make(text[0], 14, text[0]);
    const x = make('×', 10, text[1]);
    btn.addEventListener('click', async e => {
      if (!e.isTrusted) return; // a page script must not start downloads
      const v = video;
      let ok = false;
      try {
        ok = await chrome.runtime.sendMessage({ type: 'video', page: location.href, permalink: permalink(v), since: started.get(v) || 0,
          src: /^https?:/.test(v.currentSrc) ? v.currentSrc : '' });
      } catch {}
      btn.textContent = text[ok ? 2 : 3];
      setTimeout(() => { btn.textContent = text[0]; }, 2500);
    });
    x.addEventListener('click', () => { dismissed = video; place(); });
    for (const t of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick']) host.addEventListener(t, e => e.stopPropagation());
    host.attachShadow({ mode: 'closed' }).append(box);
  }
  function place() {
    if (!video?.isConnected) { clearInterval(timer); timer = 0; host.style.display = 'none'; return; }
    const r = video.getBoundingClientRect(), fs = document.fullscreenElement;
    const parent = fs && fs.tagName !== 'VIDEO' ? fs : document.documentElement;
    if (host.parentNode !== parent) parent.append(host);
    const show = video !== dismissed && r.width >= 200 && r.height >= 110 && r.bottom > 40 && r.top < innerHeight - 40;
    host.style.display = show ? 'block' : 'none';
    host.style.top = Math.max(r.top, 0) + 10 + 'px';
    host.style.left = Math.max(r.left, 0) + 10 + 'px';
  }
  document.addEventListener('loadstart', e => { if (e.target.tagName === 'VIDEO') started.set(e.target, Date.now()); }, true);
  document.addEventListener('playing', e => {
    if (e.target.tagName !== 'VIDEO') return;
    if (!host) build();
    video = e.target; place();
    timer ||= setInterval(place, 250);
  }, true);
  addEventListener('scroll', () => host && place(), { passive: true, capture: true });
})();
