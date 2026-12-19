// Qaytar — Statistika bo'limi
// index.html dagi asosiy skriptdan keyin yuklanadi va undagi db, tr, fmt, ... funksiyalaridan foydalanadi.
(function () {
  let period = '6';            // '6' | '12' | 'all'
  const SVGNS = 'http://www.w3.org/2000/svg';

  // ---------- Hisob-kitob ----------
  const monthKey = (d) => d.slice(0, 7);
  function addMonths(ym, n) {
    let [y, m] = ym.split('-').map(Number);
    m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
    return `${y}-${String(m).padStart(2, '0')}`;
  }
  function monthLabel(ym, withYear) {
    const names = tr('months').split('|');
    const [y, m] = ym.split('-');
    return names[+m - 1] + (withYear ? ' ' + y : '');
  }
  const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

  // Har bir nasiya qachon va qancha qaytarilganini FIFO tartibida hisoblaydi
  function repayInfo(c) {
    const debts = c.tx.filter(t => t.kind === 'debt').sort((a, b) => a.date.localeCompare(b.date) || a.ts - b.ts)
      .map(d => ({ d, left: d.amount, closed: null }));
    const pays = c.tx.filter(t => t.kind === 'pay').sort((a, b) => a.date.localeCompare(b.date) || a.ts - b.ts);
    let i = 0;
    for (const p of pays) {
      let amt = p.amount;
      while (amt > 0 && i < debts.length) {
        const take = Math.min(amt, debts[i].left);
        debts[i].left -= take; amt -= take;
        if (debts[i].left === 0) { debts[i].closed = p.date > debts[i].d.date ? p.date : debts[i].d.date; i++; }
      }
    }
    return debts;
  }

  function compute() {
    const cs = db.customers;
    const all = cs.flatMap(c => c.tx);
    const now = monthKey(today());
    const first = all.length ? all.map(t => t.date).sort()[0].slice(0, 7) : now;
    let start = period === 'all' ? first : addMonths(now, -(+period - 1));
    if (period === 'all' && start > now) start = now;
    const months = [];
    for (let m = start; m <= now; m = addMonths(m, 1)) months.push(m);
    const from = start + '-01';

    const given = months.map(m => all.filter(t => t.kind === 'debt' && monthKey(t.date) === m).reduce((s, t) => s + t.amount, 0));
    const paid = months.map(m => all.filter(t => t.kind === 'pay' && monthKey(t.date) === m).reduce((s, t) => s + t.amount, 0));
    const balanceAt = months.map(m => cs.reduce((s, c) => {
      const b = c.tx.filter(t => t.date <= m + '-31').reduce((x, t) => x + (t.kind === 'debt' ? t.amount : -t.amount), 0);
      return s + Math.max(0, b);
    }, 0));

    const sumGiven = given.reduce((a, b) => a + b, 0), sumPaid = paid.reduce((a, b) => a + b, 0);
    const payIn = all.filter(t => t.kind === 'pay' && t.date >= from);
    const sumP2p = payIn.filter(t => t.method === 'p2p').reduce((a, t) => a + t.amount, 0);
    const sumCash = payIn.filter(t => t.method === 'cash').reduce((a, t) => a + t.amount, 0);
    const debtors = cs.filter(c => balance(c) > 0);
    const nowDebt = debtors.reduce((s, c) => s + balance(c), 0);

    // Muddat bo'yicha guruhlash va o'rtacha qaytarish muddati
    const aging = { ok: [0, 0], d7: [0, 0], d30: [0, 0], d31: [0, 0], none: [0, 0] };
    let overdueSum = 0; const overdueCust = new Set(); const closedDays = [];
    cs.forEach(c => repayInfo(c).forEach(x => {
      if (x.closed) { if (x.closed >= from) closedDays.push(daysBetween(x.d.date, x.closed)); return; }
      if (x.left <= 0) return;
      // Bo'lib to'lashda har bir to'lanmagan oy o'z sanasi bilan, oddiy nasiyada bitta umumiy muddat
      let parts = [{ due: x.d.due, left: x.left }];
      if (x.d.plan && x.d.plan.schedule) {
        const paid = x.d.amount - x.left; let cum = 0;
        parts = x.d.plan.schedule.map(s => { cum += s.amount; return { due: s.date, left: Math.min(s.amount, Math.max(0, cum - paid)) }; }).filter(p => p.left > 0);
      }
      const seen = new Set();
      parts.forEach(p => {
        let k = 'none';
        if (p.due) {
          const late = -daysUntil(p.due);
          k = late <= 0 ? 'ok' : late <= 7 ? 'd7' : late <= 30 ? 'd30' : 'd31';
          if (late > 0) { overdueSum += p.left; overdueCust.add(c.id); }
        }
        aging[k][0] += p.left;
        if (!seen.has(k)) { seen.add(k); aging[k][1]++; }   // bitta nasiya har guruhda bir marta sanaladi
      });
    }));
    const avgDays = closedDays.length ? Math.round(closedDays.reduce((a, b) => a + b, 0) / closedDays.length) : null;

    const top = debtors.slice().sort((a, b) => balance(b) - balance(a)).slice(0, 5).map(c => ({ id: c.id, name: c.name, v: balance(c) }));

    const prodMap = {};
    all.filter(t => t.kind === 'debt' && t.date >= from && t.items).forEach(t => t.items.forEach(i => {
      const k = i.name.trim().toLowerCase();
      prodMap[k] = prodMap[k] || { name: i.name, v: 0, qty: 0, unit: i.unit };
      prodMap[k].v += i.qty * i.price; prodMap[k].qty += i.qty;
    }));
    const products = Object.values(prodMap).sort((a, b) => b.v - a.v).slice(0, 5);

    return { months, given, paid, balanceAt, sumGiven, sumPaid, sumP2p, sumCash, debtors, nowDebt, overdueSum, overdueCust, avgDays, aging, top, products, hasData: all.length > 0 };
  }

  // ---------- Yordamchilar ----------
  function short(v) {
    if (v >= 1e6) return (Math.round(v / 1e5) / 10).toLocaleString(LOCALE()) + ' ' + tr('num.m');
    if (v >= 1e3) return Math.round(v / 1e3) + ' ' + tr('num.k');
    return String(Math.round(v));
  }
  function niceScale(max) {
    if (max <= 0) return { top: 1, step: 1 };
    const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw);
    return { top: Math.ceil(max / step) * step, step };
  }
  function el(name, attrs, parent) {
    const e = document.createElementNS(SVGNS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  // Ustun: tepasi 4px yumaloq, pasti (asos chizig'ida) to'g'ri
  function barPath(x, y, w, h) {
    const r = Math.min(4, h, w / 2);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  function tooltip(wrap) {
    let tip = wrap.querySelector('.viz-tip');
    if (!tip) { tip = document.createElement('div'); tip.className = 'viz-tip'; tip.hidden = true; wrap.appendChild(tip); }
    return {
      show(html, x, y) {
        tip.innerHTML = html; tip.hidden = false;
        const W = wrap.clientWidth, tw = tip.offsetWidth;
        tip.style.left = Math.max(0, Math.min(W - tw, x - tw / 2)) + 'px';
        tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + 'px';
      },
      hide() { tip.hidden = true; },
    };
  }
  const swatch = (cls) => `<i class="sw ${cls}"></i>`;

  // Umumiy o'q va panjara
  function frame(svg, W, H, M, n, top, step) {
    const plotH = H - M.t - M.b;
    const y = (v) => M.t + plotH - (v / top) * plotH;
    for (let v = 0; v <= top + 1e-9; v += step) {
      el('line', { x1: M.l, x2: W - M.r, y1: y(v), y2: y(v), class: 'grid' }, svg);
      const t = el('text', { x: M.l - 6, y: y(v) + 4, class: 'ax', 'text-anchor': 'end' }, svg);
      t.textContent = v === 0 ? '0' : short(v);
    }
    return y;
  }
  function xLabels(svg, months, xc, H, M, band) {
    const every = Math.ceil(34 / band);
    months.forEach((m, i) => {
      if ((months.length - 1 - i) % every) return; // oxirgi oy doim yoziladi
      const t = el('text', { x: xc(i), y: H - M.b + 16, class: 'ax', 'text-anchor': 'middle' }, svg);
      t.textContent = monthLabel(m, m.endsWith('-01') || i === 0);
    });
  }

  // ---------- Grafik 1: oyma-oy nasiya va to'lov (guruhlangan ustunlar) ----------
  function flowChart(wrap, S) {
    wrap.innerHTML = '';
    const W = wrap.clientWidth || 600, H = 230, M = { t: 12, r: 8, b: 26, l: 52 };
    const n = S.months.length, band = (W - M.l - M.r) / n;
    const { top, step } = niceScale(Math.max(...S.given, ...S.paid));
    const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': tr('ch.flow') });
    wrap.appendChild(svg);
    const y = frame(svg, W, H, M, n, top, step);
    const bw = Math.max(3, Math.min(24, (band - 10) / 2)), gap = 2, gw = bw * 2 + gap;
    const xc = (i) => M.l + band * i + band / 2;
    const hl = el('rect', { class: 'hl', y: M.t, height: H - M.t - M.b, width: band, x: 0, opacity: 0 }, svg);
    S.months.forEach((m, i) => {
      const x0 = xc(i) - gw / 2;
      [[S.given[i], 's1'], [S.paid[i], 's2']].forEach(([v, cls], k) => {
        if (v <= 0) return;
        const h = Math.max(1, y(0) - y(v));
        el('path', { d: barPath(x0 + k * (bw + gap), y(0) - h, bw, h), class: 'bar ' + cls }, svg);
      });
    });
    el('line', { x1: M.l, x2: W - M.r, y1: y(0), y2: y(0), class: 'base' }, svg);
    xLabels(svg, S.months, xc, H, M, band);
    const tip = tooltip(wrap);
    // Sichqoncha / barmoq uchun butun oy ustuni — nishon ustundan kattaroq
    S.months.forEach((m, i) => {
      const hit = el('rect', { x: M.l + band * i, y: M.t, width: band, height: H - M.t - M.b, class: 'hit' }, svg);
      const on = () => {
        hl.setAttribute('x', M.l + band * i); hl.setAttribute('opacity', 1);
        tip.show(`<b>${monthLabel(m, true)}</b>
          <div>${swatch('s1')}${tr('h.debt')}<span>${fmt(S.given[i])}</span></div>
          <div>${swatch('s2')}${tr('h.pay')}<span>${fmt(S.paid[i])}</span></div>`, xc(i), y(Math.max(S.given[i], S.paid[i])));
      };
      hit.addEventListener('mouseenter', on); hit.addEventListener('click', on);
    });
    svg.addEventListener('mouseleave', () => { tip.hide(); hl.setAttribute('opacity', 0); });
  }

  // ---------- Grafik 2: umumiy qarz qoldig'i (chiziq) ----------
  function balanceChart(wrap, S) {
    wrap.innerHTML = '';
    const W = wrap.clientWidth || 600, H = 200, M = { t: 14, r: 14, b: 26, l: 52 };
    const n = S.months.length, band = (W - M.l - M.r) / n;
    const { top, step } = niceScale(Math.max(...S.balanceAt));
    const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': tr('ch.balance') });
    wrap.appendChild(svg);
    const y = frame(svg, W, H, M, n, top, step);
    const xc = (i) => M.l + band * i + band / 2;
    const pts = S.balanceAt.map((v, i) => [xc(i), y(v)]);
    const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
    el('path', { d: `${line}L${pts[n - 1][0]},${y(0)}L${pts[0][0]},${y(0)}Z`, class: 'area s1' }, svg);
    el('line', { x1: M.l, x2: W - M.r, y1: y(0), y2: y(0), class: 'base' }, svg);
    el('path', { d: line, class: 'line s1' }, svg);
    const last = pts[n - 1];
    el('circle', { cx: last[0], cy: last[1], r: 4, class: 'dot s1' }, svg);
    xLabels(svg, S.months, xc, H, M, band);
    const cross = el('line', { y1: M.t, y2: H - M.b, class: 'cross', opacity: 0 }, svg);
    const hov = el('circle', { r: 4, class: 'dot s1', opacity: 0 }, svg);
    const tip = tooltip(wrap);
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      const i = Math.max(0, Math.min(n - 1, Math.floor((px - M.l) / band)));
      cross.setAttribute('x1', xc(i)); cross.setAttribute('x2', xc(i)); cross.setAttribute('opacity', 1);
      hov.setAttribute('cx', xc(i)); hov.setAttribute('cy', y(S.balanceAt[i])); hov.setAttribute('opacity', 1);
      tip.show(`<b>${monthLabel(S.months[i], true)}</b><div>${swatch('s1')}${tr('tbl.balance')}<span>${fmt(S.balanceAt[i])}</span></div>`, xc(i), y(S.balanceAt[i]));
    };
    svg.addEventListener('mousemove', move); svg.addEventListener('touchstart', move, { passive: true }); svg.addEventListener('touchmove', move, { passive: true });
    svg.addEventListener('mouseleave', () => { tip.hide(); cross.setAttribute('opacity', 0); hov.setAttribute('opacity', 0); });
  }

  // ---------- Gorizontal ro'yxat-ustunlar (top qarzdorlar, muddat, mahsulotlar) ----------
  function hbars(rows, cls) {
    const max = Math.max(...rows.map(r => r.v), 1);
    return rows.map(r => `<div class="hb${r.id ? ' click' : ''}"${r.id ? ` data-cid="${r.id}" role="button" tabindex="0"` : ''} title="${esc(r.name)}: ${fmt(r.v)}">
        <div class="hb-top"><span class="hb-name">${esc(r.name)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><span class="hb-val">${fmt(r.v)}</span></div>
        <div class="hb-track"><div class="hb-bar ${cls}" style="width:${Math.max(r.v > 0 ? 1.5 : 0, r.v / max * 100)}%"></div></div>
      </div>`).join('');
  }

  // ---------- Sahifani chizish ----------
  function draw() {
    const S = compute();
    const body = $('statsBody');
    document.querySelectorAll('#statsPeriod [data-per]').forEach(b => b.classList.toggle('on', b.dataset.per === period));
    if (!S.hasData) { body.innerHTML = `<div class="empty">${tr('stats.empty')}</div>`; return; }
    const rate = S.sumGiven ? Math.round(S.sumPaid / S.sumGiven * 100) : null;
    const tile = (label, value, sub, tone) => `<div class="kpi${tone ? ' ' + tone : ''}"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
    const agingRows = [['ok', tr('ag.ok')], ['d7', tr('ag.d7')], ['d30', tr('ag.d30')], ['d31', tr('ag.d31')], ['none', tr('chip.none')]]
      .filter(([k]) => S.aging[k][1] > 0)
      .map(([k, name]) => ({ name, v: S.aging[k][0], sub: tr('ag.count', { n: S.aging[k][1] }) }));

    body.innerHTML = `
      <div class="kpis">
        ${tile(tr('k.given'), fmt(S.sumGiven), tr('per.' + period))}
        ${tile(tr('k.paid'), fmt(S.sumPaid), (S.sumP2p || S.sumCash) ? tr('k.paid.split', { c: short(S.sumCash), p: short(S.sumP2p) }) : tr('per.' + period))}
        ${tile(tr('k.rate'), rate == null ? '—' : rate + '%', tr('k.rate.sub'))}
        ${tile(tr('k.now'), fmt(S.nowDebt), tr('k.now.sub', { n: S.debtors.length }))}
        ${tile(tr('st.overdue'), fmt(S.overdueSum), tr('k.over.sub', { n: S.overdueCust.size }), S.overdueSum > 0 ? 'bad' : '')}
        ${tile(tr('k.avg'), S.avgDays == null ? '—' : tr('k.avg.val', { n: S.avgDays }), tr('k.avg.sub'))}
      </div>

      <section class="viz-card">
        <h3>${tr('ch.flow')}</h3>
        <div class="legend"><span>${swatch('s1')}${tr('h.debt')}</span><span>${swatch('s2')}${tr('h.pay')}</span></div>
        <div class="chart" id="chFlow"></div>
      </section>

      <section class="viz-card">
        <h3>${tr('ch.balance')}</h3>
        <div class="chart" id="chBal"></div>
        <details class="tbl">
          <summary>${tr('tbl.show')}</summary>
          <table>
            <thead><tr><th>${tr('tbl.month')}</th><th>${tr('h.debt')}</th><th>${tr('h.pay')}</th><th>${tr('tbl.balance')}</th></tr></thead>
            <tbody>${S.months.map((m, i) => `<tr><td>${monthLabel(m, true)}</td><td>${fmtNum(S.given[i])}</td><td>${fmtNum(S.paid[i])}</td><td>${fmtNum(S.balanceAt[i])}</td></tr>`).reverse().join('')}</tbody>
          </table>
        </details>
      </section>

      <div class="viz-two">
        <section class="viz-card">
          <h3>${tr('ch.top')}</h3>
          ${S.top.length ? hbars(S.top, 's1') : `<div class="empty small">${tr('list.none')}</div>`}
        </section>
        <section class="viz-card">
          <h3>${tr('ch.aging')}</h3>
          ${agingRows.length ? hbars(agingRows, 's2') : `<div class="empty small">${tr('list.none')}</div>`}
        </section>
      </div>

      ${S.products.length ? `<section class="viz-card">
        <h3>${tr('ch.products')}</h3>
        ${hbars(S.products.map(p => ({ name: p.name, v: p.v, sub: qtyStr(p.qty) + (p.unit ? ' ' + p.unit : '') })), 's1')}
      </section>` : ''}`;

    flowChart($('chFlow'), S);
    balanceChart($('chBal'), S);
  }

  // ---------- Hodisalar ----------
  // Sahifalar: 'home' (asosiy ro'yxat), 'sale' (nasiya savdo), 'stats'.
  // Manzildagi #sale / #stats orqali telefonning "orqaga" tugmasi ham ishlaydi.
  const VIEWS = { home: () => document.querySelector('main'), sale: () => $('saleView'), stats: () => $('statsView'), pay: () => $('payView') };
  const visible = () => !$('statsView').hidden;
  const fromHash = () => ({ '#stats': 'stats', '#sale': 'sale', '#pay': 'pay' }[location.hash] || 'home');
  function showView(v) {
    if (!VIEWS[v]) v = 'home';
    document.body.dataset.view = v;
    Object.keys(VIEWS).forEach(k => { const el = VIEWS[k](); if (el) el.hidden = k !== v; });
    document.querySelectorAll('#bottomNav [data-view]').forEach(b => {
      const on = b.dataset.view === v;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    window.scrollTo(0, 0);
    if (v === 'stats') draw();
    if (v === 'sale' && window.qaytarSale) window.qaytarSale.show();
    if (v === 'pay' && window.qaytarPay) window.qaytarPay.show();
  }
  function go(v) {
    closeSidebar();
    const want = v === 'home' ? '' : '#' + v;
    if ((location.hash || '') === want) return showView(v);
    if (want) location.hash = v;
    else history.pushState(null, '', location.pathname + location.search);
    showView(v);
  }
  window.qaytarGo = go;
  $('bottomNav').onclick = (e) => { const b = e.target.closest('[data-view]'); if (b) go(b.dataset.view); };
  window.addEventListener('hashchange', () => showView(fromHash()));
  window.addEventListener('popstate', () => showView(fromHash()));
  // sale.js keyinroq yuklanadi — boshlang'ich sahifani u yuklangach ko'rsatamiz
  window.addEventListener('DOMContentLoaded', () => { if (location.hash) showView(fromHash()); });
  $('statsPeriod').onclick = (e) => {
    const b = e.target.closest('[data-per]'); if (!b) return;
    period = b.dataset.per; draw();
  };
  $('statsBody').addEventListener('click', (e) => {
    const r = e.target.closest('[data-cid]'); if (!r) return;
    openDetail(r.dataset.cid);
  });
  $('statsBody').addEventListener('keydown', (e) => {
    const r = e.target.closest('[data-cid]');
    if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); }
  });
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (visible()) draw(); }, 150); });
  // Til almashganda ochiq bo'lsa qayta chizish
  window.qaytarStatsRedraw = () => { if (visible()) draw(); };
  // Ma'lumot o'zgarganda (masalan, profildan to'lov qo'shilsa) statistikani yangilash
  window.qaytarAfterSave = () => { if (visible()) draw(); };
})();
