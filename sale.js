// Qaytar — "Nasiya savdo" bo'limi: mijoz tanlanadi, mahsulotlar savatga qo'shiladi va bir bosishda nasiyaga yoziladi.
// index.html dagi asosiy skript va stats.js dan keyin yuklanadi (db, tr, fmt, save, openDetail ... dan foydalanadi).
(function () {
  const S = { cust: null, cart: [], due: null, q: '', cq: '', done: null, rf: 'all', rn: 20 };
  const DUE_DAYS = ['7', '30', 'm3', 'm6', 'm12', ''];
  const DUE_KEYS = { '3': 'chip.3d', '7': 'chip.1w', '14': 'chip.2w', '30': 'chip.1m', m3: 'chip.3m', m6: 'chip.6m', m12: 'chip.12m', '': 'chip.none' };
  let salePlan = null;
  S.due = localStorage.getItem('qaytar.saleDue') ?? '7';

  const cart = () => S.cart;
  const total = () => Math.round(S.cart.reduce((s, i) => s + i.qty * i.price, 0));
  const cust = () => db.customers.find(c => c.id === S.cust) || null;
  const MINUS = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>';
  const PLUS = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  const CHECK = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

  // ---------- Sahifa skeleti (bir marta) ----------
  function skeleton() {
    $('saleView').innerHTML = `
      <div class="view-head"><h2>${tr('nav.sale')}</h2>
        <button type="button" class="small" id="saleClear" hidden>${tr('sale.clear')}</button></div>
      <div class="sale-grid">
        <div class="sale-left">
          <section class="sale-card">
            <h3>${tr('sale.cust')}</h3>
            <div id="saleCustBox"></div>
          </section>
          <section class="sale-card">
            <h3>${tr('p.title')}</h3>
            <input type="search" id="saleProdSearch" placeholder="${tr('sale.prod.ph')}" aria-label="${tr('sale.prod.ph')}" autocomplete="off">
            <div id="saleProds" class="prod-grid"></div>
            <details class="sale-quick" id="saleQuick">
              <summary>${PLUS}<span>${tr('sale.quick')}</span></summary>
              <div class="item-add" style="margin-top:10px">
                <input id="sqName" placeholder="${tr('items.name.opt')}" aria-label="${tr('items.name')}" autocomplete="off">
                <input id="sqQty" inputmode="decimal" placeholder="${tr('items.qty')}" aria-label="${tr('items.qty')}" autocomplete="off">
                <input id="sqPrice" inputmode="numeric" placeholder="${tr('items.price')}" aria-label="${tr('items.price')}" autocomplete="off">
                <button type="button" id="sqAdd" title="${tr('items.add')}" aria-label="${tr('items.add')}">+</button>
              </div>
            </details>
          </section>
        </div>
        <aside class="sale-card sale-cart" id="saleCart">
          <h3>${tr('sale.cart')}</h3>
          <div id="saleCartList"></div>
          <div class="cart-total"><span>${tr('sale.total')}</span><b id="saleTotal"></b></div>
          <div id="saleWarn" class="warn" hidden></div>
          <div id="salePlanWrap"></div>
          <div class="chips" id="saleDue"><span class="chips-label">${tr('chips.due')}</span>
            ${DUE_DAYS.map(d => `<button type="button" data-sd="${d}">${tr(DUE_KEYS[d])}</button>`).join('')}
            <select class="chip-select" id="saleDueSel" aria-label="${tr('tx.due')}"><option value="">${tr('chip.other')}</option>${Array.from({ length: 36 }, (_, i) => `<option value="m${i + 1}">${tr('plan.mo', { n: i + 1 })}</option>`).join('')}</select></div>
          <input id="saleNote" placeholder="${tr('tx.note')}" aria-label="${tr('tx.note')}" autocomplete="off">
          <button type="button" class="primary sale-submit" id="saleSubmit"></button>
          <div id="saleDone"></div>
        </aside>
      </div>
      <section class="sale-card recent-card" id="saleRecentCard">
        <div class="recent-head">
          <h3>${tr('sale.recent')}</h3>
          <div class="chips" id="saleRecentF" style="margin:0">
            <button type="button" data-rf="today">${tr('badge.today')}</button>
            <button type="button" data-rf="week">${tr('sale.recent.week')}</button>
            <button type="button" data-rf="month">${tr('sale.recent.month')}</button>
            <button type="button" data-rf="all">${tr('per.all')}</button>
          </div>
        </div>
        <p class="recent-sum" id="saleRecentSum"></p>
        <div id="saleRecent"></div>
      </section>
      <div class="sale-bar" id="saleBar" hidden>
        <span id="saleBarInfo"></span>
        <button type="button" class="primary" id="saleBarGo">${tr('sale.checkout')}</button>
      </div>`;
    bind();
  }

  // ---------- Mijoz ----------
  function renderCust() {
    const c = cust(), box = $('saleCustBox');
    if (c) {
      const b = balance(c);
      const lim = c.limit > 0 ? ` · ${tr('sale.limitLeft', { v: fmt(Math.max(0, c.limit - b)) })}` : '';
      box.innerHTML = `<div class="cust-sel">${avatarHtml(c)}
        <div class="cust-sel-txt"><b>${esc(c.name)}</b><small>${tr('sale.debt', { v: fmt(Math.max(0, b)) })}${lim}</small></div>
        <button type="button" class="small" id="saleCustChange">${tr('sale.cust.change')}</button></div>`;
      return;
    }
    box.innerHTML = `<div class="cust-pick">
        <input type="search" id="saleCustSearch" placeholder="${tr('sale.cust.ph')}" aria-label="${tr('sale.cust.ph')}" autocomplete="off" value="${esc(S.cq)}">
        <div id="saleCustList" class="pick-list"></div>
      </div>
      <button type="button" class="small with-ico" id="saleNewCust" style="margin-top:8px">${PLUS}<span>${tr('cust.new')}</span></button>`;
    renderCustList();
  }
  function renderCustList() {
    const q = S.cq.trim().toLowerCase(), qd = q.replace(/\s/g, '');
    const list = db.customers.filter(c => !q || c.name.toLowerCase().includes(q) || (qd && (c.phone || '').replace(/\s/g, '').includes(qd)))
      .sort((a, b) => lastActivity(b).localeCompare(lastActivity(a))).slice(0, 6);
    $('saleCustList').innerHTML = list.length ? list.map(c => `<button type="button" class="pick" data-cid="${c.id}">${avatarHtml(c)}
        <span><b>${esc(c.name)}</b><small>${esc(c.phone || '')}</small></span>
        <span class="pick-debt ${balance(c) > 0 ? 'debt' : ''}">${balance(c) > 0 ? fmt(balance(c)) : ''}</span></button>`).join('')
      : `<div class="empty small">${tr('sale.cust.none')}</div>`;
  }

  // ---------- Mahsulotlar ----------
  function renderProds() {
    const q = S.q.trim().toLowerCase();
    const list = db.products.filter(p => !q || p.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    if (!db.products.length) { $('saleProds').innerHTML = `<div class="empty small">${tr('sale.prod.empty')}</div>`; $('saleQuick').open = true; return; }
    $('saleProds').innerHTML = list.length ? list.map(p => {
      const inCart = S.cart.find(i => i.name.toLowerCase() === p.name.toLowerCase());
      return `<button type="button" class="prod-tile${inCart ? ' in' : ''}${p.photo ? ' has-img' : ''}" data-pid="${p.id}">
        ${p.photo ? `<span class="tile-img"><img src="${p.photo}" alt=""></span>` : ''}
        <b>${esc(p.name)}</b><span>${fmt(p.price)}${p.unit ? ' / ' + esc(p.unit) : ''}</span>
        ${inCart ? `<i class="qty-badge">${qtyStr(inCart.qty)}</i>` : ''}</button>`;
    }).join('') : `<div class="empty small">${tr('p.none')}</div>`;
  }

  // ---------- Savat ----------
  function addToCart(name, price, unit, qty) {
    const ex = S.cart.find(i => i.name.toLowerCase() === name.toLowerCase() && i.price === price);
    if (ex) ex.qty = Math.round((ex.qty + qty) * 1000) / 1000;
    else S.cart.push({ name, price, unit: unit || '', qty });
    S.done = null;
    renderProds(); renderCart();
  }
  function renderCart() {
    const list = $('saleCartList');
    list.innerHTML = S.cart.length ? S.cart.map((i, n) => `<div class="cart-row">
        <div class="cart-name">${prodThumb(findProduct(i.name), 'sm')}<span><b>${esc(i.name)}</b><small>${fmt(i.price)}${i.unit ? ' / ' + esc(i.unit) : ''}</small></span></div>
        <div class="stepper">
          <button type="button" data-dec="${n}" aria-label="−">${MINUS}</button>
          <input data-q="${n}" inputmode="decimal" value="${qtyStr(i.qty)}" aria-label="${tr('items.qty')}">
          <button type="button" data-inc="${n}" aria-label="+">${PLUS}</button>
        </div>
        <div class="cart-sum">${fmtNum(i.qty * i.price)}</div>
        <button type="button" class="x" data-rm="${n}" aria-label="${tr('items.remove')}">${ICONS.x}</button>
      </div>`).join('') : `<div class="empty small">${tr('sale.cart.empty')}</div>`;
    const t = total();
    $('saleTotal').textContent = fmt(t);
    $('saleClear').hidden = !S.cart.length;
    let hit = false;
    document.querySelectorAll('#saleDue [data-sd]').forEach(b => { const on = b.dataset.sd === S.due; b.classList.toggle('on', on); hit = hit || on; });
    $('saleDueSel').value = hit ? '' : S.due; $('saleDueSel').classList.toggle('on', !hit && !!S.due);
    // Limit ogohlantirishi
    const c = cust(), w = $('saleWarn');
    if (c && c.limit > 0 && t > 0) {
      const after = balance(c) + t;
      if (after > c.limit) { w.hidden = false; w.className = 'warn bad'; w.textContent = tr('warn.over', { over: fmt(after - c.limit), limit: fmt(c.limit), after: fmt(after) }); }
      else if (after >= c.limit * 0.8) { w.hidden = false; w.className = 'warn'; w.textContent = tr('warn.near', { after: fmt(after), limit: fmt(c.limit) }); }
      else w.hidden = true;
    } else w.hidden = true;
    if (salePlan) salePlan.draw();
    const btn = $('saleSubmit'), pl = salePlan && salePlan.read(), shownAmt = pl && pl.base ? pl.financed : t;
    btn.innerHTML = `${CHECK}<span>${tr('sale.submit')}${shownAmt ? ' · ' + fmt(shownAmt) : ''}</span>`;
    btn.disabled = !c || !S.cart.length;
    btn.title = !c ? tr('sale.needCust') : !S.cart.length ? tr('sale.needItems') : '';
    // Telefonda pastdagi qisqa panel
    const n = S.cart.length;
    $('saleBar').hidden = !n;
    $('saleBarInfo').innerHTML = n ? `<small>${tr('sale.items', { n })}</small><b>${fmt(t)}</b>` : '';
    $('saleDone').innerHTML = S.done ? `<div class="sale-done">${CHECK}<span>${esc(S.done.msg)}</span>
      <button type="button" class="small" id="saleOpenProfile">${tr('sale.openProfile')}</button></div>` : '';
  }


  // ---------- Barcha nasiyalar (savdodan ham, mijoz profilidan ham) ----------
  function renderRecent() {
    const box = $('saleRecent'); if (!box) return;
    const td = today();
    const from = { today: td, week: addDays(-6), month: addDays(-29), all: '' }[S.rf] || '';
    const all = db.customers.flatMap(c => c.tx.filter(t => t.kind === 'debt' && t.date >= from).map(t => ({ c, t })))
      .sort((a, b) => b.t.date.localeCompare(a.t.date) || (b.t.ts || 0) - (a.t.ts || 0));
    document.querySelectorAll('#saleRecentF [data-rf]').forEach(b => b.classList.toggle('on', b.dataset.rf === S.rf));
    const sum = all.reduce((s, x) => s + x.t.amount, 0);
    $('saleRecentSum').textContent = all.length ? tr('sale.recent.sum', { n: all.length, v: fmt(sum) }) : '';
    if (!all.length) { box.innerHTML = `<div class="empty small">${tr('sale.recent.empty')}</div>`; return; }
    box.innerHTML = all.slice(0, S.rn).map(({ c, t }) => {
      const what = t.items && t.items.length ? itemsText(t.items) : t.note || '';
      return `<button type="button" class="recent-row" data-rcid="${c.id}">
        ${avatarHtml(c)}
        <span class="recent-main"><b>${esc(c.name)}</b><small>${fmtDate(t.date)}${what ? ' · ' + esc(what) : ''}</small></span>
        <span class="recent-amt">+${fmt(t.amount)}${t.plan ? `<small>${esc(planChip(t.plan))}</small>` : ''}</span>
      </button>`;
    }).join('') + (all.length > S.rn ? `<button type="button" class="small recent-more" id="saleRecentMore">${tr('sale.recent.more', { n: all.length - S.rn })}</button>` : '');
  }
  // ---------- Rasmiylashtirish ----------
  function submit() {
    const c = cust();
    if (!c) { toast(tr('sale.needCust')); $('saleCustSearch')?.focus(); return; }
    if (!S.cart.length) { toast(tr('sale.needItems')); return; }
    const plan = salePlan && salePlan.read();
    const amount = plan && plan.base ? plan.financed : total();
    if (c.limit > 0 && balance(c) + amount > c.limit &&
        !confirm(tr('confirm.limit', { name: c.name, limit: fmt(c.limit), after: fmt(balance(c) + amount), over: fmt(balance(c) + amount - c.limit) }))) return;
    const due = S.due === '' ? null : chipDate(S.due);
    const tx = { id: uid(), ts: Date.now(), kind: 'debt', amount, date: today(), due, note: $('saleNote').value.trim(), items: S.cart.map(i => ({ ...i })) };
    if (plan && plan.base) attachPlan(tx, plan);
    c.tx.push(tx);
    if (!save()) { c.tx.pop(); return; }
    if (window.qaytarTgNotify) window.qaytarTgNotify(c, tx);
    S.done = { cid: c.id, msg: tr('sale.done', { name: c.name, v: fmt(amount) }) };
    S.cart = []; S.cust = null; S.cq = ''; $('saleNote').value = ''; if (salePlan) salePlan.reset();
    renderCust(); renderProds(); renderCart(); renderRecent();
    toast(tr('t.debtSaved'));
  }

  // ---------- Hodisalar ----------
  let bound = false;
  function bind() {
    if (bound) return; // ishlovchilar sahifa elementiga bir marta ulanadi (qayta chizishda takrorlanmasin)
    bound = true;
    const v = $('saleView');
    v.addEventListener('input', (e) => {
      if (e.target.id === 'saleCustSearch') { S.cq = e.target.value; renderCustList(); }
      if (e.target.id === 'saleProdSearch') { S.q = e.target.value; renderProds(); }
      if (e.target.id === 'sqPrice') { const n = parseAmount(e.target.value); e.target.value = n ? fmtNum(n) : ''; }
    });
    v.addEventListener('change', (e) => {
      if (e.target.id === 'saleDueSel') { if (e.target.value) { S.due = e.target.value; localStorage.setItem('qaytar.saleDue', S.due); } renderCart(); return; }
      const n = e.target.dataset.q;
      if (n !== undefined) { const q = parseQty(e.target.value); if (q > 0) S.cart[+n].qty = q; else S.cart.splice(+n, 1); renderProds(); renderCart(); }
    });
    v.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && ['sqName', 'sqQty', 'sqPrice'].includes(e.target.id)) { e.preventDefault(); quickAdd(); }
      if (e.key === 'Enter' && e.target.dataset.q !== undefined) e.target.blur();
    });
    v.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.cid) { S.cust = t.dataset.cid; S.cq = ''; S.done = null; renderCust(); renderCart(); return; }
      if (t.id === 'saleCustChange') { S.cust = null; renderCust(); renderCart(); setTimeout(() => $('saleCustSearch')?.focus(), 30); return; }
      if (t.id === 'saleNewCust') { window.qaytarSaleAfterNewCustomer = (id) => { S.cust = id; renderCust(); renderCart(); }; openCustomerForm(); return; }
      if (t.dataset.pid) { const p = db.products.find(x => x.id === t.dataset.pid); if (p) addToCart(p.name, p.price, p.unit, 1); return; }
      if (t.dataset.inc !== undefined) { S.cart[+t.dataset.inc].qty += 1; renderProds(); renderCart(); return; }
      if (t.dataset.dec !== undefined) { const i = S.cart[+t.dataset.dec]; i.qty -= 1; if (i.qty <= 0) S.cart.splice(+t.dataset.dec, 1); renderProds(); renderCart(); return; }
      if (t.dataset.rm !== undefined) { S.cart.splice(+t.dataset.rm, 1); renderProds(); renderCart(); return; }
      if (t.dataset.sd !== undefined) { S.due = t.dataset.sd; localStorage.setItem('qaytar.saleDue', S.due); renderCart(); return; }
      if (t.id === 'sqAdd') return quickAdd();
      if (t.id === 'saleSubmit') return submit();
      if (t.id === 'saleClear') { S.cart = []; S.done = null; renderProds(); renderCart(); return; }
      if (t.id === 'saleBarGo') { $('saleCart').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      if (t.id === 'saleOpenProfile' && S.done) { openDetail(S.done.cid); return; }
      if (t.dataset.rf) { S.rf = t.dataset.rf; S.rn = 20; renderRecent(); return; }
      if (t.id === 'saleRecentMore') { S.rn += 20; renderRecent(); return; }
      if (t.dataset.rcid) { openDetail(t.dataset.rcid); return; }
    });
  }
  function quickAdd() {
    const price = parseAmount($('sqPrice').value), qty = parseQty($('sqQty').value) || 1;
    if (!price) return $('sqPrice').focus();
    const name = $('sqName').value.trim() || autoProductName();
    if (!findProduct(name)) { db.products.push({ id: uid(), name, price, unit: '' }); localStorage.setItem(KEY, JSON.stringify(db)); }
    addToCart(name, price, '', qty);
    ['sqName', 'sqQty', 'sqPrice'].forEach(id => { $(id).value = ''; });
    $('sqName').focus();
  }

  function show() {
    if (S.cust && !cust()) S.cust = null;            // mijoz o'chirilgan bo'lsa
    skeleton();
    $('salePlanWrap').innerHTML = planBoxHtml('sale');
    salePlan = planController('sale', total, (pl) => {
      $('saleDue').hidden = !!pl;
      const btn = $('saleSubmit'); if (!btn) return;
      const amt = pl && pl.base ? pl.financed : total();
      btn.innerHTML = `${CHECK}<span>${tr('sale.submit')}${amt ? ' · ' + fmt(amt) : ''}</span>`;
    });
    salePlan.reset();
    renderCust(); renderProds(); renderCart(); renderRecent();
  }
  window.qaytarSale = { show };
  // Boshqa joyda (masalan, mijoz profilida) yozilgan nasiya ham shu ro'yxatda darhol ko'rinsin
  window.qaytarSaleRefresh = () => { if ($('saleView').hidden || !$('saleRecent')) return; renderRecent(); if (!cust() && $('saleCustList')) renderCustList(); };
  // Til almashganda yoki ma'lumot o'zgarganda — ochiq bo'lsa qayta chizish
  window.qaytarSaleRedraw = () => { if (!$('saleView').hidden) { const q = S.q; show(); if (q) { $('saleProdSearch').value = q; } } };
})();
