// Qaytar — Telegram Mini App rejimi.
// Ilova @qaytar_app_bot ichida ochilganda:
//  • Telegram'ning "Orqaga" tugmasi, ranglari va havolalari ishlaydi;
//  • daftar sync.js orqali Qaytar serveriga saqlanadi (telefondagi ilova bilan bitta daftar).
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
    // Sinxronlash Telegram imzolagan initData bilan boshlanadi
    if (window.qaytarSyncStart) window.qaytarSyncStart();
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
})();
