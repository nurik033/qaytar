// Qaytar — daftarni sinxronlash (telefondagi ilova ↔ Telegram ichidagi Qaytar).
// Daftar (rasmlarsiz) Qaytar bot serveriga saqlanadi:
//  • telefondagi ilova — "Telegram'ga ulash" bergan maxfiy kalit bilan;
//  • Telegram ichidagisi — Telegram imzolagan initData bilan.
// Ikkalasi bitta foydalanuvchiga tushadi, shuning uchun bitta daftarni ko'radi.
// Har o'zgarish bir necha soniyadan keyin yuboriladi; ilova ochilganda va har daqiqada yangisi olinadi.
(function () {
  const SERVER = (window.QAYTAR_BOT_SERVER_OVERRIDE || (typeof QAYTAR_BOT_SERVER !== 'undefined' ? QAYTAR_BOT_SERVER : '') || '').replace(/\/+$/, '');
  const VER = 'qaytar.syncV', DIRTY = 'qaytar.dirty', AT = 'qaytar.syncAt';
  const DEBOUNCE = 4000, PULL_EVERY = 60000;
  let timer = null, busy = false, again = false, gen = 0, started = false;
  let state = { st: 'idle', at: +localStorage.getItem(AT) || 0 };

  function auth() {
    const W = window.Telegram && window.Telegram.WebApp;
    if (W && W.initData) return { initData: W.initData };
    try {
      const c = JSON.parse(localStorage.getItem('qaytar.tg') || 'null');
      if (c && c.mode === 'shared' && c.key) return { key: c.key };
    } catch (e) {}
    return null;
  }
  async function api(path, body) {
    const res = await fetch(SERVER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    return { status: res.status, ...j };
  }

  function stripPhotos(d) {
    const c = JSON.parse(JSON.stringify(d));
    (c.customers || []).forEach(x => { delete x.photo; });
    (c.products || []).forEach(x => { delete x.photo; });
    if (c.settings) delete c.settings.shopLogo;
    return c;
  }
  // Serverdan kelgan daftarga shu qurilmadagi rasmlarni qaytarib qo'yish
  function keepPhotos(data) {
    const cp = new Map(db.customers.filter(x => x.photo).map(x => [x.id, x.photo]));
    const pp = new Map(db.products.filter(x => x.photo).map(x => [x.id, x.photo]));
    (data.customers || []).forEach(x => { if (!x.photo && cp.has(x.id)) x.photo = cp.get(x.id); });
    (data.products || []).forEach(x => { if (!x.photo && pp.has(x.id)) x.photo = pp.get(x.id); });
    if (db.settings.shopLogo) { data.settings = data.settings || {}; if (!data.settings.shopLogo) data.settings.shopLogo = db.settings.shopLogo; }
    return data;
  }
  const ownBot = () => { try { const c = JSON.parse(localStorage.getItem('qaytar.tg') || 'null'); return !!(c && c.mode !== 'shared'); } catch (e) { return false; } };
  const isEmpty = () => !db.customers.length && !db.products.length;
  const dirty = () => localStorage.getItem(DIRTY) === '1';
  const ver = () => +localStorage.getItem(VER) || 0;
  function synced(v) { localStorage.setItem(VER, String(v)); localStorage.setItem(AT, String(v)); setState('ok', v); }

  function apply(text, v) {
    db = normalize(keepPhotos(JSON.parse(text)));
    localStorage.setItem(KEY, JSON.stringify(db));
    localStorage.removeItem(DIRTY);
    synced(v);
    if (typeof loadCur === 'function') loadCur();
    if (typeof applyLang === 'function') applyLang(LANG);
    toast(tr('cloud.restored'));
  }

  // Serverdagi yangi nusxani olish. Shu qurilmada yuborilmagan o'zgarish ham bo'lsa (yoki bu qurilma hali
  // hech sinxronlanmagan bo'lsa) — qaysi daftarni qoldirishni foydalanuvchidan so'raymiz.
  async function pull(manual) {
    const a = auth(); if (!a || busy) return;
    if (!manual && document.querySelector('dialog[open]')) return;   // oyna ochiq paytda daftarni almashtirmaymiz
    busy = true;
    let next = null;
    try {
      const r = await api('/sync/get', { ...a, since: ver() });
      if (r.status === 401) { setState('off'); return; }
      if (!r.ok) throw new Error(r.error);
      if (r.data && r.v !== ver()) {
        const unsure = (dirty() || !ver()) && !isEmpty();
        if (unsure && !confirm(tr('cloud.ask', { n: r.c || 0, m: db.customers.length }))) next = () => push(true);
        else apply(r.data, r.v);
      } else if (!r.v && !isEmpty()) { localStorage.setItem(DIRTY, '1'); next = () => push(); }   // serverda hali daftar yo'q
      else if (dirty()) next = () => push();
      else if (r.v) synced(r.v);
    } catch (e) { setState('err'); }
    finally { busy = false; }
    if (next) next();
  }

  async function push(force) {
    const a = auth(); if (!a) return;
    if (busy) { again = true; return; }
    busy = true; setState('saving');
    const g = gen;
    let next = null;
    try {
      const r = await api('/sync/put', { ...a, base: ver(), force: !!force, data: JSON.stringify(stripPhotos(db)) });
      if (r.status === 409) next = () => pull(true);   // boshqa qurilma yangiroq yozgan
      else if (r.status === 413) setState('big');
      else if (r.status === 401) setState('off');
      else if (!r.ok) throw new Error(r.error);
      else { if (g === gen) localStorage.removeItem(DIRTY); synced(r.v); }
    } catch (e) { setState('err'); }
    finally { busy = false; }
    if (next) next();
    else if (again) { again = false; schedule(); }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(() => { timer = null; push(); }, DEBOUNCE); }

  window.qaytarCloudSave = () => {
    gen++; localStorage.setItem(DIRTY, '1');
    if (auth()) schedule();
  };

  window.qaytarSyncStart = () => {
    if (!SERVER) return;
    drawStatus();
    if (!auth()) { setState('off'); return; }
    pull(true);
    if (started) return;
    started = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (timer) { clearTimeout(timer); timer = null; push(); } }
      else pull();
    });
    window.addEventListener('online', () => pull());
    setInterval(() => { if (!document.hidden && !timer) pull(); }, PULL_EVERY);
  };

  // ---------- Sozlamalar → Zaxira nusxa: sinxronlash holati ----------
  function setState(st, at) { state = { st, at: at || state.at }; drawStatus(); }
  function drawStatus() {
    const body = document.querySelector('.set-item[data-set="backup"] .si-body'); if (!body || !SERVER) return;
    let el = document.getElementById('cloudStat');
    if (!el) { el = document.createElement('div'); el.id = 'cloudStat'; el.className = 'cloud-stat'; body.prepend(el); }
    const st = auth() ? state.st : 'off';
    const t = state.at ? new Date(state.at).toLocaleString(LANG === 'en' ? 'en-GB' : 'ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const line = { saving: tr('cloud.saving'), err: tr('cloud.err'), big: tr('cloud.big'), off: ownBot() ? tr('cloud.offOwn', { d: tr('tg.disconnect') }) : tr('cloud.off'), ok: tr('cloud.ok', { t }), idle: state.at ? tr('cloud.ok', { t }) : tr('cloud.wait') }[st];
    el.className = 'cloud-stat ' + st;
    el.innerHTML = `<b>${tr('cloud.title')}</b><span>${esc(line)}</span>${st === 'off' ? '' : `<small>${tr('cloud.note')}</small>`}`;
  }
  window.qaytarCloudDraw = drawStatus;

  // Telegram ichida — tg.js Telegram kutubxonasi yuklangach boshlaydi; oddiy ilovada — darhol
  if (!document.documentElement.classList.contains('in-tg')) window.qaytarSyncStart();
})();
