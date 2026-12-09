// Qaytar — Telegram Mini App rejimi.
// Ilova @qaytar_app_bot ichida ochilganda:
//  • Telegram'ning "Orqaga" tugmasi, ranglari va havolalari ishlaydi;
//  • daftar Telegram bulutiga (CloudStorage) avtomatik saqlanadi va shu yerdan tiklanadi.
// Oddiy brauzerda/telefonga o'rnatilgan ilovada bu fayl hech narsa qilmaydi.
(function () {
  const FLAG = 'qaytar.inTg';
  const inTg = /tgWebApp/.test(location.hash + location.search) || sessionStorage.getItem(FLAG) === '1';
  if (!inTg) return;
  sessionStorage.setItem(FLAG, '1');
  document.documentElement.classList.add('in-tg');

  const s = document.createElement('script');
  s.src = 'https://telegram.org/js/telegram-web-app.js';
  s.onload = start;
  document.head.appendChild(s);

  function start() {
    const W = window.Telegram && window.Telegram.WebApp;
    if (!W) return;
    // Telegram manzilga qo'shgan #tgWebAppData… qismini olib tashlaymiz (ichki sahifalar #sale, #pay ishlashi uchun)
    if (/tgWebApp/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    W.ready(); W.expand();
    paintChrome(W); setTimeout(() => paintChrome(W), 800);
    backButton(W);
    links(W);
    cloud(W);
  }

  // ---------- Ko'rinish ----------
  function toHex(c) {
    const m = String(c).match(/\d+(\.\d+)?/g); if (!m || m.length < 3) return null;
    return '#' + m.slice(0, 3).map(x => Math.round(+x).toString(16).padStart(2, '0')).join('');
  }
  function paintChrome(W) {
    const bg = toHex(getComputedStyle(document.body).backgroundColor);
    if (!bg) return;
    try { W.setHeaderColor(bg); W.setBackgroundColor(bg); if (W.setBottomBarColor) W.setBottomBarColor(bg); } catch (e) {}
  }

  // "Orqaga": ochiq oynani yopadi yoki Asosiy sahifaga qaytaradi
  function backButton(W) {
    if (!W.BackButton) return;
    const openDlg = () => [...document.querySelectorAll('dialog[open]')].pop();
    const sideOpen = () => { const sb = document.getElementById('sidebar'); return !!(sb && sb.classList.contains('open')); };
    W.BackButton.onClick(() => {
      const d = openDlg();
      if (d) { const x = d.querySelector('[data-close]'); if (x) x.click(); else d.close(); return; }
      if (sideOpen() && typeof closeSidebar === 'function') { closeSidebar(); return; }
      if (location.hash && window.qaytarGo) window.qaytarGo('home');
    });
    let shown = null;
    setInterval(() => {
      const need = !!(openDlg() || sideOpen() || location.hash);
      if (need !== shown) { shown = need; need ? W.BackButton.show() : W.BackButton.hide(); }
      // Mavzu almashsa, Telegram sarlavhasi ham shu rangga o'tadi
      paintChrome(W);
    }, 400);
  }

  // Tashqi havolalar: t.me — Telegram ichida, qolganlari — brauzerda
  function links(W) {
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented) return;
      const a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
      const href = a.href;
      if (/^https:\/\/t\.me\//.test(href)) { e.preventDefault(); W.openTelegramLink(href); return; }
      if (/^https?:/.test(href) && new URL(href).origin !== location.origin) { e.preventDefault(); W.openLink(href); }
    });
  }

  // ---------- Telegram bulutiga zaxira ----------
  // Telegram har foydalanuvchiga 1024 ta kalit × 4096 belgi beradi. Daftar (rasmlarsiz) JSON ko'rinishida
  // 4000 belgilik bo'laklarga bo'linadi. Ikki "slot" (a/b) navbat bilan yoziladi: yozish yarmida uzilsa ham
  // eski to'liq nusxa buzilmaydi. "qm" — qaysi slot amaldaligi va vaqti.
  const CHUNK = 4000, MAX_CHUNKS = 500, META = 'qm', SAVED = 'qaytar.savedAt', CLOUD_AT = 'qaytar.cloudAt';
  let CS = null, timer = null, busy = false, again = false, state = { st: 'idle', at: +localStorage.getItem(CLOUD_AT) || 0 };

  const call = (fn, ...args) => new Promise((res, rej) => {
    try { CS[fn](...args, (err, val) => (err ? rej(new Error(String(err))) : res(val))); } catch (e) { rej(e); }
  });
  function stripPhotos(d) {
    const c = JSON.parse(JSON.stringify(d));
    c.customers.forEach(x => { delete x.photo; });
    c.products.forEach(x => { delete x.photo; });
    if (c.settings) delete c.settings.shopLogo;
    return c;
  }
  // Bulutdan kelgan daftarga shu qurilmadagi rasmlarni qaytarib qo'yish
  function keepPhotos(data) {
    const cp = new Map(db.customers.filter(x => x.photo).map(x => [x.id, x.photo]));
    const pp = new Map(db.products.filter(x => x.photo).map(x => [x.id, x.photo]));
    (data.customers || []).forEach(x => { if (!x.photo && cp.has(x.id)) x.photo = cp.get(x.id); });
    (data.products || []).forEach(x => { if (!x.photo && pp.has(x.id)) x.photo = pp.get(x.id); });
    if (db.settings.shopLogo) { data.settings = data.settings || {}; if (!data.settings.shopLogo) data.settings.shopLogo = db.settings.shopLogo; }
    return data;
  }

  async function readMeta() {
    const raw = await call('getItem', META);
    try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  async function download(meta) {
    const keys = Array.from({ length: meta.n }, (_, i) => meta.slot + i);
    const vals = await call('getItems', keys);
    const text = keys.map(k => vals[k] || '').join('');
    if (text.length !== meta.len) throw new Error('incomplete');
    return JSON.parse(text);
  }
  async function upload() {
    if (busy) { again = true; return; }
    busy = true; setState('saving');
    try {
      const text = JSON.stringify(stripPhotos(db));
      const n = Math.ceil(text.length / CHUNK) || 1;
      if (n > MAX_CHUNKS) { setState('big'); return; }
      const old = await readMeta();
      const slot = old && old.slot === 'a' ? 'b' : 'a';
      for (let i = 0; i < n; i += 8) {
        await Promise.all(Array.from({ length: Math.min(8, n - i) }, (_, j) => call('setItem', slot + (i + j), text.slice((i + j) * CHUNK, (i + j + 1) * CHUNK))));
      }
      const ts = +localStorage.getItem(SAVED) || Date.now();
      await call('setItem', META, JSON.stringify({ v: 1, slot, n, len: text.length, ts, c: db.customers.length }));
      localStorage.setItem(CLOUD_AT, String(ts));
      setState('ok', ts);
    } catch (e) {
      setState('err');
    } finally {
      busy = false;
      if (again) { again = false; schedule(); }
    }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(upload, 1500); }

  function applyCloud(data, meta) {
    db = normalize(keepPhotos(data));
    localStorage.setItem(KEY, JSON.stringify(db));
    localStorage.setItem(SAVED, String(meta.ts)); localStorage.setItem(CLOUD_AT, String(meta.ts));
    if (typeof loadCur === 'function') loadCur();
    if (typeof applyLang === 'function') applyLang(LANG);
    setState('ok', meta.ts);
    toast(tr('cloud.restored'));
  }

  async function cloud(W) {
    if (!W.CloudStorage || !W.isVersionAtLeast || !W.isVersionAtLeast('6.9')) return;
    CS = W.CloudStorage;
    window.qaytarCloudSave = () => { localStorage.setItem(SAVED, String(Date.now())); schedule(); };
    // Ilova yopilayotganda kutib turgan saqlashni darhol yuborish
    document.addEventListener('visibilitychange', () => { if (document.hidden && timer) { clearTimeout(timer); timer = null; upload(); } });
    drawStatus();
    try {
      const meta = await readMeta();
      const savedAt = +localStorage.getItem(SAVED) || 0;
      const hasLocal = db.customers.length > 0;
      if (meta && meta.ts > savedAt) {
        // Shu qurilmada saqlash vaqti yo'q, lekin daftar bor — qaysi birini qoldirishni so'raymiz
        if (hasLocal && !savedAt && !confirm(tr('cloud.ask', { n: meta.c || 0, m: db.customers.length }))) { schedule(); return; }
        applyCloud(await download(meta), meta);
      } else if (hasLocal && (!meta || savedAt > meta.ts)) {
        if (!savedAt) localStorage.setItem(SAVED, String(Date.now()));
        schedule();
      } else if (meta) setState('ok', meta.ts);
    } catch (e) { setState('err'); }
  }

  // ---------- Sozlamalar → Zaxira nusxa: bulut holati ----------
  function setState(st, at) { state = { st, at: at || state.at }; drawStatus(); }
  function drawStatus() {
    const body = document.querySelector('.set-item[data-set="backup"] .si-body'); if (!body) return;
    let el = document.getElementById('cloudStat');
    if (!el) { el = document.createElement('div'); el.id = 'cloudStat'; el.className = 'cloud-stat'; body.prepend(el); }
    const t = state.at ? new Date(state.at).toLocaleString(LANG === 'en' ? 'en-GB' : 'ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const line = { saving: tr('cloud.saving'), err: tr('cloud.err'), big: tr('cloud.big'), ok: tr('cloud.ok', { t }), idle: state.at ? tr('cloud.ok', { t }) : tr('cloud.wait') }[state.st];
    el.className = 'cloud-stat ' + state.st;
    el.innerHTML = `<b>${tr('cloud.title')}</b><span>${esc(line)}</span><small>${tr('cloud.note')}</small>`;
  }
  window.qaytarCloudDraw = drawStatus;
})();
