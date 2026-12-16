// Qaytar — Telegram bot.
//
// 1) UMUMIY BOT (asosiy rejim): barcha foydalanuvchilar bitta botdan foydalanadi.
//    Bot tokeni faqat serverda (qaytar-bot-server, Cloudflare Worker) turadi. Ilova foydalanuvchiga
//    maxfiy "key" oladi va xabarlarni server orqali yuboradi. Foydalanuvchi faqat "Telegram'ga ulash" → Start bosadi.
// 2) O'Z BOTI (zaxira rejim): server manzili yozilmagan bo'lsa — foydalanuvchi o'z bot tokenini kiritadi.
//
// Server o'rnatilgach, quyidagi manzilni yozing (masalan: 'https://qaytar-bot.<nom>.workers.dev').
const QAYTAR_BOT_SERVER = 'https://qaytar-bot.temirovn309.workers.dev';

(function () {
  const TG_KEY = 'qaytar.tg', OUT_KEY = 'qaytar.tgOutbox';
  const SERVER = (window.QAYTAR_BOT_SERVER_OVERRIDE || QAYTAR_BOT_SERVER || '').replace(/\/+$/, '');
  const API = (token, method) => `https://api.telegram.org/bot${token}/${method}`;
  const cfg = () => { try { return JSON.parse(localStorage.getItem(TG_KEY)) || null; } catch { return null; } };
  const setCfg = (c) => { if (c) localStorage.setItem(TG_KEY, JSON.stringify(c)); else localStorage.removeItem(TG_KEY); };
  const outbox = () => { try { return JSON.parse(localStorage.getItem(OUT_KEY)) || []; } catch { return []; } };
  const setOutbox = (a) => localStorage.setItem(OUT_KEY, JSON.stringify(a.slice(-50)));
  const h = (s) => esc(s);
  let busy = false, linking = null;   // linking: { code, url, until, timer }

  // ---------- Tarmoq ----------
  class TgError extends Error { constructor(msg, code) { super(msg); this.code = code; } }
  async function server(path, body, isForm) {
    let res;
    try {
      res = await fetch(SERVER + path, body === undefined ? {} : isForm ? { method: 'POST', body }
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch { throw new TgError('network', 0); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.ok === false) throw new TgError(j.error || 'server', res.status || 500);
    return j;
  }
  async function direct(token, method, body) {
    let res;
    try {
      res = await fetch(API(token, method), body instanceof FormData ? { method: 'POST', body }
        : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    } catch { throw new TgError('network', 0); }
    const j = await res.json().catch(() => ({ ok: false }));
    if (!j.ok) throw new TgError(j.description || 'telegram', j.error_code || res.status);
    return j.result;
  }
  async function rawSend(c, text) {
    if (c.mode === 'shared') return server('/send', { key: c.key, text });
    return direct(c.token, 'sendMessage', { chat_id: c.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true });
  }
  function onBroken(e) {
    // Server kalitni tanimadi (foydalanuvchi /stop yozgan) yoki bot bloklangan
    const c = cfg(); if (!c) return;
    if (e.code === 401 || e.code === 403) { setCfg({ ...c, broken: e.code === 401 ? 'unlinked' : 'blocked' }); draw(); try { refreshSettingValues(); } catch (x) {} }
  }
  const errText = (e) => !e.code ? tr('tg.netErr') : e.code === 401 && cfg()?.mode === 'shared' ? tr('tg.unlinked') : e.code === 403 ? tr('tg.blocked') : e.code === 429 ? tr('tg.rate') : (e.message || tr('tg.netErr'));

  async function send(text, { queue = true } = {}) {
    const c = cfg(); if (!c || c.broken) return false;
    try { await rawSend(c, text); return true; }
    catch (e) {
      if (queue && !e.code) { setOutbox(outbox().concat({ text, at: Date.now() })); draw(); }
      onBroken(e); throw e;
    }
  }
  async function flush() {
    const c = cfg(), q = outbox(); if (!c || c.broken || !q.length || busy || !navigator.onLine) return;
    busy = true;
    const left = [];
    for (let i = 0; i < q.length; i++) {
      try { await rawSend(c, q[i].text); }
      catch (e) { if (!e.code) { left.push(...q.slice(i)); break; } onBroken(e); if (e.code === 401 || e.code === 403) { left.push(...q.slice(i)); break; } }
    }
    busy = false; setOutbox(left); draw();
  }

  // ---------- Xabar matnlari ----------
  function txMessage(c, tx) {
    const out = tx.kind === 'debt', lines = [];
    lines.push(out ? tr('tgm.debt') : tr('tgm.pay') + (tx.method ? ' · ' + tr(tx.method === 'p2p' ? 'pay.p2p.short' : 'pay.cash') : ''));
    lines.push(`👤 <b>${h(c.name)}</b>${c.phone ? ' · ' + h(c.phone) : ''}`);
    lines.push(`${out ? '💰 +' : '💵 −'}${h(fmt(tx.amount))}`);
    if (tx.items && tx.items.length) lines.push('🛒 ' + h(itemsText(tx.items)));
    if (tx.plan) lines.push('🗓 ' + h(tr('tgm.plan', { n: tx.plan.months, v: fmt(tx.plan.schedule[0].amount) })));
    else if (out && tx.due) lines.push('📅 ' + h(tr('tgm.due', { d: fmtDate(tx.due) })));
    if (tx.note) lines.push('✏️ ' + h(tx.note));
    lines.push('📊 ' + h(tr('tgm.total', { v: fmt(Math.max(0, balance(c))) })));
    if (db.settings.shop) lines.push('🏪 ' + h(db.settings.shop));
    return lines.join('\n');
  }
  function reportMessage() {
    const td = today(), cs = db.customers;
    const debtors = cs.filter(c => balance(c) > 0);
    const total = debtors.reduce((s, c) => s + balance(c), 0);
    const month = td.slice(0, 7);
    const monthPaid = cs.flatMap(c => c.tx).filter(t => t.kind === 'pay' && t.date.startsWith(month)).reduce((s, t) => s + t.amount, 0);
    const withDue = debtors.map(c => ({ c, due: openDue(c) })).filter(x => x.due);
    const dueToday = withDue.filter(x => x.due === td);
    const overdue = withDue.filter(x => x.due < td).sort((a, b) => a.due.localeCompare(b.due));
    const list = (arr, withDays) => arr.slice(0, 10).map(x => `• ${h(x.c.name)} — ${h(fmt(balance(x.c)))}${withDays ? ` (${h(tr('tgm.days', { n: -daysUntil(x.due) }))})` : ''}`)
      .concat(arr.length > 10 ? [h(tr('tgm.more', { n: arr.length - 10 }))] : []);
    const lines = [tr('tgm.report', { d: h(fmtDate(td)) }), '',
      '💰 ' + h(tr('tgm.totalDebt', { v: fmt(total), n: debtors.length })),
      '💵 ' + h(tr('tgm.month', { v: fmt(monthPaid) }))];
    if (dueToday.length) lines.push('', tr('tgm.today'), ...list(dueToday, false));
    if (overdue.length) lines.push('', tr('tgm.overdue'), ...list(overdue, true));
    if (!dueToday.length && !overdue.length) lines.push('', h(tr('tgm.none')));
    if (db.settings.shop) lines.push('', '🏪 ' + h(db.settings.shop));
    return lines.join('\n');
  }

  // ---------- Ilovadan chaqiriladigan joylar ----------
  window.qaytarTgNotify = (c, tx) => {
    const k = cfg(); if (!k || k.broken || k.actions === false) return;
    send(txMessage(c, tx)).catch(() => {});
  };
  async function daily(force) {
    const k = cfg(); if (!k || k.broken || (!force && k.daily === false)) return;
    if (document.documentElement.classList.contains('locked')) return;      // PIN ochilgandan keyin
    if (!force && k.lastReport === today()) return;
    if (!db.customers.length && !force) return;
    try { await send(reportMessage(), { queue: false }); setCfg({ ...cfg(), lastReport: today() }); if (force) toast(tr('tg.sent')); }
    catch (e) { if (force) toast(errText(e)); }
  }
  window.qaytarTgDaily = () => daily(false);

  // ---------- Umumiy botga ulash ----------
  // Telefonda ishonchli bo'lishi uchun: ulash havolasi OLDINDAN tayyorlanadi va oddiy havola (<a>) bo'lib turadi —
  // foydalanuvchi bosganda brauzer uni bloklamaydi. Kutish holati xotirada saqlanadi: ilova Telegram'ga o'tganda
  // yopilib qolsa ham, qayta ochilganda ulanish davom etadi.
  const LINK_KEY = 'qaytar.tgLink';
  let prepared = null, prepErr = null, preparing = false;
  function saveLinking() {
    if (linking) localStorage.setItem(LINK_KEY, JSON.stringify({ code: linking.code, url: linking.url, bot: linking.bot, until: linking.until }));
    else localStorage.removeItem(LINK_KEY);
  }
  async function prepare(force) {
    if (preparing || (!force && prepared && prepared.until - Date.now() > 60000)) return;
    preparing = true; prepErr = null;
    try {
      const r = await server('/link/new', {});
      prepared = { code: r.code, url: r.url, bot: r.bot, until: Date.now() + (r.ttl || 600) * 1000 };
    } catch (e) { prepared = null; prepErr = e; }
    finally { preparing = false; draw(); }
  }
  function beginWaiting(p) {
    stopLink(true);
    linking = { ...p };
    prepared = null;
    saveLinking();
    linking.timer = setInterval(pollLink, 2000);
    draw();
  }
  async function pollLink() {
    if (!linking || linking.polling) return;
    if (Date.now() > linking.until) { stopLink(); toast(tr('tg.linkExpired')); return; }
    linking.polling = true;
    try {
      const r = await server('/link/' + linking.code);
      if (r.status === 'linked') {
        const bot = r.bot || linking.bot;
        stopLink();
        setCfg({ mode: 'shared', key: r.key, bot, chatName: r.name || '', actions: true, daily: true });
        if (window.qaytarAcctBind) window.qaytarAcctBind();   // bot ulandi — shu Telegram hisobga bog'lanadi (parol tiklash uchun)
        toast(tr('tg.on')); draw(); try { refreshSettingValues(); } catch (x) {}
      }
    } catch (e) { if (e.code === 410) { stopLink(); toast(tr('tg.linkExpired')); } }
    finally { if (linking) linking.polling = false; }
  }
  function stopLink(quiet) {
    if (linking && linking.timer) clearInterval(linking.timer);
    linking = null; saveLinking();
    if (!quiet) draw();
  }
  // Ilova qayta ochilganda — tugallanmagan ulanishni davom ettirish
  (function resume() {
    try {
      const saved = JSON.parse(localStorage.getItem(LINK_KEY) || 'null');
      if (saved && saved.until > Date.now() && !cfg() && SERVER) { linking = saved; linking.timer = setInterval(pollLink, 2000); setTimeout(pollLink, 300); }
      else localStorage.removeItem(LINK_KEY);
    } catch (e) { localStorage.removeItem(LINK_KEY); }
  })();

  // ---------- O'z boti (zaxira rejim) ----------
  async function connectOwn() {
    const btn = $('tgConnect'), msg = $('tgMsg');
    const token = ($('tgToken').value || '').trim().replace(/^bot/i, '');
    const show = (t) => { msg.hidden = false; msg.innerHTML = t; };
    if (!/^\d{5,}:[\w-]{20,}$/.test(token)) return show(h(tr('tg.badToken')));
    btn.disabled = true; btn.textContent = tr('tg.connecting');
    try {
      const me = await direct(token, 'getMe');
      const ups = await direct(token, 'getUpdates', { limit: 100, allowed_updates: ['message'] });
      const m = ups.map(u => u.message).filter(x => x && x.chat && x.chat.type === 'private').pop();
      if (!m) { show(h(tr('tg.needStart', { b: me.username })) + ` <a href="https://t.me/${encodeURIComponent(me.username)}?start=qaytar" target="_blank" rel="noopener">${tr('tg.openBot')}</a>`); return; }
      const conf = { mode: 'own', token, bot: me.username, chatId: m.chat.id, chatName: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || '', actions: true, daily: true };
      setCfg(conf);
      await direct(token, 'sendMessage', { chat_id: conf.chatId, text: tr('tg.hello') }).catch(() => {});
      toast(tr('tg.on')); draw(); refreshSettingValues();
    } catch (e) {
      show(h(e.code === 401 || e.code === 404 ? tr('tg.badToken') : errText(e)));
    } finally {
      if ($('tgConnect')) { $('tgConnect').disabled = false; $('tgConnect').textContent = tr('tg.connect'); }
    }
  }

  async function sendBackup() {
    const c = cfg(); if (!c) return;
    const fd = new FormData();
    const file = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const caption = tr('tgm.backupCap', { d: fmtDate(today()) });
    const btn = $('tgBackup'); if (btn) btn.disabled = true;
    try {
      if (c.mode === 'shared') {
        fd.append('key', c.key); fd.append('caption', caption); fd.append('document', file, `qaytar-zaxira-${today()}.json`);
        await server('/send-doc', fd, true);
      } else {
        fd.append('chat_id', c.chatId); fd.append('caption', caption); fd.append('document', file, `qaytar-zaxira-${today()}.json`);
        await direct(c.token, 'sendDocument', fd);
      }
      localStorage.setItem('qaytar.lastBackup', today()); refreshSettingValues(); toast(tr('tg.sent'));
    } catch (e) { onBroken(e); toast(errText(e)); }
    finally { if ($('tgBackup')) $('tgBackup').disabled = false; }
  }
  async function disconnect() {
    const c = cfg();
    if (c && c.mode === 'shared') server('/unlink', { key: c.key }).catch(() => {});
    setCfg(null); setOutbox([]); draw(); refreshSettingValues();
  }

  // ---------- Sozlamalar bo'limi ----------
  function draw() {
    const body = $('tgBody'); if (!body) return;
    const c = cfg(), q = outbox().length;
    const v = $('valTg');
    if (v) { v.textContent = tr(c && !c.broken ? 'tg.on' : 'tg.off'); v.classList.toggle('on', !!c && !c.broken); }

    if (c) {
      body.innerHTML = `
        ${c.broken ? `<div class="warn bad">${tr(c.broken === 'blocked' ? 'tg.blocked' : 'tg.unlinked')}</div>` :
          `<div class="tg-ok">✅ ${h(tr('tg.connected', { b: '@' + c.bot, n: c.chatName || '' }))}</div>`}
        <label class="tg-opt"><input type="checkbox" id="tgOptActions" ${c.actions !== false ? 'checked' : ''}><span>${tr('tg.opt.actions')}</span></label>
        <label class="tg-opt"><input type="checkbox" id="tgOptDaily" ${c.daily !== false ? 'checked' : ''}><span>${tr('tg.opt.daily')}</span></label>
        ${q ? `<div class="warn">${tr('tg.pending', { n: q })}</div>` : ''}
        <div class="actions" style="margin:0">
          ${c.broken ? `<button type="button" id="tgRelink" class="primary">${tr('tg.relink')}</button>` : `<button type="button" id="tgBackup" class="primary">${tr('tg.sendBackup')}</button>
          <button type="button" id="tgReport">${tr('tg.reportNow')}</button>
          <button type="button" id="tgTest">${tr('tg.test')}</button>`}
          <button type="button" id="tgOff" class="danger">${tr('tg.disconnect')}</button>
        </div>
        <p class="si-note-muted">${tr(c.mode === 'shared' ? 'tg.privacyShared' : 'tg.privacy')}</p>`;
      return;
    }
    if (SERVER) {
      if (linking) {
        body.innerHTML = `
          <div class="tg-wait"><span class="spin" aria-hidden="true"></span><span>${tr('tg.waiting')}</span></div>
          <div class="actions" style="margin:0">
            <a class="btn-link primary" href="${h(linking.url)}" target="_blank" rel="noopener">${tr('tg.openTelegram')}</a>
            <button type="button" id="tgCancel">${tr('btn.cancel')}</button>
          </div>`;
        return;
      }
      if (!prepared && !prepErr && !preparing) prepare();
      if (prepared && prepared.until - Date.now() < 60000) prepare(true);
      body.innerHTML = `
        <p>${tr('tg.sharedIntro')}</p>
        ${prepErr ? `<div class="warn bad">${h(errText(prepErr))}</div>` : ''}
        <div class="actions" style="margin:0">
          ${prepared ? `<a class="btn-link primary" id="tgLinkA" href="${h(prepared.url)}" target="_blank" rel="noopener">${tr('tg.linkBtn')}</a>`
            : prepErr ? `<button type="button" class="primary" id="tgLink">${tr('tg.retry')}</button>`
            : `<button type="button" class="primary" disabled><span class="spin" aria-hidden="true"></span> ${tr('tg.preparing')}</button>`}
        </div>
        <p class="si-note-muted">${tr('tg.privacyShared')}</p>`;
      return;
    }
    body.innerHTML = `
      <ol class="tg-steps">
        <li>${tr('tg.step1')} <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a></li>
        <li>${tr('tg.step2')}</li>
        <li>${tr('tg.step3')}</li>
        <li>${tr('tg.step4')}</li>
      </ol>
      <div class="field"><label for="tgToken">${tr('tg.token')}</label>
        <input id="tgToken" type="password" autocomplete="off" spellcheck="false" placeholder="123456789:AA…"></div>
      <div id="tgMsg" class="warn" hidden></div>
      <div class="actions" style="margin:0"><button type="button" class="primary" id="tgConnect">${tr('tg.connect')}</button></div>
      <p class="si-note-muted">${tr('tg.privacy')}</p>`;
  }
  window.qaytarTgDraw = draw;
  document.addEventListener('toggle', (e) => {
    if (e.target.matches && e.target.matches('.set-item[data-set="tg"]') && e.target.open && SERVER && !cfg() && !linking) prepare();
  }, true);

  document.addEventListener('click', (e) => {
    // Havola bosildi — Telegram ochiladi (brauzerning o'zi), biz esa javobni kutamiz
    const a = e.target.closest('#tgLinkA');
    if (a && prepared) { beginWaiting(prepared); return; }
    const t = e.target.closest('button'); if (!t || !t.id || !t.id.startsWith('tg')) return;
    if (t.id === 'tgLink' || t.id === 'tgRelink') { if (t.id === 'tgRelink') setCfg(null); prepErr = null; if (SERVER) prepare(true); else draw(); }
    if (t.id === 'tgCancel') stopLink();
    if (t.id === 'tgConnect') connectOwn();
    if (t.id === 'tgTest') send(tr('tg.testMsg'), { queue: false }).then(() => toast(tr('tg.sent'))).catch(err => toast(errText(err)));
    if (t.id === 'tgReport') daily(true);
    if (t.id === 'tgBackup') sendBackup();
    if (t.id === 'tgOff' && confirm(tr('tg.confirmOff'))) disconnect();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'tgOptActions' || e.target.id === 'tgOptDaily') {
      const c = cfg(); if (!c) return;
      setCfg({ ...c, actions: $('tgOptActions').checked, daily: $('tgOptDaily').checked });
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'tgToken') { e.preventDefault(); connectOwn(); } });

  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (linking) pollLink();          // Telegram'dan qaytganda darhol tekshiramiz
    flush(); daily(false);
  });
  draw();
  setTimeout(() => { flush(); daily(false); }, 1500);
})();
