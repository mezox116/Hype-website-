/* Hype — shared frontend logic */
(function () {
  'use strict';

  const ICONS = {
    discord: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.3.6a18 18 0 0 0-6.2 0L8.6 3a19.8 19.8 0 0 0-4.9 1.4C.6 9 0 13.5.3 18a20 20 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.300.7-2 1L18 21a20 20 0 0 0 6-3c.4-5.200-.7-9.700-3.700-13.600ZM8.500 15.300c-1.200 0-2.100-1.100-2.100-2.400s.9-2.400 2.100-2.400 2.100 1.100 2.100 2.400-.9 2.400-2.100 2.400Zm7 0c-1.200 0-2.100-1.100-2.100-2.400s.9-2.400 2.100-2.400 2.100 1.100 2.100 2.400-.9 2.400-2.100 2.400Z"/></svg>',
    telegram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M21 3 3 10.500l6 2.200 2.200 6.300 3.300-4.300 5 3.700L21 3Z"/><path d="m9 12.700 12-9.700"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9.500"/><path d="M12 11v6M12 7.500v.5" stroke-linecap="round"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="8" r="3.200"/><path d="M3 19c0-3.200 2.700-5 6-5s6 1.800 6 5"/><circle cx="17" cy="9" r="2.400"/><path d="M17 14c2.600 0 4.500 1.400 4.500 4"/></svg>',
    door: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M14 4h5v16h-5M4 12h11M11 8l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    google: '<svg viewBox="0 0 24 24"><path fill="#4285F4" d="M22.500 12.200c0-.8-.1-1.500-.2-2.200H12v4.300h5.900a5 5 0 0 1-2.200 3.300v2.800h3.500c2.100-1.900 3.300-4.700 3.300-8.200Z"/><path fill="#34A853" d="M12 23c3 0 5.400-1 7.200-2.700l-3.500-2.800c-1 .7-2.200 1.100-3.700 1.100-2.800 0-5.200-1.900-6-4.500H2.400v2.800A11 11 0 0 0 12 23Z"/><path fill="#FBBC05" d="M6 14.100a6.600 6.600 0 0 1 0-4.200V7.100H2.400a11 11 0 0 0 0 9.800L6 14.100Z"/><path fill="#EA4335" d="M12 5.400c1.600 0 3 .6 4.100 1.600l3.100-3.100A11 11 0 0 0 2.400 7.100L6 9.900c.8-2.600 3.200-4.500 6-4.500Z"/></svg>',
  };
  window.HYPE_ICONS = ICONS;

  const PAGES = [
    ['index', 'Home', '/'],
    ['about', 'About', '/about.html'],
    ['community', 'Community', '/community.html'],
    ['join', 'Join', '/join.html'],
  ];

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function getJSON(url, opts) {
    const r = await fetch(url, opts);
    let d = {}; try { d = await r.json(); } catch (e) {}
    if (!r.ok) { const err = new Error(d.error || 'Error'); err.status = r.status; throw err; }
    return d;
  }
  window.hypeFetch = getJSON;

  /* ---------- nav + footer ---------- */
  function buildChrome() {
    const page = document.body.dataset.page;
    if (!page || page === 'login') return;
    const nav = document.createElement('header');
    nav.className = 'nav';
    nav.innerHTML =
      '<a class="logo" href="/">HYPE</a><ul>' +
      PAGES.map(([id, label, href]) => `<li><a href="${href}" class="${id === page ? 'active' : ''}">${label}</a></li>`).join('') +
      '</ul>';
    document.body.prepend(nav);

    const foot = document.createElement('footer');
    foot.textContent = '@Hype since 2019';
    document.body.append(foot);

    getJSON('/api/me').then((me) => {
      const box = document.createElement('div');
      box.className = 'me';
      box.innerHTML = `<span>${esc(me.name)}</span>` + (me.staff ? '<a href="/staff.html" style="color:#6cc4ff">Panel</a>' : '') + '<button id="lo">Logout</button>';
      nav.append(box);
      $('#lo').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login.html'; };
    }).catch(() => { location.href = '/login.html'; });
  }

  /* ---------- ambient particles (light, ~45 dots) ---------- */
  function particles() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas');
    c.id = 'fx';
    const a = document.createElement('div'); a.className = 'aurora';
    document.body.prepend(c); document.body.prepend(a);
    const ctx = c.getContext('2d');
    let w, h, dots;
    const init = () => {
      w = c.width = innerWidth; h = c.height = innerHeight;
      const n = Math.min(55, Math.floor(w * h / 26000));
      dots = Array.from({ length: n }, () => ({
        x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.4 + .3,
        vy: -(Math.random() * .25 + .05), vx: (Math.random() - .5) * .12, a: Math.random() * .6 + .15, p: Math.random() * 6.3,
      }));
    };
    const tick = (t) => {
      ctx.clearRect(0, 0, w, h);
      for (const d of dots) {
        d.x += d.vx; d.y += d.vy;
        if (d.y < -5) { d.y = h + 5; d.x = Math.random() * w; }
        const al = d.a * (0.6 + 0.4 * Math.sin(t / 900 + d.p));
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283);
        ctx.fillStyle = `rgba(110,190,255,${al})`;
        ctx.shadowColor = 'rgba(80,170,255,.9)'; ctx.shadowBlur = 8; ctx.fill();
      }
      requestAnimationFrame(tick);
    };
    init(); addEventListener('resize', init); requestAnimationFrame(tick);
  }

  /* ---------- scroll reveal ---------- */
  function reveal() {
    const els = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    els.forEach((e) => io.observe(e));
  }

  /* ---------- fill icons / links ---------- */
  async function fillLinks() {
    document.querySelectorAll('[data-icon]').forEach((el) => { el.insertAdjacentHTML('afterbegin', ICONS[el.dataset.icon] || ''); });
    try {
      const cfg = await getJSON('/api/config');
      document.querySelectorAll('[data-link]').forEach((a) => { a.href = cfg.links[a.dataset.link] || '#'; a.target = '_blank'; a.rel = 'noopener'; });
    } catch (e) {}
  }

  /* ---------- servers (home page) ---------- */
  async function loadServers() {
    const box = $('#servers');
    if (!box) return;
    const render = (list) => {
      box.innerHTML = list.map((s) => `
        <article class="card reveal in">
          <h3><span class="dot ${s.online ? 'on' : ''}" title="${s.online ? 'Online' : 'Offline'}"></span>${esc(s.name)}</h3>
          <div class="field"><span>IP</span><div><b>${esc(s.ip || 'Coming soon')}</b>${s.ip ? `<button data-copy="${esc(s.ip)}">copy</button>` : ''}</div></div>
          <div class="field"><span>PORT</span><div><b>${esc(s.port || '—')}</b>${s.port ? `<button data-copy="${esc(s.port)}">copy</button>` : ''}</div></div>
          <div class="stat">${s.online ? `<b>${s.players}</b>${s.max ? ' / ' + s.max : ''} players online${s.map ? ' · ' + esc(s.map) : ''}` : 'Server offline or not linked yet'}</div>
        </article>`).join('');
      box.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => {
        navigator.clipboard && navigator.clipboard.writeText(b.dataset.copy);
        const t = b.textContent; b.textContent = 'copied ✓'; setTimeout(() => b.textContent = t, 1200);
      });
    };
    const refresh = () => getJSON('/api/servers').then((d) => render(d.servers)).catch(() => {});
    refresh(); setInterval(refresh, 30000);
  }

  /* ---------- hero image fallback ---------- */
  function hero() {
    const img = $('#heroImg');
    if (!img) return;
    img.onload = () => { img.classList.add('ok'); const b = $('#bombCss'); if (b) b.style.display = 'none'; };
    img.src = '/img/hero.png';
  }

  document.addEventListener('DOMContentLoaded', () => {
    particles(); buildChrome(); fillLinks(); loadServers(); hero(); reveal();
  });
})();
