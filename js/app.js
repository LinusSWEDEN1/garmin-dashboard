/* Pulse · app.js: Login, refresh, events and start-up. Loaded in order by index.html; all files share one scope. */
'use strict';

/* ================= login, refresh, events ================= */
function renderLogin(msg) {
  S.mode = 'login';
  root.innerHTML = '<div class="scroll"><div class="login"><img class="logo" src="icon-192.png" alt=""><h1>Pulse</h1><p>Your recovery, on your terms.</p>' +
    (LIVE_OK ? '<input class="field" id="em" type="email" autocomplete="username" placeholder="Email" inputmode="email" autocapitalize="off"><input class="field" id="pw" type="password" autocomplete="current-password" placeholder="Password"><div class="err" id="err">' + esc(msg || '') + '</div><button class="btn" data-act="login">Sign in</button>'
      : '<div class="banner">Add your Supabase URL and publishable key to config.js to connect your data.</div>') +
    '<button class="lnk" data-act="demo">Preview with demo data</button></div></div>';
}
function startDemo(tier) { S.demo = tier || 'ease'; setModel(demoModel(S.demo), 'demo'); }
async function refresh() {
  if (S.source === 'demo') { setModel(demoModel(S.demo), 'demo'); if (S.sheet) openSheet(S.sheet); toast('Demo refreshed'); return; }
  if (S.loading) return; S.loading = true; S.err = ''; if (S.model) renderView();
  try { const m = await loadLive(); store.set('model', m); setModel(m, 'live'); toast('Up to date'); }
  catch (e) { S.err = e.message; if (/signed out|expired/i.test(e.message)) { S.loading = false; auth.out(); renderLogin('Please sign in again'); return; } }
  S.loading = false; if (S.model) renderView(); else { S.model = { days: [], acts: [], loadBy: {}, built: Date.now() }; mountApp(); }
}
async function doLogin() {
  const em = $('#em').value.trim(), pw = $('#pw').value, err = $('#err'), btn = $('[data-act=login]');
  if (!em || !pw) { err.textContent = 'Enter email and password'; return; }
  btn.textContent = 'Signing in…'; err.textContent = '';
  try { await auth.login(em, pw); } catch (e) { err.textContent = e.message; btn.textContent = 'Sign in'; return; }
  S.demo = null; mountApp(); refresh();
}
function act(a, t) {
  if (a === 'login') doLogin();
  else if (a === 'demo') startDemo('ease');
  else if (a === 'refresh') refresh();
  else if (a === 'close') closeSheet();
  else if (a === 'demotier') { S.demo = t.dataset.v; setModel(demoModel(S.demo), 'demo'); refreshSheet(); }
  else if (a === 'zoneset') { store.set('zoneset', t.dataset.v); setModel(S.model, S.source); refreshSheet(); }
  else if (a === 'savebody') saveBody();
  else if (a === 'openlog') { S.log = newLog(); openSheet('log'); }
  else if (a.indexOf('lg') === 0) logAct(a, t);
  else if (a === 'crewseason') { S.crewSeason = +t.dataset.v; refreshSheet(); }
  else if (a === 'layout') { store.set('layout', t.dataset.v); applyLayout(); renderView(); refreshSheet(); }
  else if (a === 'exportmd') downloadExport();
  else if (a === 'savecaps') saveCaps();
  else if (a === 'sesslink') linkSession(t.dataset.e, t.dataset.a);
  else if (a.indexOf('lab') === 0) labAct(a, t);
  else if (a === 'jday') { const n = $('#j-note'); if (n && S.jd) S.jd.note = n.value; S.jd.day = t.dataset.v; refreshSheet(); }
  else if (a === 'jtag') { const n = $('#j-note'); if (n) S.jd.note = n.value; const k = S.jd.tags.indexOf(t.dataset.v); if (k >= 0) S.jd.tags.splice(k, 1); else S.jd.tags.push(t.dataset.v); refreshSheet(); }
  else if (a === 'jenergy' || a === 'jsore') { const n = $('#j-note'); if (n) S.jd.note = n.value; const f = a === 'jenergy' ? 'energy' : 'soreness'; S.jd[f] = S.jd[f] === +t.dataset.v ? null : +t.dataset.v; refreshSheet(); }
  else if (a === 'jsave') saveJournal();
  else if (a === 'copymd') copyExport();
  else if (a === 'bodymetric') { S.bodyMetric = t.dataset.v; refreshSheet(); }
  else if (a === 'estbf') estimateBF();
  else if (a === 'clearcache') { store.del('model'); toast('Saved copy cleared'); }
  else if (a === 'signout') { closeSheet(); auth.out(); S.model = null; S.demo = null; S.source = ''; renderLogin(); }
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-open],[data-tab],[data-act]'); if (!t) return;
  if (t.dataset.act) act(t.dataset.act, t); else if (t.dataset.open) openSheet(t.dataset.open); else if (t.dataset.tab) { if (S.sheet) closeSheet(); setTab(t.dataset.tab); }
});
document.addEventListener('change', e => {
  const t = e.target; if (!t) return;
  if (t.dataset && t.dataset.pref && t.value) { store.set(t.dataset.pref, t.value); if (S.model && S.ev) renderView(); toast('Saved'); }
  if (t.id === 'bm-sex') store.set('sex', t.value);
  if (t.id === 'lg-date' && t.value && S.log) { syncLogFromDom(); S.log.date = t.value; refreshSheet(); }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && S.mode === 'login' && e.target.id === 'pw') doLogin(); });
window.addEventListener('popstate', () => { if (S.sheet) closeSheet(true); });
function bindGestures() {
  const sc = $('#scroll'), ptr = $('.ptr'); let y0 = 0, pull = 0;
  sc.addEventListener('touchstart', e => { y0 = sc.scrollTop <= 0 ? e.touches[0].clientY : 0; pull = 0; }, { passive: true });
  sc.addEventListener('touchmove', e => { if (!y0) return; pull = e.touches[0].clientY - y0; if (pull > 10) { ptr.style.opacity = clamp(pull / 90, 0, 1); ptr.textContent = pull > 80 ? 'Release to refresh' : 'Pull to refresh'; } }, { passive: true });
  sc.addEventListener('touchend', () => { ptr.style.opacity = 0; if (y0 && pull > 80) refresh(); y0 = 0; pull = 0; });
  const panel = $('#sheet .panel'); let sy = 0, dy = 0, drag = false;
  const head = [$('.grab', panel), $('.shead', panel)];
  head.forEach(h => {
    h.addEventListener('touchstart', e => { sy = e.touches[0].clientY; dy = 0; drag = true; panel.style.transition = 'none'; }, { passive: true });
    h.addEventListener('touchmove', e => { if (!drag) return; dy = Math.max(0, e.touches[0].clientY - sy); panel.style.transform = 'translateY(' + dy + 'px)'; }, { passive: true });
    h.addEventListener('touchend', () => { drag = false; panel.style.transition = ''; panel.style.transform = ''; if (dy > 110) closeSheet(); });
  });
}

/* ---------- no pinch zoom, no double-tap zoom ---------- */
['gesturestart', 'gesturechange', 'gestureend'].forEach(n => document.addEventListener(n, e => e.preventDefault()));
document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });

/* ================= boot ================= */
function boot() {
  applyLayout();
  const q = new URLSearchParams(location.search);
  if (q.has('demo')) { startDemo(q.get('demo') || 'ease'); return; }
  if (!LIVE_OK || !auth.s) { renderLogin(); return; }
  const cached = store.get('model');
  if (cached && cached.days) setModel(cached, 'cache'); else { S.model = null; mountApp(); }
  refresh();
}
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
