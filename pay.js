// Qaytar — "To'lovlar" sahifasi: bo'lib to'lash rejalaridagi barcha keyingi to'lovlar,
// sana va hafta kuni bo'yicha guruhlangan.
(function () {
  const P = { f: 'all' };

  // Har bir rejadan to'lanmagan oylarni yig'ish (qisman to'langani qoldiq bilan)
  function collect() {
    const out = [];
    for (const c of db.customers) {
      const left = debtLeftMap(c);
      for (const t of c.tx) {
        if (t.kind !== 'debt' || !t.plan || !t.plan.schedule) continue;
        const paid = t.amount - (left.has(t.id) ? left.get(t.id) : t.amount);
        let cum = 0;
        t.plan.schedule.forEach((s, i) => {
          const before = cum; cum += s.amount;
          if (cum <= paid) return;
          const rest = Math.min(s.amount, cum - Math.max(paid, before));
          out.push({ c, t, date: s.date, amount: rest, full: s.amount, n: i + 1, of: t.plan.schedule.length });
        });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.c.name.localeCompare(b.c.name));
  }

  const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5);
  function dayTitle(iso) {
    const d = new Date(iso + 'T00:00');
    const wd = tr('pay.wd').split(',')[d.getDay()];
    const mo = tr('pay.mon').split(',')[d.getMonth()];
    const y = d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '';
    const date = LANG === 'en' ? `${mo} ${d.getDate()}${y}` : `${d.getDate()} ${mo}${y}`;
    return `${date}<small>${wd}</small>`;
  }
  function dayTag(iso) {
    const n = daysBetween(today(), iso);
    if (n === 0) return `<span class="pay-tag today">${tr('badge.today')}</span>`;
    if (n === 1) return `<span class="pay-tag soon">${tr('pay.tomorrow')}</span>`;
    if (n < 0) return `<span class="pay-tag late">${tr('badge.overdue', { n: -n })}</span>`;
    return `<span class="pay-tag">${tr('pay.inDays', { n })}</span>`;
  }

  function skeleton() {
    $('payView').innerHTML = `
      <div class="view-head">
        <h2>${tr('pay.title')}</h2>
        <div class="chips" id="payF" style="margin:0">
          <button type="button" data-pf="late">${tr('pay.f.late')}</button>
          <button type="button" data-pf="7">${tr('sale.recent.week')}</button>
          <button type="button" data-pf="30">${tr('sale.recent.month')}</button>
          <button type="button" data-pf="all">${tr('per.all')}</button>
        </div>
      </div>
      <div class="kpis" id="payKpis"></div>
      <div id="payList"></div>`;
  }

  function render() {
    if (!$('payList')) skeleton();
    const td = today(), all = collect();
    const sum = (a) => a.reduce((s, x) => s + x.amount, 0);
    const late = all.filter(x => x.date < td), week = all.filter(x => x.date >= td && x.date <= addDays(6)), month = all.filter(x => x.date >= td && x.date <= addDays(29));
    $('payKpis').innerHTML = [
      ['late', tr('pay.k.late'), sum(late), late.length],
      ['', tr('pay.k.week'), sum(week), week.length],
      ['', tr('pay.k.month'), sum(month), month.length],
    ].map(([cls, label, v, n]) => `<div class="kpi ${cls && v ? 'bad' : ''}"><div class="label">${label}</div><div class="value">${fmtNum(v)}</div><div class="sub">${tr('cur')} · ${tr('pay.k.count', { n })}</div></div>`).join('');
    document.querySelectorAll('#payF [data-pf]').forEach(b => b.classList.toggle('on', b.dataset.pf === P.f));
    const list = { late, 7: all.filter(x => x.date <= addDays(6)), 30: all.filter(x => x.date <= addDays(29)), all }[P.f] || all;
    if (!all.length) { $('payList').innerHTML = `<div class="empty">${tr('pay.none')}</div>`; return; }
    if (!list.length) { $('payList').innerHTML = `<div class="empty small">${tr('pay.noneHere')}</div>`; return; }
    // Kechikkanlar bitta guruhda, qolganlari kun bo'yicha
    const groups = [];
    for (const x of list) {
      const key = x.date < td ? 'late' : x.date;
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) groups.push(g = { key, items: [] });
      g.items.push(x);
    }
    $('payList').innerHTML = groups.map(g => `
      <section class="pay-day${g.key === 'late' ? ' is-late' : ''}">
        <div class="pay-day-head">
          <h3>${g.key === 'late' ? tr('pay.k.late') : dayTitle(g.key)}</h3>
          ${g.key === 'late' ? '' : dayTag(g.key)}
          <b class="pay-day-sum">${fmt(sum(g.items))}</b>
        </div>
        ${g.items.map(x => {
          const what = x.t.items && x.t.items.length ? itemsText(x.t.items) : (x.t.note || '');
          return `<button type="button" class="pay-row" data-pcid="${x.c.id}">
            ${avatarHtml(x.c)}
            <span class="pay-main"><b>${esc(x.c.name)}</b><small>${tr('pay.nth', { n: x.n, of: x.of })}${g.key === 'late' ? ' · ' + fmtDate(x.date) : ''}${what ? ' · ' + esc(what) : ''}</small></span>
            <span class="pay-amt">${fmt(x.amount)}${x.amount < x.full ? `<small>${tr('pay.partial', { v: fmt(x.full) })}</small>` : ''}${g.key === 'late' ? `<small>${dayTag(x.date).replace(/<[^>]+>/g, '')}</small>` : ''}</span>
          </button>`;
        }).join('')}
      </section>`).join('');
  }

  let bound = false;
  function show() {
    skeleton(); render();
    if (bound) return; bound = true;
    $('payView').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pf) { P.f = b.dataset.pf; render(); return; }
      if (b.dataset.pcid) openDetail(b.dataset.pcid);
    });
  }
  window.qaytarPay = { show };
  window.qaytarPayRefresh = () => { if (!$('payView').hidden) render(); };
  window.qaytarPayRedraw = () => { if (!$('payView').hidden) show(); };
})();
