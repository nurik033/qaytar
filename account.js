// Qaytar — hisob (email + parol).
// Ilovadan foydalanish uchun hisobga kirish shart. Daftar hisobga saqlanadi (sync.js) va qaysi qurilmada
// kirilsa ham — telefon yoki kompyuter — o'sha daftar ochiladi.
//  • Parol serverga ochiq yuborilmaydi: shu yerda PBKDF2 bilan xeshlanadi.
//  • Ilova @qaytar_app_bot ga ulangan bo'lsa, shu Telegram hisobga bog'lanadi.
//  • Parol esdan chiqsa — 6 xonali kod Telegram'ga (bog'langan bo'lsa) yoki emailga yuboriladi.
//  • Google orqali kirish: accounts.google.com → server (id_token tekshiriladi) → ilovaga #gauth=<kod> bilan qaytadi.
(function () {
  const SERVER = (window.QAYTAR_BOT_SERVER_OVERRIDE || (typeof QAYTAR_BOT_SERVER !== 'undefined' ? QAYTAR_BOT_SERVER : '') || '').replace(/\/+$/, '');
  const AUTH = 'qaytar.auth', LAST = 'qaytar.lastEmail', GNONCE = 'qaytar.gnonce', PWHIDE = 'qaytar.pwHide';
  // Versiya bitta joydan olinadi: index.html dagi account.js?v=NN
  const APP_VER = ((document.currentScript && document.currentScript.src.match(/[?&]v=(\d+)/)) || [])[1] || '';
  const KEEP = ['qaytar.lang', 'qaytar.theme', 'qaytar.style', LAST, PWHIDE];
  const root = document.documentElement;
  const $a = (id) => document.getElementById(id);

  const getAuth = () => { try { return JSON.parse(localStorage.getItem(AUTH)) || null; } catch (e) { return null; } };
  const setAuth = (a) => { if (a) localStorage.setItem(AUTH, JSON.stringify(a)); else localStorage.removeItem(AUTH); };

  async function api(path, body) {
    let res;
    try { res = await fetch(SERVER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); }
    catch (e) { return { ok: false, error: 'net' }; }
    const j = await res.json().catch(() => ({ ok: false, error: 'net' }));
    return j;
  }
  // Parolni xeshlash (email — tuz). Server faqat shu natijani ko'radi.
  async function hashPass(email, pass) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('qaytar:' + email), iterations: 150000 }, key, 256);
    return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const normEmail = (e) => String(e || '').trim().toLowerCase();
  const okEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

  // ---------- Kirish ekrani ----------
  let view = 'login', resetEmail = '', resetVia = '', emailOn = false, googleId = null, note = '';
  const G_ICON = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
  const rnd = () => { const a = crypto.getRandomValues(new Uint8Array(18)); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  function loadConfig() {
    return api('/auth/config').then(r => {
      if (!r.ok) return;
      const ch = emailOn !== !!r.email || googleId !== (r.google || null);
      emailOn = !!r.email; googleId = r.google || null;
      if (ch && ['login', 'register', 'reset1'].includes(view) && root.classList.contains('noauth')) draw();
    });
  }
  // Google'ga yo'naltirish. nonce faqat shu qurilmada saqlanadi — qaytgan kod boshqa qurilmada ishlamaydi.
  function googleGo() {
    const nonce = rnd();
    localStorage.setItem(GNONCE, nonce);
    const local = location.hostname === 'localhost' ? location.origin + location.pathname : '';
    const q = new URLSearchParams({
      client_id: googleId, redirect_uri: SERVER + '/auth/google/cb', response_type: 'id_token', response_mode: 'form_post',
      scope: 'openid email', nonce, state: rnd() + '|' + local, prompt: 'select_account',
    });
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + q;
  }
  const scr = document.createElement('div');
  scr.id = 'authScr'; scr.setAttribute('role', 'dialog'); scr.setAttribute('aria-modal', 'true');
  document.body.appendChild(scr);

  function field(id, label, type, ac, val) {
    return `<div class="field"><label for="${id}">${tr(label)}</label><input id="${id}" type="${type}" autocomplete="${ac}" ${type === 'email' ? 'inputmode="email" autocapitalize="off" spellcheck="false"' : ''} value="${esc(val || '')}"></div>`;
  }
  // Parol maydoni: yozilayotgan parol ko'rinib turadi, ko'z tugmasi bilan yashirish mumkin (tanlov eslab qolinadi)
  const pwHidden = () => localStorage.getItem(PWHIDE) === '1';
  const eyeSvg = (hidden) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${hidden ? '' : '<path d="M4 4l16 16"/>'}</svg>`;
  function pwField(id, label, ac) {
    const h = pwHidden();
    return `<div class="field"><label for="${id}">${tr(label)}</label><div class="pw-wrap"><input id="${id}" data-pw type="${h ? 'password' : 'text'}" autocomplete="${ac}" autocapitalize="off" autocorrect="off" spellcheck="false" value=""><button type="button" class="pw-eye" aria-label="${tr(h ? 'acc.pwShow' : 'acc.pwHide')}" title="${tr(h ? 'acc.pwShow' : 'acc.pwHide')}">${eyeSvg(h)}</button></div></div>`;
  }
  function pwApply(forceHide) {
    const h = pwHidden();
    document.querySelectorAll('input[data-pw]').forEach(i => { i.type = h || forceHide ? 'password' : 'text'; });
    document.querySelectorAll('.pw-eye').forEach(b => { const t = tr(h ? 'acc.pwShow' : 'acc.pwHide'); b.title = t; b.setAttribute('aria-label', t); b.innerHTML = eyeSvg(h); });
  }
  document.addEventListener('mousedown', (e) => { if (e.target.closest && e.target.closest('.pw-eye')) e.preventDefault(); });   // klaviatura yopilib ketmasin
  document.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('.pw-eye')) return;
    localStorage.setItem(PWHIDE, pwHidden() ? '0' : '1'); pwApply();
  });
  function draw() {
    const localN = (typeof db !== 'undefined' && db.customers) ? db.customers.length : 0;
    let body = '';
    if (view === 'wait') {
      body = `<div class="auth-wait"><span class="spin" aria-hidden="true"></span><span>${tr('acc.gwait')}</span></div>`;
    } else if (view === 'login' || view === 'register') {
      const reg = view === 'register';
      body = `
        ${googleId ? `<button type="button" class="auth-google" id="auGoogle">${G_ICON}<span>${tr('acc.google')}</span></button>
        <div class="auth-or"><span>${tr('acc.or')}</span></div>` : ''}
        <div class="auth-tabs" role="tablist">
          <button type="button" role="tab" data-av="login" class="${reg ? '' : 'on'}" aria-selected="${!reg}">${tr('acc.tab.login')}</button>
          <button type="button" role="tab" data-av="register" class="${reg ? 'on' : ''}" aria-selected="${reg}">${tr('acc.tab.reg')}</button>
        </div>
        <form id="authForm" novalidate>
          ${field('auEmail', 'acc.email', 'email', 'username', resetEmail || localStorage.getItem(LAST) || '')}
          ${pwField('auPass', 'acc.pass', reg ? 'new-password' : 'current-password')}
          ${reg ? pwField('auPass2', 'acc.pass2', 'new-password') : ''}
          <div class="auth-err" id="auErr" role="alert">${esc(note)}</div>
          <button type="submit" class="primary auth-go" id="auGo">${tr(reg ? 'acc.btn.reg' : 'acc.btn.login')}</button>
        </form>
        ${reg && localN ? `<p class="auth-note">${tr('acc.localNote', { n: localN })}</p>` : ''}
        ${reg ? '' : `<button type="button" class="auth-link" data-av="reset1">${tr('acc.forgot')}</button>`}`;
    } else if (view === 'reset1') {
      body = `
        <h3 class="auth-h">${tr('acc.reset.title')}</h3>
        <p class="auth-note">${tr('acc.reset.desc')}</p>
        <form id="authForm" novalidate>
          ${field('auEmail', 'acc.email', 'email', 'username', resetEmail || localStorage.getItem(LAST) || '')}
          <div class="auth-err" id="auErr" role="alert">${esc(note)}</div>
          ${emailOn ? `<button type="submit" class="primary auth-go" data-via="email">${tr('acc.reset.email')}</button>` : ''}
          <button type="submit" class="${emailOn ? '' : 'primary '}auth-go" data-via="tg">${tr('acc.reset.tg')}</button>
        </form>
        <button type="button" class="auth-link" data-av="login">${tr('acc.back')}</button>`;
    } else if (view === 'reset2') {
      body = `
        <h3 class="auth-h">${tr('acc.reset.title')}</h3>
        <p class="auth-note ok">${resetVia === 'email' ? tr('acc.reset.sentEmail', { e: esc(resetEmail) }) : tr('acc.reset.sentTg')}</p>
        <form id="authForm" novalidate>
          <div class="field"><label for="auCode">${tr('acc.code')}</label><input id="auCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></div>
          ${pwField('auPass', 'acc.newPass', 'new-password')}
          ${pwField('auPass2', 'acc.pass2', 'new-password')}
          <div class="auth-err" id="auErr" role="alert">${esc(note)}</div>
          <button type="submit" class="primary auth-go">${tr('acc.reset.save')}</button>
        </form>
        <button type="button" class="auth-link" data-av="reset1">${tr('acc.back')}</button>`;
    }
    scr.innerHTML = `<div class="auth-card">
      <div class="auth-logo"><h1>Qaytar</h1><p>${tr(view === 'register' ? 'acc.sub_reg' : 'acc.sub_login')}</p></div>
      ${body}
      ${APP_VER ? `<p class="app-ver">${tr('app.ver', { v: APP_VER })}</p>` : ''}
    </div>`;
  }
  function show(v, msg) {
    view = v; note = msg || '';
    root.classList.add('noauth');
    draw();
    if (v !== 'wait') loadConfig();
    setTimeout(() => { const i = scr.querySelector('input:not([value]), input[value=""]') || scr.querySelector('input'); if (i) i.focus(); }, 50);
  }
  const errText = (code) => tr('acc.err.' + code) === 'acc.err.' + code ? tr('acc.err.net') : tr('acc.err.' + code);
  function fail(code) { note = errText(code); const e = $a('auErr'); if (e) e.textContent = note; busy(false); }
  function busy(on) {
    scr.querySelectorAll('.auth-go').forEach(b => { b.disabled = on; });
    const go = scr.querySelector('.auth-go.primary');
    if (go) go.classList.toggle('loading', on);
    pwApply(on);   // yuborilayotganda yashirin: brauzer parolni saqlashni taklif qila olsin
  }

  scr.addEventListener('click', (e) => {
    if (e.target.closest('#auGoogle')) { googleGo(); return; }
    const t = e.target.closest('[data-av]'); if (!t) return;
    const em = $a('auEmail'); if (em) resetEmail = normEmail(em.value);
    show(t.dataset.av);
  });
  scr.addEventListener('submit', async (e) => {
    e.preventDefault();
    const via = (e.submitter && e.submitter.dataset.via) || (emailOn ? 'email' : 'tg');
    note = ''; const er = $a('auErr'); if (er) er.textContent = '';
    if (view === 'login' || view === 'register') {
      const email = normEmail($a('auEmail').value), pass = $a('auPass').value;
      if (!okEmail(email)) return fail('email');
      if (pass.length < 6) return fail('pass');
      if (view === 'register' && pass !== $a('auPass2').value) return fail('pass2');
      busy(true);
      const ph = await hashPass(email, pass);
      const r = await api(view === 'register' ? '/auth/register' : '/auth/login', { email, ph });
      if (!r.ok) return fail(r.error);
      signedIn(r, view === 'register');
    } else if (view === 'reset1') {
      const email = normEmail($a('auEmail').value);
      if (!okEmail(email)) return fail('email');
      busy(true);
      const r = await api('/auth/reset/start', { email, via, lang: LANG });
      if (!r.ok) return fail(r.error);
      resetEmail = email; resetVia = r.via; show('reset2');
    } else if (view === 'reset2') {
      const code = $a('auCode').value.trim(), pass = $a('auPass').value;
      if (!/^\d{6}$/.test(code)) return fail('code');
      if (pass.length < 6) return fail('pass');
      if (pass !== $a('auPass2').value) return fail('pass2');
      busy(true);
      const r = await api('/auth/reset/finish', { email: resetEmail, code, nph: await hashPass(resetEmail, pass) });
      if (!r.ok) return fail(r.error);
      signedIn(r, false);
    }
  });

  // Kirildi: sessiyani saqlaymiz va daftarni sinxronlashni boshlaymiz
  function signedIn(r, fresh) {
    const prev = localStorage.getItem(LAST);
    setAuth({ token: r.token, email: r.email, tg: !!r.tg, hasPass: r.hasPass !== false, google: !!r.google });
    localStorage.setItem(LAST, r.email);
    if (fresh || prev !== r.email) {
      // Boshqa hisob yoki yangi hisob: server bilan qaytadan tanishamiz
      localStorage.removeItem('qaytar.syncV');
      if (fresh && db.customers.length) localStorage.setItem('qaytar.dirty', '1');   // shu qurilmadagi daftar yangi hisobga yoziladi
    }
    root.classList.remove('noauth');
    scr.innerHTML = '';
    if (r.secured) alert(tr('acc.secured'));
    else if (fresh) toast(tr('acc.welcome'));
    if (typeof refreshSettings === 'function') refreshSettings();
    if (window.qaytarSyncStart) window.qaytarSyncStart();
    bindKey();
  }

  // Telefondagi ilova botga ulangan bo'lsa — shu Telegram'ni hisobga bog'laymiz (parol tiklash uchun)
  async function bindKey() {
    const a = getAuth(); if (!a || a.tg) return;
    let c = null; try { c = JSON.parse(localStorage.getItem('qaytar.tg') || 'null'); } catch (e) {}
    if (!c || c.mode !== 'shared' || !c.key) return;
    const r = await api('/auth/bind', { token: a.token, key: c.key });
    if (r.ok) { setAuth({ ...a, tg: !!r.tg }); drawAcct(); }
  }
  window.qaytarAcctBind = bindKey;

  // Sinxronlashda sessiya yaroqsiz bo'lib qolsa (masalan, parol boshqa qurilmada almashtirilgan)
  window.qaytarAuthLost = () => {
    if (!getAuth()) return;
    setAuth(null);
    show('login', tr('acc.err.session'));
  };

  // ---------- Sozlamalar → Hisob ----------
  const ICON = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
  const CHEV = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  function drawAcct() {
    const group = $a('setGroup'); if (!group) return;
    let el = group.querySelector('.set-item[data-set="acct"]');
    if (!el) {
      el = document.createElement('details');
      el.className = 'set-item'; el.name = 'settings'; el.setAttribute('name', 'settings'); el.dataset.set = 'acct';
      el.innerHTML = `<summary><span class="si-ic">${ICON}</span><span class="si-label"></span><span class="si-val" id="valAcct"></span><span class="si-chev">${CHEV}</span></summary><div class="si-body" id="acctBody"></div>`;
      group.prepend(el);
      el.addEventListener('toggle', () => {
        if (!el.open) return;
        document.querySelectorAll('.set-item[open]').forEach(o => { if (o !== el) o.open = false; });
        const a = getAuth();
        if (a) api('/auth/me', { token: a.token }).then(r => {
          if (r.ok) { setAuth({ ...getAuth(), tg: !!r.tg, hasPass: r.hasPass !== false, google: !!r.google }); drawAcct(); }
          else if (r.error === 'session') window.qaytarAuthLost();
        });
      });
    }
    const ver = $a('appVer'); if (ver) ver.textContent = APP_VER ? 'Qaytar · ' + tr('app.ver', { v: APP_VER }) : '';
    const a = getAuth();
    el.querySelector('.si-label').textContent = tr('acc.title');
    $a('valAcct').textContent = a ? a.email : '';
    $a('acctBody').innerHTML = a ? `
      <p class="si-note">${esc(tr('acc.signedAs', { e: a.email }))}</p>
      ${a.google ? `<p>${tr('acc.googleOn')}</p>` : ''}
      <p>${tr(a.tg ? 'acc.tgOn' : 'acc.tgOff')}</p>
      <details class="acct-pw"><summary>${tr(a.hasPass === false ? 'acc.setPw' : 'acc.changePw')}</summary>
        <form id="pwForm" novalidate>
          ${a.hasPass === false ? `<p>${tr('acc.setPwNote')}</p>` : pwField('pwOld', 'acc.oldPass', 'current-password')}
          ${pwField('pwNew', 'acc.newPass', 'new-password')}
          <div class="auth-err" id="pwErr" role="alert"></div>
          <div class="actions" style="margin:0"><button type="submit" class="primary" id="pwGo">${tr(a.hasPass === false ? 'acc.setPw' : 'acc.changePw')}</button></div>
        </form>
      </details>
      <div class="actions" style="margin:12px 0 0"><button type="button" class="danger" id="acctOut">${tr('acc.logout')}</button></div>` : '';
  }
  window.qaytarAcctDraw = drawAcct;

  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'pwForm') return;
    e.preventDefault();
    const a = getAuth(), errEl = $a('pwErr'), go = $a('pwGo');
    const old = $a('pwOld') ? $a('pwOld').value : null, nw = $a('pwNew').value;
    if (nw.length < 6) { errEl.textContent = tr('acc.err.pass'); return; }
    go.disabled = true; errEl.textContent = '';
    const r = await api('/auth/password', { token: a.token, ph: old === null ? undefined : await hashPass(a.email, old), nph: await hashPass(a.email, nw) });
    go.disabled = false;
    if (!r.ok) { errEl.textContent = r.error === 'bad' ? tr('acc.err.oldBad') : errText(r.error); return; }
    setAuth({ ...getAuth(), hasPass: true });
    toast(tr('acc.pwChanged')); drawAcct();
  });
  document.addEventListener('click', async (e) => {
    if (!e.target.closest || !e.target.closest('#acctOut')) return;
    const a = getAuth(); if (!a) return;
    if (window.qaytarSyncFlush && !(await window.qaytarSyncFlush())) { alert(tr('acc.logoutDirty')); return; }
    if (!confirm(tr('acc.logoutAsk'))) return;
    await api('/auth/logout', { token: a.token });
    // Daftar shu qurilmadan tozalanadi (hisobda saqlanib qoladi). Til va ko'rinish sozlamalari qoladi.
    Object.keys(localStorage).filter(k => k.startsWith('qaytar') && !KEEP.includes(k)).forEach(k => localStorage.removeItem(k));
    location.reload();
  });

  // Google'dan qaytdik: #gauth=<kod> yoki #gauth_err=<sabab>
  async function googleReturn() {
    const m = location.hash.match(/^#gauth(_err)?=([A-Za-z0-9_-]+)/);
    if (!m) return false;
    history.replaceState(null, '', location.pathname + location.search);
    if (m[1]) { show('login', tr(m[2] === 'cancel' ? 'acc.err.cancel' : 'acc.err.google')); return true; }
    show('wait');
    const nonce = localStorage.getItem(GNONCE);
    localStorage.removeItem(GNONCE);
    const r = await api('/auth/google/finish', { code: m[2], nonce });
    if (r.ok) signedIn(r, !!r.created);
    else show('login', errText(r.error === 'net' ? 'net' : 'google'));
    return true;
  }

  // ---------- Boshlash ----------
  drawAcct();
  if (/^#gauth/.test(location.hash) && !getAuth()) googleReturn();
  else if (getAuth()) {
    if (/^#gauth/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    root.classList.remove('noauth');
    if (window.qaytarSyncStart) window.qaytarSyncStart();
    bindKey();
  } else show('login');
})();
