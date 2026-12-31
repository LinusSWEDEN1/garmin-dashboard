/* Pulse: phone-first recovery dashboard. No dependencies, no build step. */
(function () {
'use strict';

/* ================= config & rules ================= */
const CFG = window.CONFIG || {};
const BASE = (CFG.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = CFG.SUPABASE_PUBLISHABLE_KEY || '';
const LIVE_OK = !!(BASE && KEY);

// Hypotheses, not validated science. Tune after you have 4+ weeks of your own data.
const RULES = {
  version: '0.1',
  window: 28,          // days of history used for your personal baseline
  minBase: 5,          // min baseline points before a signal can be judged
  minPreview: 7,       // days before a low-confidence verdict appears
  minLive: 14,         // days before the verdict counts as live
  zFlag: 1.0,          // robust z-score (in the "worse" direction) that flags a signal
  zBad: 2.0,           // strongly off
  sleepHardMin: 5.5 * 3600,
  spike: 1.5,          // this week's load vs typical week
};

/* ---------- heart rate zone definitions (override numbers in config.js) ---------- */
const MAXHR = CFG.MAX_HR || 194, RESTHR = CFG.REST_HR || 54, LTHR = CFG.LTHR || 180;
const ZSETS = [
  { id: 'reserve', short: 'Reserve', name: 'Heart rate reserve', note: 'rest ' + RESTHR + ', max ' + MAXHR, bounds: [0.6, 0.7, 0.8, 0.9].map(p => Math.round(RESTHR + p * (MAXHR - RESTHR))) },
  { id: 'threshold', short: 'Threshold', name: 'Threshold based', note: 'LTHR ' + LTHR + ' (estimate)', bounds: [0.85, 0.9, 0.95, 1.0].map(p => Math.round(LTHR * p)) },
  { id: 'garmin_run', short: 'Garmin run', name: 'Garmin running zones', note: 'percent of max HR', bounds: CFG.GARMIN_RUN_BOUNDS || [116, 136, 155, 175] },
  { id: 'garmin', short: 'As recorded', name: 'Garmin as recorded', note: 'each sport as your watch set it', bounds: null },
];
const zsel = () => ZSETS.find(z => z.id === (store.get('zoneset') || CFG.ZONE_DEFAULT || 'reserve')) || ZSETS[0];
const curBounds = () => zsel().bounds;
const zoneRange = (i, B) => (i === 0 ? 'under ' + B[0] : i === 4 ? B[3] + '+' : B[i - 1] + '–' + (B[i] - 1)) + ' bpm';

/* ================= tiny helpers ================= */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const isNum = v => typeof v === 'number' && isFinite(v);
const num = v => (isNum(v) ? v : null);
const pad = n => String(n).padStart(2, '0');
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('pulse.' + k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('pulse.' + k, JSON.stringify(v)); } catch (e) { /* quota */ } },
  del(k) { try { localStorage.removeItem('pulse.' + k); } catch (e) { /* ignore */ } },
};
function todayISO() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function addDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dow(iso) { return (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7; } // Monday = 0
const DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = iso => DN[dow(iso)] + ' ' + parseInt(iso.slice(8), 10);
const fmtDate = iso => DN[dow(iso)] + ' ' + parseInt(iso.slice(8), 10) + ' ' + MN[parseInt(iso.slice(5, 7), 10) - 1];
const fmtDur = s => { if (!isNum(s)) return '–'; const m = Math.round(s / 60), h = Math.floor(m / 60); return h ? h + 'h ' + pad(m % 60) + 'm' : (m % 60) + 'm'; };
const fmtDurS = s => { if (!isNum(s)) return '–'; return (s / 3600).toFixed(1).replace(/\.0$/, '') + 'h'; };
const fmtClock = m => { if (!isNum(m)) return '–'; m = ((Math.round(m) % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '±');

function quant(sorted, q) {
  if (!sorted.length) return null;
  const p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo);
}
function baseline(vals) {
  const v = vals.filter(isNum).sort((a, b) => a - b);
  if (!v.length) return { n: 0 };
  const med = quant(v, 0.5);
  const dev = v.map(x => Math.abs(x - med)).sort((a, b) => a - b);
  return { n: v.length, med, mad: quant(dev, 0.5), p25: quant(v, 0.25), p75: quant(v, 0.75), min: v[0], max: v[v.length - 1] };
}
const avg = a => { const v = a.filter(isNum); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };

/* ================= auth + REST (no SDK, no CDN) ================= */
const auth = {
  s: store.get('session'),
  save(j) {
    this.s = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 - 30000, email: (j.user && j.user.email) || (this.s && this.s.email) || '' };
    store.set('session', this.s);
  },
  async login(email, password) {
    const r = await fetch(BASE + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error_description || j.msg || 'Sign-in failed');
    this.save(j);
  },
  async refresh() {
    if (!this.s || !this.s.refresh) throw new Error('signed out');
    const r = await fetch(BASE + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: this.s.refresh }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { this.out(); throw new Error('Session expired'); }
    this.save(j);
  },
  async token() {
    if (!this.s) throw new Error('signed out');
    if (Date.now() > this.s.exp) await this.refresh();
    return this.s.access;
  },
  out() { this.s = null; store.del('session'); store.del('model'); },
};
async function rest(path) {
  const go = async () => fetch(BASE + '/rest/v1/' + path, { headers: { apikey: KEY, Authorization: 'Bearer ' + (await auth.token()) } });
  let r = await go();
  if (r.status === 401) { await auth.refresh(); r = await go(); }
  if (!r.ok) throw new Error('Data request failed (' + r.status + ')');
  return r.json();
}
async function loadLive() {
  const since = addDays(todayISO(), -75);
  const [daily, acts, lock, hrRows, bodyRows, crew, tlog] = await Promise.all([
    rest('raw_daily?select=day,endpoint,seq,payload&day=gte.' + since + '&order=day.asc&limit=1000'),
    rest('raw_activities?select=payload&start_local=gte.' + since + 'T00:00:00&order=start_local.desc&limit=300'),
    loadLockin().catch(e => ({ state: 'err', msg: e.message })),
    rest('hr_sessions?select=activity_id,n_hr,mean_hr,max_hr,max_30s,best,hist&start_local=gte.' + since + 'T00:00:00&limit=500').catch(() => []),
    rest('body_metrics?select=*&order=day.asc&limit=500').catch(() => []),
    loadCrew().catch(e => ({ state: 'err', msg: e.message })),
    rest('training_log?select=*&order=day.asc&limit=1000').catch(() => []),
  ]);
  const m = buildModel(daily, acts.map(a => a.payload));
  m.lockin = lock;
  m.body = bodyRows || [];
  m.crew = crew;
  m.tlog = tlog || [];
  m.hr = {};
  hrRows.forEach(r => { if (r.n_hr > 0) m.hr[r.activity_id] = { hist: r.hist || {}, best: r.best || {}, mean: r.mean_hr, max: r.max_hr, max30: r.max_30s, n: r.n_hr }; });
  return m;
}

/* ================= Lock-in Tracker (read-only, your own rows only) ================= */
const LK = { url: (CFG.LOCKIN_URL || '').replace(/\/+$/, ''), key: CFG.LOCKIN_KEY || '', name: (CFG.LOCKIN_NAME || '').trim(), table: CFG.LOCKIN_TABLE || '', monthBase: (CFG.LOCKIN_MONTH_BASE === 0 || CFG.LOCKIN_MONTH_BASE === 1 || CFG.LOCKIN_MONTH_BASE === '0' || CFG.LOCKIN_MONTH_BASE === '1') ? Number(CFG.LOCKIN_MONTH_BASE) : null, idx: (CFG.LOCKIN_PERSON_INDEX === 0 || CFG.LOCKIN_PERSON_INDEX) && String(CFG.LOCKIN_PERSON_INDEX).trim() !== '' ? Number(CFG.LOCKIN_PERSON_INDEX) : null };
const LK_ON = !!(LK.url && LK.key && (LK.name || LK.idx != null));
const LK_COLS = {
  person: ['name', 'user', 'user_name', 'username', 'who', 'person', 'player', 'member', 'athlete', 'participant', 'person_name', 'person_index', 'person_idx', 'person_id', 'user_id', 'member_id'],
  date: ['date', 'day_key', 'workout_date', 'logged_at', 'created_at', 'day', 'date_key', 'timestamp', 'ts', 'inserted_at'],
  cat: ['category', 'type', 'activity', 'kind', 'workout_type', 'sport'],
  rpe: ['rpe'],
  run: ['run_type', 'runtype', 'run_kind', 'runkind', 'subtype'],
};
const LK_TABLES = ['workouts', 'workout_logs', 'workout_log', 'workout', 'logs', 'log', 'entries', 'lock_ins', 'lockins', 'activities', 'sessions'];
async function lk(path) {
  const h = { apikey: LK.key };
  if (!LK.key.startsWith('sb_')) h.Authorization = 'Bearer ' + LK.key;
  const r = await fetch(LK.url + '/rest/v1/' + path, { headers: h });
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
const lkPick = (row, list) => { const keys = Object.keys(row); for (const c of list) { const k = keys.find(x => x.toLowerCase() === c); if (k) return k; } return null; };
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based
function detectMonthBase(vals) {
  let bad1 = 0, bad0 = 0;
  vals.forEach(v => {
    const x = typeof v === 'string' && v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (!x) return;
    const y = +x[1], m = +x[2], d = +x[3];
    if (m < 1 || m > 12 || d > daysIn(y, m)) bad1++;
    if (m > 11 || d > daysIn(y, m + 1)) bad0++;
  });
  return bad0 > 0 && bad1 === 0 ? 1 : 0; // Lock-in writes JavaScript months (0 = January), so 0 is the default
}
function lkDate(v, base) {
  if (v == null || v === '') return null;
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  if (typeof v === 'string') {
    const x = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (x) { const mo = +x[2] + (base === 0 ? 1 : 0), y = +x[1] + (mo > 12 ? 1 : 0), mm = mo > 12 ? mo - 12 : mo; return y + '-' + pad(mm) + '-' + pad(+x[3]); }
    const m1 = v.match(/(\d{4})-(\d{2})-(\d{2})/); if (m1 && !/T\d/.test(v)) return m1[1] + '-' + m1[2] + '-' + m1[3];
    if (/^\d{8}$/.test(v)) return v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6, 8);
    if (/^\d+(\.\d+)?$/.test(v)) v = Number(v);
  }
  if (typeof v === 'number') {
    if (v >= 19000101 && v <= 21001231) { const t = String(Math.round(v)); return t.slice(0, 4) + '-' + t.slice(4, 6) + '-' + t.slice(6, 8); }
    if (v > 1e11) return ymd(new Date(v));
    if (v > 1e9) return ymd(new Date(v * 1000));
    if (v > 10000 && v < 30000) return new Date(v * 86400000).toISOString().slice(0, 10);
    return null;
  }
  const d = new Date(v); return isNaN(d) ? null : ymd(d);
}
function lkCat(v) {
  const t = String(v || '').toLowerCase();
  return /gym|strength|weight|lift/.test(t) ? 'gym' : /run/.test(t) ? 'run' : /swim/.test(t) ? 'swim' : /spin|cycl|bike|ride/.test(t) ? 'spin' : 'other';
}
async function loadLockin() {
  if (!LK_ON) return { state: 'off' };
  const tried = []; let found = null, emptyHit = null;
  for (const t of (LK.table ? [LK.table] : LK_TABLES)) {
    try { const rows = await lk(t + '?select=*&limit=1'); tried.push(t + ':ok'); if (rows.length) { found = { t, row: rows[0] }; break; } if (!emptyHit) emptyHit = t; }
    catch (e) { tried.push(t + ':' + (e.status || 'err')); }
  }
  if (!found) return { state: 'err', msg: emptyHit ? 'Table "' + emptyHit + '" returned no rows (empty, or hidden by access rules).' : 'No matching table found. Tried ' + tried.join(', ') + '. Set LOCKIN_TABLE in config.js.', tried };
  const col = { person: lkPick(found.row, LK_COLS.person), date: lkPick(found.row, LK_COLS.date), cat: lkPick(found.row, LK_COLS.cat), rpe: lkPick(found.row, LK_COLS.rpe), run: lkPick(found.row, LK_COLS.run) };
  if (!col.person || !col.date || !col.rpe) return { state: 'err', table: found.t, msg: 'Could not map columns in "' + found.t + '". Columns found: ' + Object.keys(found.row).join(', '), cols: col };
  const sample = found.row[col.person];
  const indexMode = /index|idx|_id$/i.test(col.person) || (sample !== null && sample !== '' && isNum(Number(sample)));
  let filter;
  if (indexMode) {
    if (LK.idx == null) {
      let counts = {};
      try { (await lk(found.t + '?select=' + encodeURIComponent(col.person) + ',' + encodeURIComponent(col.date) + '&limit=1000')).forEach(r => { const k = String(r[col.person]); const d = lkDate(r[col.date]) || ''; const c = counts[k] || (counts[k] = { n: 0, last: '' }); c.n++; if (d > c.last) c.last = d; }); } catch (e) { /* ignore */ }
      const list = Object.keys(counts).sort((a, b) => Number(a) - Number(b)).map(k => k + ': ' + counts[k].n + ' entries, latest ' + (counts[k].last || '?')).join(' | ');
      return { state: 'err', table: found.t, cols: col, msg: 'Your tracker identifies people by number ("' + col.person + '"). Set LOCKIN_PERSON_INDEX in config.js to your number. It is your position in the tracker\'s "Who are you?" list, starting at 0.' + (list ? ' Entries per number: ' + list + '.' : '') };
    }
    filter = encodeURIComponent(col.person) + '=eq.' + encodeURIComponent(LK.idx);
  } else filter = encodeURIComponent(col.person) + '=ilike.' + encodeURIComponent(LK.name);
  const rows = await lk(found.t + '?select=*&' + filter + '&limit=1000');
  const since = addDays(todayISO(), -120);
  const base = LK.monthBase != null ? LK.monthBase : detectMonthBase(rows.map(r => r[col.date]));
  const entries = rows.map(r => ({ id: r.id, at: r.created_at || r.inserted_at || null, date: lkDate(r[col.date], base), cat: lkCat(col.cat ? r[col.cat] : ''), runType: col.run ? String(r[col.run] || '') : '', rpe: r[col.rpe] !== null && r[col.rpe] !== '' && isNum(Number(r[col.rpe])) ? Number(r[col.rpe]) : null }))
    .filter(e => e.date && e.date >= since);
  if (!rows.length) return { state: 'err', table: found.t, cols: col, msg: 'No rows found for ' + (indexMode ? col.person + ' = ' + LK.idx : '"' + LK.name + '" in column "' + col.person + '"') + '.' };
  if (!entries.length) return { state: 'err', table: found.t, cols: col, msg: 'Found ' + rows.length + ' rows but could not read dates from "' + col.date + '". Example format: ' + String(rows[0][col.date]).slice(0, 24) + '.' };
  return { state: 'ok', table: found.t, cols: col, entries, monthBase: base, monthAuto: LK.monthBase == null };
}


const APP_VERSION = '6 · one session, many sources (31 Dec)';
/* ================= Lock-in logging, crew and seasons ================= */
const PEOPLE = CFG.LOCKIN_PEOPLE || [
  { name: 'Linus', l: 'L', color: '#007aff' }, { name: 'Tobias', l: 'T', color: '#34c759' }, { name: 'Niklas', l: 'N', color: '#ff9500' },
  { name: 'Emil', l: 'E', color: '#af52de' }, { name: 'Sebastian', l: 'S', color: '#ff2d55' }, { name: 'Edvin', l: 'Ed', color: '#5ac8fa' },
  { name: 'Adam', l: 'A', color: '#30b0c7' }, { name: 'Arvid', l: 'Ar', color: '#34c759' }, { name: 'William', l: 'W', color: '#ff6b35' },
  { name: 'Joakim', l: 'J', color: '#64d2ff' }];
const ME = () => (LK.idx != null ? LK.idx : 0);
const lkTable = () => LK.table || (S.model && S.model.lockin && S.model.lockin.table && S.model.lockin.table !== 'demo' ? S.model.lockin.table : 'workouts');
// Lock-in seasons are 3-month blocks from June 2026. In plain language: Dec-Feb winter, Mar-May spring, Jun-Aug summer, Sep-Nov autumn.
function seasonOf(iso) { const y = +iso.slice(0, 4), mo = +iso.slice(5, 7); return Math.max(1, Math.floor(((y - 2026) * 12 + (mo - 6)) / 3) + 1); }
function seasonStart(n) { const t = 5 + 3 * (n - 1); return (2026 + Math.floor(t / 12)) + '-' + pad(t % 12 + 1) + '-01'; }
function seasonEnd(n) { return addDays(seasonStart(n + 1), -1); }
function seasonName(n) { const t = 5 + 3 * (n - 1), y = 2026 + Math.floor(t / 12), m0 = t % 12; return m0 === 11 ? 'Winter ' + y + '/' + String(y + 1).slice(2) : (m0 === 2 ? 'Spring ' : m0 === 5 ? 'Summer ' : 'Autumn ') + y; }
function lkKey(iso) { const base = LK.monthBase === 1 ? 1 : 0; return (+iso.slice(0, 4)) + '-' + (+iso.slice(5, 7) - (base === 1 ? 0 : 1)) + '-' + (+iso.slice(8, 10)); }
const rpeCol10 = v => (!v ? '#8a8f98' : v <= 3 ? '#34c759' : v <= 5 ? '#0a84ff' : v <= 7 ? '#ff9500' : '#ff3b30');
const catNames = { gym: 'Gym', run: 'Run', swim: 'Swim', spin: 'Spin', other: 'Other' }, runNames = { long: 'Slow long run', intervals: 'Intervals', speed: 'Speed' };
const catEmoji = { gym: '🏋️', run: '🏃', swim: '🏊', spin: '🚴', other: '⚡' };
const catText = c => { const b = String(c || 'other').split(':')[0], sub = String(c || '').split(':')[1]; return (catNames[b] || 'Other') + (sub && runNames[sub] ? ' · ' + runNames[sub] : ''); };
async function lkReq(path, method, body, prefer) {
  const h = { apikey: LK.key, 'Content-Type': 'application/json' };
  if (!LK.key.startsWith('sb_')) h.Authorization = 'Bearer ' + LK.key;
  if (prefer) h.Prefer = prefer;
  const r = await fetch(LK.url + '/rest/v1/' + path, { method, headers: h, body: body == null ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error('Lock-in ' + method.toLowerCase() + ' failed (' + r.status + ')');
  return r.status === 204 ? null : r.json().catch(() => null);
}
async function loadCrew() {
  if (!LK_ON) return { state: 'off' };
  const cur = seasonOf(todayISO());
  const rows = await lk(lkTable() + '?select=*&season=in.(' + Math.max(1, cur - 1) + ',' + cur + ')&limit=5000');
  return { state: 'ok', rows };
}
function crewRows(m) {
  const C = m && m.crew; if (!C || C.state !== 'ok') return [];
  if (C._p) return C._p;
  const base = m.lockin && m.lockin.monthBase != null ? m.lockin.monthBase : detectMonthBase(C.rows.map(r => r.day_key));
  C._p = C.rows.map(r => { const d = lkDate(r.day_key, base); return d ? { id: r.id, pi: r.person_index, date: d, rpe: r.rpe, cat: r.category || '', season: r.season || seasonOf(d) } : null; }).filter(Boolean);
  return C._p;
}
function crewStats(m, n) {
  const all = crewRows(m), rows = all.filter(r => r.season === n), today = todayISO();
  const start = seasonStart(n), end = seasonEnd(n), doneEnd = end < today ? end : addDays(today, -1);
  const P = PEOPLE.map((p, pi) => ({ ...p, pi, sessions: 0, rpeSum: 0, rpeN: 0, days: new Set(), last7: 0, solo: 0, skipped: 0 }));
  rows.forEach(r => { const p = P[r.pi]; if (!p) return; p.sessions++; if (isNum(r.rpe)) { p.rpeSum += r.rpe; p.rpeN++; } p.days.add(r.date); });
  const last7 = []; for (let k = 6; k >= 0; k--) last7.push(addDays(today, -k));
  const byDate = {}; all.forEach(r => { (byDate[r.date] = byDate[r.date] || new Set()).add(r.pi); });
  P.forEach(p => { p.last7 = last7.filter(d => byDate[d] && byDate[d].has(p.pi)).length; });
  for (let d = start; d <= doneEnd; d = addDays(d, 1)) {
    const who = byDate[d]; if (!who || !who.size) continue;
    P.forEach(p => { if (who.has(p.pi) && who.size === 1) p.solo++; if (!who.has(p.pi) && p.sessions > 0) p.skipped++; });
  }
  const ranked = P.slice().sort((a, b) => b.sessions - a.sessions);
  return { n, P, ranked, last7, byDate, rank: ranked.findIndex(p => p.pi === ME()) + 1, me: P[ME()] };
}
const avatar = (p, size) => '<span style="flex:0 0 ' + size + 'px;width:' + size + 'px;height:' + size + 'px;border-radius:50%;background:' + p.color + '26;color:' + p.color + ';display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:' + Math.round(size * 0.4) + 'px">' + esc(p.l) + '</span>';
function crewCard(i) {
  const m = S.model; if (!m.crew || m.crew.state === 'off') return '';
  if (m.crew.state !== 'ok') return '<div class="card why" style="--i:' + i + '"><h3>Crew</h3>Could not load the Lock-in crew data. ' + esc(m.crew.msg || '') + '</div>';
  const c = crewStats(m, seasonOf(todayISO())), top = c.ranked.slice(0, 3);
  return '<div class="card act tap" style="--i:' + i + '" data-open="crew" role="button"><div class="row"><div class="eyebrow">Crew · ' + seasonName(c.n) + '</div><span class="dim">Open ›</span></div><div class="row" style="margin-top:8px;align-items:baseline"><div class="big num">#' + c.rank + '<span class="muted" style="font-size:15px"> of ' + PEOPLE.length + '</span></div><div class="muted">' + c.me.sessions + ' sessions · ' + c.me.last7 + ' of last 7 days</div></div><div style="display:flex;gap:14px;margin-top:12px">' + top.map(p => '<div style="display:flex;align-items:center;gap:8px">' + avatar(p, 30) + '<div><div style="font-weight:700;font-size:13px">' + esc(p.name) + '</div><div class="dim">' + p.sessions + '</div></div></div>').join('') + '</div></div>';
}
function sheetCrew() {
  const m = S.model, cur = seasonOf(todayISO()), n = S.crewSeason || cur, c = crewStats(m, n), max = Math.max(1, c.ranked[0].sessions);
  const seg = [cur - 1, cur].filter(x => x >= 1).map(x => '<button data-act="crewseason" data-v="' + x + '" class="' + (x === n ? 'on' : '') + '">' + seasonName(x) + '</button>').join('');
  let h = '<div class="stack"><div class="seggrp">' + seg + '</div>';
  h += '<div class="card" style="--i:0"><h3>Sessions</h3>' + c.ranked.map((p, k) => '<div style="display:grid;grid-template-columns:22px 30px 1fr 34px;gap:10px;align-items:center;min-height:40px;' + (p.pi === ME() ? 'background:rgba(122,155,255,.12);border-radius:12px;margin:0 -8px;padding:0 8px' : '') + '"><span class="dim num">' + (k + 1) + '</span>' + avatar(p, 30) + '<div><div style="font-weight:700;font-size:13.5px">' + esc(p.name) + '</div><div style="height:5px;border-radius:3px;background:rgba(255,255,255,.08);margin-top:4px"><div style="height:5px;border-radius:3px;width:' + Math.round(p.sessions / max * 100) + '%;background:' + p.color + '"></div></div></div><b class="num" style="text-align:right">' + p.sessions + '</b></div>').join('') + '</div>';
  h += '<div class="card" style="--i:1"><h3>Last 7 days</h3><div style="display:grid;grid-template-columns:70px repeat(7,minmax(0,1fr));gap:4px;align-items:center;font-size:11px">' + '<span></span>' + c.last7.map(d => '<span class="dim" style="text-align:center">' + DN[dow(d)].slice(0, 2) + '</span>').join('') +
    c.ranked.map(p => '<span style="font-weight:600;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.name) + '</span>' + c.last7.map(d => '<span style="display:flex;justify-content:center"><i style="width:14px;height:14px;border-radius:50%;' + (c.byDate[d] && c.byDate[d].has(p.pi) ? 'background:' + p.color : 'border:1.5px solid rgba(255,255,255,.14)') + '"></i></span>').join('')).join('') + '</div></div>';
  const me = c.me, avgR = me.rpeN ? (me.rpeSum / me.rpeN).toFixed(1) : '–';
  h += '<div class="card" style="--i:2"><h3>You this season</h3><div class="stats3"><div><b>' + me.sessions + '</b><span>Sessions</span></div><div><b>' + avgR + '</b><span>Avg RPE</span></div><div><b>' + me.solo + '</b><span>Solo days</span></div></div><div class="muted" style="margin-top:10px">Skipped ' + me.skipped + ' days while someone else trained. Workouts you log in Pulse appear in the Lock-in app for your friends too.</div></div></div>';
  return { title: 'Crew', html: h };
}

/* ---------- logging a workout (written to Lock-in, gym details to Pulse) ---------- */
const LIFTS = {
  shoulders: ['Overhead press', 'Dumbbell shoulder press', 'Lateral raise', 'Rear delt fly', 'Face pull'],
  legs: ['Back squat', 'Deadlift', 'Front squat', 'Romanian deadlift', 'Leg press', 'Bulgarian split squat', 'Leg curl', 'Calf raise'],
  chest: ['Bench press', 'Incline bench press', 'Dumbbell bench press', 'Dips', 'Cable fly'],
  back: ['Deadlift', 'Weighted pull-up', 'Pull-up', 'Barbell row', 'Lat pulldown', 'Seated cable row'],
  arms: ['Barbell curl', 'Hammer curl', 'Triceps pushdown', 'Skull crusher', 'Close-grip bench press', 'Farmer carry', 'Dead hang'],
  abs: ['Hanging leg raise', 'Ab wheel', 'Cable crunch', 'Plank', 'Pallof press'],
};
const GROUPS = [['shoulders', 'Shoulders'], ['chest', 'Chest'], ['back', 'Back'], ['legs', 'Legs'], ['arms', 'Arms'], ['grip', 'Grip'], ['abs', 'Abs'], ['full', 'Full body']];
function newLog() { return { date: todayISO(), cat: null, sub: null, rpe: null, ex: [], group: null, note: '', st: [], q: '', sq: '' }; }
function myEntriesOn(m, date) { return crewRows(m).filter(r => r.pi === ME() && r.date === date); }
function syncLogFromDom() {
  const L = S.log; if (!L) return;
  L.ex.forEach((e, i) => e.sets.forEach((st, j) => {
    const kg = $('#lg-kg-' + i + '-' + j), rp = $('#lg-rp-' + i + '-' + j);
    if (kg) { const v = parseFloat(kg.value.replace(',', '.')); st.kg = isFinite(v) ? v : null; }
    if (rp) { const v = parseInt(rp.value, 10); st.reps = isFinite(v) ? v : null; }
  }));
  const c = $('#lg-custom'); if (c) L.custom = c.value;
}
function sheetLog() {
  if (!S.log) S.log = newLog();
  const L = S.log, m = S.model, has = myEntriesOn(m, L.date), yd = addDays(todayISO(), -1);
  let h = '<div class="stack"><div class="card" style="--i:0"><div class="flabel">Date</div><div style="display:flex;gap:8px;align-items:center"><div class="seggrp" style="flex:1"><button data-act="lgday" data-v="' + todayISO() + '" class="' + (L.date === todayISO() ? 'on' : '') + '">Today</button><button data-act="lgday" data-v="' + yd + '" class="' + (L.date === yd ? 'on' : '') + '">Yesterday</button></div><input class="inp" type="date" id="lg-date" value="' + L.date + '" style="width:150px"></div>';
  if (has.length) h += '<div class="flabel" style="margin-top:14px">Logged on ' + fmtDate(L.date) + '</div>' + has.map(r => '<div class="row" style="min-height:40px;border-bottom:1px solid rgba(255,255,255,.07)"><span>' + (catEmoji[r.cat.split(':')[0]] || '⚡') + ' ' + esc(catText(r.cat)) + (isNum(r.rpe) ? ' · <b style="color:' + rpeCol10(r.rpe) + '">RPE ' + r.rpe + '</b>' : '') + '</span><button class="ibtn" style="width:36px;height:36px" data-act="lgdel" data-id="' + r.id + '" aria-label="Delete">' + ICON.x + '</button></div>').join('');
  h += '</div><div class="card" style="--i:1"><div class="flabel">Category</div><div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px">' + ['gym', 'run', 'swim', 'spin', 'other'].map(c => '<button data-act="lgcat" data-v="' + c + '" class="logcat' + (L.cat === c ? ' on' : '') + '"><span style="font-size:20px">' + catEmoji[c] + '</span>' + catNames[c] + '</button>').join('') + '</div>';
  if (L.cat === 'run') h += '<div class="flabel" style="margin-top:14px">Run type (optional)</div><div class="seggrp">' + Object.keys(runNames).map(k => '<button data-act="lgsub" data-v="' + k + '" class="' + (L.sub === k ? 'on' : '') + '">' + runNames[k] + '</button>').join('') + '</div>';
  h += '<div class="flabel" style="margin-top:14px">RPE 1–10 (optional)</div><div style="display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(v => '<button data-act="lgrpe" data-v="' + v + '" class="rpeb" style="' + (L.rpe === v ? 'background:' + rpeCol10(v) + ';color:#fff;border-color:transparent' : '') + '">' + v + '</button>').join('') + '</div></div>';
  if (L.cat === 'gym') {
    const used = {}; (m.tlog || []).forEach(t => (t.exercises || []).forEach(e => { if (e.kind !== 'stretch') used[e.name] = (used[e.name] || 0) + 1; }));
    const pool = L.group ? LIB[L.group] : Object.keys(used).sort((x, y) => used[y] - used[x]).concat(ALLEX.filter(x => !used[x]));
    h += '<div class="card" style="--i:2"><div class="row"><div class="flabel" style="margin:0">Lift details (optional)</div><span class="dim">Feeds strength analysis</span></div>' +
      '<input class="inp" id="lg-search" placeholder="Search ' + ALLEX.length + ' exercises" autocomplete="off" value="' + esc(L.q || '') + '" style="margin-top:10px">' +
      '<div class="mchips" style="margin-top:8px"><button class="chip' + (!L.group ? ' on' : '') + '" data-act="lggroup" data-v="">All</button>' + GROUPS.map(g => '<button class="chip' + (L.group === g[0] ? ' on' : '') + '" data-act="lggroup" data-v="' + g[0] + '">' + g[1] + '</button>').join('') + '</div>' +
      '<div id="lg-exlist" class="exlist">' + pool.map(x => '<button data-name="' + esc(x) + '" data-act="lgex" data-g="' + (EXGROUP[x] || L.group || 'other') + '" data-v="' + esc(x) + '">' + esc(x) + (used[x] ? '<span class="dim"> · ' + used[x] + '×</span>' : '') + '</button>').join('') + '<div class="none" style="display:none;padding:8px"><button class="btn ghost" style="padding:10px" data-act="lgexcustom">Add the exercise you typed</button></div></div>';
    L.ex.forEach((e, i) => {
      h += '<div style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.08)"><div class="row"><b>' + esc(e.name) + '</b><button class="ibtn" style="width:36px;height:36px" data-act="lgdelex" data-i="' + i + '" aria-label="Remove exercise">' + ICON.x + '</button></div>' +
        e.sets.map((st, j) => '<div style="display:grid;grid-template-columns:26px 1fr 1fr 36px;gap:8px;align-items:end;margin-top:6px"><span class="dim num" style="padding-bottom:12px">' + (j + 1) + '</span><label class="flabel" style="margin:0">kg<input class="inp" id="lg-kg-' + i + '-' + j + '" inputmode="decimal" value="' + (isNum(st.kg) ? st.kg : '') + '" style="margin-top:4px"></label><label class="flabel" style="margin:0">Reps<input class="inp" id="lg-rp-' + i + '-' + j + '" inputmode="numeric" value="' + (isNum(st.reps) ? st.reps : '') + '" style="margin-top:4px"></label><button class="ibtn" style="width:36px;height:46px" data-act="lgdelset" data-i="' + i + '" data-j="' + j + '" aria-label="Remove set">−</button></div>').join('') +
        '<button class="btn ghost" style="margin-top:8px;padding:10px" data-act="lgaddset" data-i="' + i + '">+ Set (copies the last one)</button></div>';
    });
    h += '</div>';
  }
  if (L.cat) {
    const sug = suggestStretches(m, L);
    h += '<div class="card" style="--i:3"><div class="row"><div class="flabel" style="margin:0">Stretches (optional)</div><span class="dim">' + (L.st.length ? L.st.length + ' selected' : 'Suggested for you') + '</span></div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:10px">' + sug.concat(L.st.filter(x => !sug.includes(x))).map(x => '<button class="chip' + (L.st.includes(x) ? ' on' : '') + '" data-act="lgstretch" data-v="' + esc(x) + '">' + (L.st.includes(x) ? '✓ ' : '+ ') + esc(x) + '</button>').join('') + '</div>' +
      '<input class="inp" id="lg-ssearch" placeholder="Search all stretches" autocomplete="off" value="' + esc(L.sq || '') + '" style="margin-top:10px"><div id="lg-stlist" class="exlist" style="max-height:160px">' + STRETCHES.map(x => '<button data-name="' + esc(x[0]) + '" data-act="lgstretch" data-v="' + esc(x[0]) + '">' + (L.st.includes(x[0]) ? '✓ ' : '') + esc(x[0]) + '<span class="dim"> · ' + MUSCLES[x[1]] + '</span></button>').join('') + '<div class="none muted" style="display:none;padding:8px">No stretch matches.</div></div><div class="dim" style="margin-top:8px">Hold each about 30 seconds, twice per side. Suggestions follow this session and the muscles that need rest.</div></div>';
  }
  h += '<button class="btn" data-act="lgsave">Save workout</button><div class="dim" style="text-align:center">Saved to Lock-in as ' + esc(PEOPLE[ME()] ? PEOPLE[ME()].name : 'you') + ', so your friends see it too. Lift details stay private in Pulse.</div></div>';
  return { title: 'Log workout', html: h };
}
async function saveLog() {
  syncLogFromDom();
  const L = S.log, m = S.model; if (!L || !L.cat) { toast('Pick a category'); return; }
  const cat = L.cat === 'run' && L.sub ? 'run:' + L.sub : L.cat;
  const ex = L.ex.map(e => ({ group: e.group, name: e.name, sets: e.sets.filter(st => isNum(st.kg) || isNum(st.reps)) })).filter(e => e.sets.length).concat(L.st.map(n => ({ kind: 'stretch', group: 'mobility', name: n, sets: [] })));
  let id = Date.now(), warn = '', tlRow = null;
  if (S.source !== 'demo') {
    if (!LK_ON) { toast('Lock-in is not set up in config.js'); return; }
    try { const res = await lkReq(lkTable(), 'POST', { person_index: ME(), day_key: lkKey(L.date), rpe: L.rpe || null, category: cat, season: seasonOf(L.date) }, 'return=representation'); id = res && res[0] ? res[0].id : id; }
    catch (e) { toast(e.message); return; }
    try { const res = await restWrite('training_log', 'POST', [{ day: L.date, lockin_id: id, category: cat, rpe: L.rpe || null, exercises: ex }], 'return=representation'); if (res && res[0]) tlRow = res[0]; } catch (e) { warn = ex.length ? ' Lift details failed: ' + e.message : ''; }
  }
  if (m.crew && m.crew.state === 'ok') { m.crew.rows.push({ id, person_index: ME(), day_key: lkKey(L.date), rpe: L.rpe || null, category: cat, season: seasonOf(L.date) }); m.crew._p = null; }
  if (m.lockin && m.lockin.state === 'ok') m.lockin.entries.push({ id, at: new Date().toISOString(), date: L.date, cat: lkCat(cat), runType: L.sub || '', rpe: L.rpe || null });
  if (!warn) (m.tlog = m.tlog || []).push(tlRow || { day: L.date, lockin_id: id, category: cat, rpe: L.rpe || null, exercises: ex, created_at: new Date().toISOString() });
  if (S.source !== 'demo') store.set('model', m);
  S.log = null; closeSheet(); setModel(m, S.source); toast(warn ? 'Saved to Lock-in.' + warn : 'Workout saved');
}
async function deleteLog(id) {
  const m = S.model;
  if (S.source !== 'demo') {
    try { await lkReq(lkTable() + '?id=eq.' + id, 'DELETE', null, 'return=minimal'); } catch (e) { toast(e.message); return; }
    restWrite('training_log?lockin_id=eq.' + id, 'DELETE', null).catch(() => {});
  }
  if (m.crew && m.crew.rows) { m.crew.rows = m.crew.rows.filter(r => String(r.id) !== String(id)); m.crew._p = null; }
  if (m.lockin && m.lockin.entries) m.lockin.entries = m.lockin.entries.filter(e => String(e.id) !== String(id));
  if (m.tlog) m.tlog = m.tlog.filter(t => String(t.lockin_id) !== String(id));
  if (S.source !== 'demo') store.set('model', m);
  setModel(m, S.source); refreshSheet(); toast('Deleted');
}
function logAct(a, t) {
  const L = S.log || (S.log = newLog());
  syncLogFromDom();
  if (a === 'lgday') L.date = t.dataset.v;
  else if (a === 'lgcat') { L.cat = t.dataset.v; if (L.cat !== 'run') L.sub = null; }
  else if (a === 'lgsub') L.sub = L.sub === t.dataset.v ? null : t.dataset.v;
  else if (a === 'lgrpe') L.rpe = L.rpe === +t.dataset.v ? null : +t.dataset.v;
  else if (a === 'lggroup') { L.group = t.dataset.v ? (L.group === t.dataset.v ? null : t.dataset.v) : null; L.q = ''; }
  else if (a === 'lgstretch') { const n = t.dataset.v, k = L.st.indexOf(n); if (k >= 0) L.st.splice(k, 1); else L.st.push(n); }
  else if (a === 'lgex') { L.ex.push({ group: t.dataset.g, name: t.dataset.v, sets: [{ kg: null, reps: null }] }); L.q = ''; }
  else if (a === 'lgexcustom') { const n = (L.q || L.custom || '').trim(); if (n) { L.ex.push({ group: L.group || 'other', name: n.charAt(0).toUpperCase() + n.slice(1), sets: [{ kg: null, reps: null }] }); L.q = ''; L.custom = ''; } }
  else if (a === 'lgaddset') { const e = L.ex[+t.dataset.i]; const last = e.sets[e.sets.length - 1] || {}; e.sets.push({ kg: last.kg, reps: last.reps }); }
  else if (a === 'lgdelset') { const e = L.ex[+t.dataset.i]; e.sets.splice(+t.dataset.j, 1); if (!e.sets.length) L.ex.splice(+t.dataset.i, 1); }
  else if (a === 'lgdelex') L.ex.splice(+t.dataset.i, 1);
  else if (a === 'lgsave') { saveLog(); return; }
  else if (a === 'lgdel') { deleteLog(t.dataset.id); return; }
  refreshSheet();
}

/* ---------- strength targets from the lift log ---------- */
const TARGETS = CFG.LIFT_TARGETS || [{ name: 'Deadlift', kg: 250 }, { name: 'Bench press', kg: 120 }, { name: 'Overhead press', kg: 80 }, { name: 'Back squat', kg: null }];
const e1rm = (kg, reps) => (!isNum(kg) || !isNum(reps) || reps < 1 || reps > 12 ? null : reps === 1 ? kg : kg * (1 + reps / 30));
function bestLift(m, name, since) {
  let b = null;
  (m.tlog || []).filter(t => !since || t.day >= since).forEach(t => (t.exercises || []).filter(e => e.name === name).forEach(e => e.sets.forEach(st => { const v = e1rm(st.kg, st.reps); if (v && (!b || v > b.e1)) b = { e1: v, kg: st.kg, reps: st.reps, day: t.day }; })));
  return b;
}
function liftCard() {
  const m = S.model, since = addDays(todayISO(), -120), any = (m.tlog || []).filter(t => (t.exercises || []).length).length;
  let h = '<div class="card" style="--i:1.7"><h3>Winter targets · February records</h3>';
  if (!any) return h + '<div class="muted">Log a gym session with lift details (the + button, then Gym) and your estimated maxes appear here against your February targets.</div></div>';
  h += TARGETS.map(tg => { const b = bestLift(m, tg.name, since), pct = b && tg.kg ? clamp(b.e1 / tg.kg * 100, 2, 100) : 0;
    return '<div style="margin-top:10px"><div class="row"><b>' + esc(tg.name) + '</b><span class="num">' + (b ? Math.round(b.e1) + ' kg' : '–') + (tg.kg ? '<span class="dim"> / ' + tg.kg + '</span>' : '') + '</span></div>' + (tg.kg ? '<div class="bar" style="margin:6px 0 2px"><i style="width:' + pct + '%"></i></div>' : '') + '<div class="dim">' + (b ? 'From ' + b.kg + ' kg × ' + b.reps + ' on ' + fmtDate(b.day) + (tg.kg ? ' · ' + Math.max(0, Math.round(tg.kg - b.e1)) + ' kg to go' : '') : 'No sets logged yet') + '</div></div>'; }).join('');
  const recent = (m.tlog || []).filter(t => (t.exercises || []).some(e => e.kind !== 'stretch')).slice(-3).reverse();
  if (recent.length) h += '<div class="hr"></div><div class="flabel">Recent lift sessions</div>' + recent.map(t => '<div class="muted" style="margin-top:6px"><b style="color:var(--txt)">' + fmtDate(t.day) + '</b> · ' + t.exercises.filter(e => e.kind !== 'stretch').map(e => esc(e.name) + ' ' + e.sets.map(st => (isNum(st.kg) ? st.kg : '–') + '×' + (isNum(st.reps) ? st.reps : '–')).join(', ')).join(' · ') + '</div>').join('');
  return h + '<div class="dim" style="margin-top:10px">Estimated with the Epley formula from sets of 12 reps or fewer. A real max needs a test day.</div></div>';
}


/* ================= muscle readiness (green = rested, red = rest needed) ================= */
const MUSCLES = { shoulders: 'Shoulders', chest: 'Chest', upperback: 'Upper back', lowerback: 'Lower back', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms and grip', abs: 'Abs', glutes: 'Glutes', quads: 'Quads', hamstrings: 'Hamstrings', calves: 'Calves' };
const BIGM = { chest: 1, upperback: 1, lowerback: 1, glutes: 1, quads: 1, hamstrings: 1 };
const EXMAP = {
  'Overhead press': { shoulders: 1, triceps: .6, upperback: .3, abs: .2 }, 'Dumbbell shoulder press': { shoulders: 1, triceps: .5 }, 'Lateral raise': { shoulders: 1 }, 'Rear delt fly': { shoulders: .8, upperback: .5 }, 'Face pull': { shoulders: .6, upperback: .6 },
  'Back squat': { quads: 1, glutes: .8, lowerback: .4, hamstrings: .3, abs: .2 }, 'Deadlift': { hamstrings: 1, glutes: 1, lowerback: 1, quads: .4, upperback: .6, forearms: .6 }, 'Front squat': { quads: 1, glutes: .6, abs: .3, upperback: .3 },
  'Romanian deadlift': { hamstrings: 1, glutes: .8, lowerback: .7, forearms: .4 }, 'Leg press': { quads: 1, glutes: .6 }, 'Bulgarian split squat': { quads: 1, glutes: .8 }, 'Leg curl': { hamstrings: 1 }, 'Calf raise': { calves: 1 },
  'Bench press': { chest: 1, triceps: .6, shoulders: .5 }, 'Incline bench press': { chest: .9, shoulders: .7, triceps: .5 }, 'Dumbbell bench press': { chest: 1, triceps: .5, shoulders: .5 }, 'Dips': { chest: .8, triceps: .9, shoulders: .4 }, 'Cable fly': { chest: 1 },
  'Weighted pull-up': { upperback: 1, biceps: .6, forearms: .4 }, 'Pull-up': { upperback: 1, biceps: .6, forearms: .4 }, 'Barbell row': { upperback: 1, biceps: .5, lowerback: .4, forearms: .3 }, 'Lat pulldown': { upperback: 1, biceps: .5 }, 'Seated cable row': { upperback: 1, biceps: .5 },
  'Barbell curl': { biceps: 1, forearms: .4 }, 'Hammer curl': { biceps: .8, forearms: .7 }, 'Triceps pushdown': { triceps: 1 }, 'Skull crusher': { triceps: 1 }, 'Close-grip bench press': { triceps: 1, chest: .6, shoulders: .3 }, 'Farmer carry': { forearms: 1, upperback: .5, abs: .4 }, 'Dead hang': { forearms: 1, upperback: .3 },
  'Hanging leg raise': { abs: 1, forearms: .3 }, 'Ab wheel': { abs: 1 }, 'Cable crunch': { abs: 1 }, 'Plank': { abs: .8 }, 'Pallof press': { abs: .8 },
};
const GROUPMAP = { shoulders: { shoulders: 1, triceps: .3 }, legs: { quads: 1, glutes: .7, hamstrings: .6 }, chest: { chest: 1, triceps: .4 }, back: { upperback: 1, biceps: .4 }, arms: { biceps: .8, triceps: .8, forearms: .5 }, abs: { abs: 1 } };
function muscleState(m) {
  const now = Date.now(), out = {}, slow = S.ev && (S.ev.tier === 'ease' || S.ev.tier === 'recover') ? 1.25 : 1;
  Object.keys(MUSCLES).forEach(k => { out[k] = { f: 0, src: [] }; });
  const tau = k => (BIGM[k] ? 40 : 28) * slow;
  const add = (k, amt, when, label) => { const h = (now - when) / 36e5; if (!out[k] || h < -1 || h > 168) return; const v = amt * Math.exp(-Math.max(0, h) / tau(k)); out[k].f += v; out[k].src.push({ label, h: Math.max(0, h), v }); };
  (m.tlog || []).forEach(t => { const when = Date.parse(t.day + 'T18:00:00'), sr = isNum(t.rpe) ? t.rpe : 7.5; (t.exercises || []).filter(e => e.kind !== 'stretch').forEach(e => { const map = exMuscles(e), stim = e.sets.length * (0.5 + sr / 20); Object.keys(map).forEach(k => add(k, stim * map[k], when, e.name)); }); });
  m.acts.filter(a => /run/.test(a.type || '')).forEach(a => { const when = Date.parse(String(a.start).replace(' ', 'T')) || Date.parse(a.date + 'T12:00:00'), stim = (a.dur || 0) / 900 + (a.zones[3] + a.zones[4]) / 300; [['quads', .6], ['calves', .8], ['hamstrings', .5], ['glutes', .4]].forEach(x => add(x[0], stim * x[1], when, actLabel(a))); });
  Object.keys(out).forEach(k => { const o = out[k]; o.level = clamp((o.f - 1.5) / 4.5, 0, 1); o.hours = o.f > 1.5 ? Math.round(tau(k) * Math.log(o.f / 1.5)) : 0; });
  return out;
}
function levelRGB(l) { const g = [43, 212, 125], a = [255, 194, 75], r = [255, 77, 77], mix = (p, q, t) => p.map((v, i) => Math.round(v + (q[i] - v) * t)); return l <= 0.5 ? mix(g, a, l / 0.5) : mix(a, r, (l - 0.5) / 0.5); }
const levelWord = l => (l >= 0.66 ? 'Rest needed' : l >= 0.25 ? 'Recovering' : 'Rested');
const BODY3D = [ // x, y, z, radius x, y, z, muscle (null = neutral body)
  [0, 163, 0, 9, 11, 10, null], [0, 149, 0, 5.5, 7, 5.5, null], [0, 144, -2, 13, 5, 6, 'upperback'], [0, 122, 0, 15, 22, 9.5, null],
  [8.5, 130, 5.5, 9, 7, 4.5, 'chest'], [-8.5, 130, 5.5, 9, 7, 4.5, 'chest'], [0, 110, 6, 8.5, 13, 4.2, 'abs'],
  [9.5, 124, -5, 9.5, 14, 4.5, 'upperback'], [-9.5, 124, -5, 9.5, 14, 4.5, 'upperback'], [0, 104, -6, 8.5, 8, 3.8, 'lowerback'],
  [0, 95, 0, 14, 9, 9, null], [6.5, 91, -5.5, 7.5, 8.5, 6, 'glutes'], [-6.5, 91, -5.5, 7.5, 8.5, 6, 'glutes'],
  [18.5, 138, 0, 6.5, 7, 6.5, 'shoulders'], [-18.5, 138, 0, 6.5, 7, 6.5, 'shoulders'],
  [21, 121, 2, 4.3, 9.5, 4.3, 'biceps'], [-21, 121, 2, 4.3, 9.5, 4.3, 'biceps'], [21, 121, -2, 4.5, 10, 4.5, 'triceps'], [-21, 121, -2, 4.5, 10, 4.5, 'triceps'],
  [21.5, 109, 0, 3.6, 3.6, 3.6, null], [-21.5, 109, 0, 3.6, 3.6, 3.6, null], [22.5, 98, 1, 3.6, 10, 3.6, 'forearms'], [-22.5, 98, 1, 3.6, 10, 3.6, 'forearms'],
  [23, 84, 1.5, 2.8, 5, 2.2, null], [-23, 84, 1.5, 2.8, 5, 2.2, null],
  [8, 70, 2.5, 6.6, 16, 5.8, 'quads'], [-8, 70, 2.5, 6.6, 16, 5.8, 'quads'], [8, 70, -2.5, 6.2, 15.5, 5.4, 'hamstrings'], [-8, 70, -2.5, 6.2, 15.5, 5.4, 'hamstrings'],
  [8, 53, 0.5, 4.6, 4.6, 4.6, null], [-8, 53, 0.5, 4.6, 4.6, 4.6, null], [8, 40, -1.8, 4.6, 10.5, 4.8, 'calves'], [-8, 40, -1.8, 4.6, 10.5, 4.8, 'calves'],
  [8, 40, 1.8, 3.4, 11, 3.4, null], [-8, 40, 1.8, 3.4, 11, 3.4, null], [8, 26, 3, 3.4, 2.4, 7, null], [-8, 26, 3, 3.4, 2.4, 7, null]];
// Sculpted body: a WebGL shader blends about 35 shapes into one smooth surface (bones, muscle bellies,
// six-pack, quads and calves), with soft shadows in the creases so each muscle stands out. Falls back to
// the simpler drawing if the phone has no WebGL.
const MUS_IDS = [null, 'shoulders', 'chest', 'upperback', 'lowerback', 'biceps', 'triceps', 'forearms', 'abs', 'glutes', 'quads', 'hamstrings', 'calves'];
const BODY_VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}';
const BODY_FS = `precision highp float;
uniform vec2 uRes;uniform mat3 uRot;uniform vec3 uL;uniform vec3 uV;uniform vec3 uCol[13];uniform float uSel;uniform float uMode;uniform float uS;uniform float uYc;
float gMd;float gId;
float sdE(vec3 p,vec3 c,vec3 r){vec3 q=(p-c)/r;float k0=length(q);float k1=length(q/r);return k0*(k0-1.0)/max(k1,1e-4);}
float sdRC(vec3 p,vec3 a,vec3 b,float r1,float r2){vec3 ba=b-a;float l2=dot(ba,ba);float rr=r1-r2;float a2=l2-rr*rr;float il2=1.0/l2;vec3 pa=p-a;float y=dot(pa,ba);float z=y-l2;vec3 xv=pa*l2-ba*y;float x2=dot(xv,xv);float y2=y*y*l2;float z2=z*z*l2;float k=sign(rr)*rr*rr*x2;if(sign(z)*a2*z2>k)return sqrt(x2+z2)*il2-r2;if(sign(y)*a2*y2<k)return sqrt(x2+y2)*il2-r1;return(sqrt(x2*a2*il2)+y*rr)*il2-r1;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.0)/k;return min(a,b)-h*h*k*0.25;}
float sdBox(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.0))+min(max(q.x,max(q.y,q.z)),0.0);}
void mus(float d,float id){if(d<gMd){gMd=d;gId=id;}}
float torso(vec3 q){
 float d=sdE(q,vec3(0.0,128.5,0.0),vec3(15.0,16.5,8.6));
 d=smin(d,sdE(q,vec3(11.0,139.5,-0.5),vec3(11.0,6.4,6.6)),4.5);
 d=smin(d,sdE(q,vec3(0.0,108.5,0.0),vec3(11.0,10.5,7.3)),6.0);
 d=smin(d,sdE(q,vec3(0.0,95.0,0.0),vec3(11.0,8.5,8.2)),5.0);
 d=smin(d,sdRC(q,vec3(0.0,145.0,-0.5),vec3(0.0,156.0,0.5),6.4,5.4),4.0);
 d=smin(d,sdE(q,vec3(0.0,166.0,0.3),vec3(8.6,10.4,9.8)),3.0);
 d=smin(d,sdE(q,vec3(0.0,158.5,2.5),vec3(6.0,4.8,6.0)),3.0);
 float m;
 m=sdE(q,vec3(7.6,134.0,6.2),vec3(8.6,5.0,2.7));mus(m,2.0);d=smin(d,m,2.6);
 m=sdE(q,vec3(3.2,121.5,7.0),vec3(3.0,3.2,1.15));mus(m,8.0);d=smin(d,m,1.7);
 m=sdE(q,vec3(3.2,114.5,7.0),vec3(3.0,3.2,1.15));mus(m,8.0);d=smin(d,m,1.7);
 m=sdE(q,vec3(3.1,107.5,6.7),vec3(2.9,3.1,1.15));mus(m,8.0);d=smin(d,m,1.7);
 m=sdE(q,vec3(0.0,100.5,6.2),vec3(4.6,4.0,1.6));mus(m,8.0);d=smin(d,m,2.0);
 m=sdE(q,vec3(9.8,106.0,2.2),vec3(2.6,9.0,4.6));mus(m,8.0);d=smin(d,m,3.0);
 m=sdE(q,vec3(10.6,126.0,-4.2),vec3(5.0,12.0,3.6));mus(m,3.0);d=smin(d,m,2.6);
 m=sdE(q,vec3(6.5,147.5,-2.0),vec3(7.5,3.8,4.6));mus(m,3.0);d=smin(d,m,2.5);
 m=sdE(q,vec3(0.0,137.0,-7.0),vec3(6.5,8.0,2.6));mus(m,3.0);d=smin(d,m,2.0);
 m=sdE(q,vec3(3.4,107.0,-6.6),vec3(2.8,8.5,2.6));mus(m,4.0);d=smin(d,m,1.6);
 m=sdE(q,vec3(5.6,90.0,-5.6),vec3(6.2,7.4,5.2));mus(m,9.0);d=smin(d,m,2.4);
 return d;}
float arms(vec3 q){
 float d=sdRC(q,vec3(18.0,141.5,0.0),vec3(47.0,141.0,0.0),4.9,3.5);
 d=smin(d,sdRC(q,vec3(47.0,141.0,0.0),vec3(71.0,141.0,0.3),3.9,2.4),2.0);
 d=smin(d,sdE(q,vec3(77.5,140.6,0.4),vec3(6.0,1.9,3.8)),1.5);
 float m;
 m=sdE(q,vec3(21.0,142.2,0.0),vec3(6.4,5.8,6.0));mus(m,1.0);d=smin(d,m,3.0);
 m=sdE(q,vec3(33.0,141.8,2.6),vec3(8.5,3.4,3.0));mus(m,5.0);d=smin(d,m,1.6);
 m=sdE(q,vec3(31.5,141.4,-2.5),vec3(9.5,3.6,3.2));mus(m,6.0);d=smin(d,m,1.6);
 m=sdE(q,vec3(53.0,141.6,0.4),vec3(7.0,3.5,3.5));mus(m,7.0);d=smin(d,m,1.8);
 return d;}
float legs(vec3 q){
 float d=sdRC(q,vec3(7.6,90.0,0.0),vec3(8.3,52.0,0.6),7.6,4.6);
 d=smin(d,sdRC(q,vec3(8.3,52.0,0.6),vec3(8.6,7.5,-0.5),4.9,2.8),2.0);d=smin(d,sdE(q,vec3(8.4,52.5,3.6),vec3(2.7,2.8,2.0)),1.6);
 d=smin(d,sdE(q,vec3(8.8,2.9,4.4),vec3(3.9,2.8,9.6)),2.5);
 float m;
 m=sdE(q,vec3(8.4,72.0,4.1),vec3(3.6,15.0,2.7));mus(m,10.0);d=smin(d,m,2.6);
 m=sdE(q,vec3(11.8,70.0,1.0),vec3(3.0,14.0,4.3));mus(m,10.0);d=smin(d,m,2.6);
 m=sdE(q,vec3(5.4,58.5,2.4),vec3(3.4,6.4,3.0));mus(m,10.0);d=smin(d,m,2.2);
 m=sdE(q,vec3(8.5,72.0,-3.0),vec3(5.0,14.5,3.4));mus(m,11.0);d=smin(d,m,2.0);
 d=smin(d,sdE(q,vec3(4.6,80.0,0.0),vec3(3.4,10.0,4.6)),2.5);
 m=sdE(q,vec3(6.5,40.0,-2.0),vec3(3.3,8.8,3.6));mus(m,12.0);d=smin(d,m,1.8);
 m=sdE(q,vec3(10.7,41.5,-1.4),vec3(3.1,8.2,3.3));mus(m,12.0);d=smin(d,m,1.8);
 return d;}
float map(vec3 p){
 vec3 q=vec3(abs(p.x),p.y,p.z);gMd=1e5;gId=0.0;
 float bt=sdBox(q-vec3(10.0,127.0,0.0),vec3(26.0,52.0,12.0));
 float ba=sdBox(q-vec3(50.0,141.0,0.0),vec3(34.0,9.0,8.0));
 float bl=sdBox(q-vec3(9.0,49.0,1.0),vec3(9.5,50.0,13.0));
 float d=bt<3.0?torso(q):1e5;
 if(ba<3.0){float a=arms(q);d=d>9e4?a:smin(d,a,3.0);}
 if(bl<3.0){float l=legs(q);d=d>9e4?l:smin(d,l,4.0);}
 if(bt>=3.0)d=min(d,bt);if(ba>=3.0)d=min(d,ba);if(bl>=3.0)d=min(d,bl);
 return d;}
void main(){
 vec2 fc=gl_FragCoord.xy;
 vec3 ro=uRot*vec3((fc.x-0.5*uRes.x)/uS,(fc.y-0.5*uRes.y)/uS,220.0)+vec3(0.0,uYc,0.0);
 vec3 rd=uRot*vec3(0.0,0.0,-1.0);
 vec3 r2=rd;if(abs(r2.x)<1e-5)r2.x=1e-5;if(abs(r2.y)<1e-5)r2.y=1e-5;if(abs(r2.z)<1e-5)r2.z=1e-5;
 vec3 inv=1.0/r2;vec3 bc=vec3(0.0,90.0,0.0);vec3 bh=vec3(86.0,91.0,15.0);
 vec3 t0=(bc-bh-ro)*inv;vec3 t1=(bc+bh-ro)*inv;vec3 tn3=min(t0,t1);vec3 tf3=max(t0,t1);
 float tn=max(max(tn3.x,tn3.y),tn3.z);float tf=min(min(tf3.x,tf3.y),tf3.z);
 if(tf<max(tn,0.0)){gl_FragColor=vec4(0.0);return;}
 float t=max(tn,0.0);bool hit=false;
 for(int i=0;i<110;i++){vec3 p=ro+rd*t;float d=map(p);if(d<0.015){hit=true;break;}t+=d;if(t>tf)break;}
 if(!hit){gl_FragColor=vec4(0.0);return;}
 vec3 p=ro+rd*t;map(p);float id=gMd<2.2?gId:0.0;float w=smoothstep(2.2,-0.2,gMd);
 if(uMode>0.5){gl_FragColor=vec4(id/255.0,0.0,0.0,1.0);return;}
 vec2 e=vec2(0.04,-0.04);
 vec3 g=e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx);vec3 n=length(g)>1e-6?normalize(g):-rd;
 float ao=0.0;float sc=1.0;for(int k=1;k<=5;k++){float h=0.55*float(k);ao+=(h-map(p+n*h))*sc;sc*=0.62;}ao=clamp(1.0-0.24*ao,0.35,1.0);
 vec3 grey=vec3(0.40,0.43,0.50);vec3 mc=grey;for(int i=1;i<13;i++){if(float(i)==id)mc=uCol[i];}
 if(id>0.5&&abs(id-uSel)<0.5)mc=mix(mc,vec3(1.0),0.35);vec3 base=mix(grey,mc,w*0.9);
 float dif=max(dot(n,uL),0.0);float spec=pow(max(dot(n,normalize(uL+uV)),0.0),36.0);float rim=pow(1.0-max(dot(n,uV),0.0),3.0);float fill=0.5+0.5*dot(n,vec3(0.0,1.0,0.0));
 vec3 col=base*(0.12+0.82*dif+0.18*fill)*ao+vec3(1.0)*spec*0.30*ao+base*rim*0.45;
 gl_FragColor=vec4(pow(col,vec3(0.95)),1.0);}`;
let BODYGL = null;
function bodyInfo(cv, st, sel) {
  const el = cv.parentNode && cv.parentNode.querySelector('.mm-info'); if (!el) return;
  if (!sel) { el.innerHTML = 'Tap a muscle to see what loaded it and when it is ready.'; return; }
  const o = st[sel], srcs = o.src.slice().sort((a, b) => b.v - a.v).slice(0, 3);
  el.innerHTML = '<b style="color:rgb(' + levelRGB(o.level).join(',') + ')">' + MUSCLES[sel] + ' · ' + levelWord(o.level) + '</b><br>' + (o.hours ? 'Ready in about ' + o.hours + ' h. ' : 'Ready to train. ') + (srcs.length ? 'Loaded by ' + srcs.map(x => esc(x.label) + ' ' + Math.round(x.h) + ' h ago').join(', ') + '.' : 'No recent load logged.');
}
function initBody3D(cv) {
  let ok = false; try { ok = initBodyGL(cv); } catch (e) { ok = false; }
  if (!ok) { const c2 = cv.cloneNode(true); cv.replaceWith(c2); initBody3DCPU(c2); }
}
function initBodyGL(cv) {
  const st = muscleState(S.model), dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth || 320, H = cv.clientHeight || 380, RS = dpr * 0.85;
  cv.width = Math.round(W * RS); cv.height = Math.round(H * RS);
  const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false });
  if (!gl) return false;
  if (BODYGL && BODYGL !== gl) { const ext = BODYGL.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
  BODYGL = gl;
  const sh = (type, src) => { const s2 = gl.createShader(type); gl.shaderSource(s2, src); gl.compileShader(s2); return gl.getShaderParameter(s2, gl.COMPILE_STATUS) ? s2 : null; };
  const vs = sh(gl.VERTEX_SHADER, BODY_VS), fs = sh(gl.FRAGMENT_SHADER, BODY_FS); if (!vs || !fs) return false;
  const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false;
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = n => gl.getUniformLocation(pr, n), cw = cv.width, ch = cv.height, s = Math.min(cw * 0.96 / 172, ch * 0.92 / 180);
  const cols = []; MUS_IDS.forEach(k => { const c = k ? levelRGB(st[k].level) : [77, 84, 102]; cols.push(c[0] / 255, c[1] / 255, c[2] / 255); });
  gl.uniform3fv(U('uCol'), new Float32Array(cols)); gl.uniform2f(U('uRes'), cw, ch); gl.uniform1f(U('uS'), s); gl.uniform1f(U('uYc'), 90);
  gl.viewport(0, 0, cw, ch);
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let yaw = 0.35, pitch = 0.04, sel = null, auto = !reduced, t0 = performance.now(), down = null, moved = 0, queued = false;
  function draw(mode) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const R = [cy, 0, sy, sp * sy, cp, -sp * cy, -cp * sy, sp, cp * cy]; // body to view, row by row
    gl.uniformMatrix3fv(U('uRot'), false, new Float32Array(R)); // the same numbers read column by column are view to body
    const Lv = [-0.45, 0.62, 0.64], ln = Math.hypot(...Lv), lv = Lv.map(v => v / ln), tb = v => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
    const L = tb(lv), V = tb([0, 0, 1]);
    gl.uniform3f(U('uL'), L[0], L[1], L[2]); gl.uniform3f(U('uV'), V[0], V[1], V[2]);
    gl.uniform1f(U('uSel'), sel ? MUS_IDS.indexOf(sel) : -1); gl.uniform1f(U('uMode'), mode || 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const frameDraw = () => { queued = false; draw(0); };
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(frameDraw); } };
  cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; moved = 0; auto = false; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (!down) return; const dx = e.clientX - down[0], dy = e.clientY - down[1]; moved += Math.abs(dx) + Math.abs(dy); yaw += dx * 0.012; pitch = clamp(pitch + dy * 0.006, -0.45, 0.45); down = [e.clientX, e.clientY]; ask(); });
  cv.addEventListener('pointerup', e => {
    if (down && moved < 6) {
      const rc = cv.getBoundingClientRect(), px = Math.floor((e.clientX - rc.left) / rc.width * cw), py = Math.floor((1 - (e.clientY - rc.top) / rc.height) * ch), out = new Uint8Array(4);
      draw(1); gl.readPixels(clamp(px, 0, cw - 1), clamp(py, 0, ch - 1), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
      const mus = out[3] > 0 ? MUS_IDS[out[0]] || null : null; sel = mus && mus !== sel ? mus : null; bodyInfo(cv, st, sel); draw(0);
    }
    down = null;
  });
  function frame(t) { if (!cv.isConnected || !auto) return; yaw += 0.01; if (t - t0 > 16000) auto = false; draw(0); requestAnimationFrame(frame); }
  draw(0); bodyInfo(cv, st, sel); if (auto) requestAnimationFrame(frame);
  return true;
}

// Fallback renderer without WebGL: every pixel finds the nearest ellipsoid.
function initBody3DCPU(cv) {
  const st = muscleState(S.model), dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth || 320, H = cv.clientHeight || 360;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); const ctx = cv.getContext('2d');
  const RS = 0.75, w = Math.max(80, Math.round(W * dpr * RS)), h = Math.max(80, Math.round(H * dpr * RS));
  const off = document.createElement('canvas'); off.width = w; off.height = h; const octx = off.getContext('2d'), img = octx.createImageData(w, h), px = img.data;
  const zb = new Float32Array(w * h), ib = new Int16Array(w * h), kpx = 0.9 * h / 162, reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const cols = BODY3D.map(p => (p[6] ? levelRGB(st[p[6]].level) : [52, 61, 86]));
  let yaw = 0.5, pitch = 0.05, sel = null, auto = !reduced, t0 = performance.now(), down = null, moved = 0, queued = false;
  function render() {
    queued = false;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // body -> view: rotate about the vertical axis (yaw), then tilt (pitch)
    const toView = (x, y, z) => { const x1 = x * cy + z * sy, z1 = -x * sy + z * cy; return [x1, y * cp - z1 * sp, y * sp + z1 * cp]; };
    const toBody = (x, y, z) => { const y1 = y * cp + z * sp, z1 = -y * sp + z * cp; return [x * cy - z1 * sy, y1, x * sy + z1 * cy]; };
    const d = toBody(0, 0, -1), Lv = [-0.42, 0.58, 0.7], Ll = Math.hypot(...Lv), L = toBody(Lv[0] / Ll, Lv[1] / Ll, Lv[2] / Ll), V = toBody(0, 0, 1);
    const Hh = [L[0] + V[0], L[1] + V[1], L[2] + V[2]], Hl = Math.hypot(...Hh); Hh[0] /= Hl; Hh[1] /= Hl; Hh[2] /= Hl;
    zb.fill(-1e9); ib.fill(-1); px.fill(0);
    BODY3D.forEach((e, ei) => {
      const c = [e[0], e[1] - 95, e[2]], r = [e[3], e[4], e[5]], vc = toView(c[0], c[1], c[2]), rb = Math.max(r[0], r[1], r[2]) * kpx + 1;
      const sx = w / 2 + vc[0] * kpx, syy = h / 2 - vc[1] * kpx, i0 = Math.max(0, Math.floor(sx - rb)), i1 = Math.min(w - 1, Math.ceil(sx + rb)), j0 = Math.max(0, Math.floor(syy - rb)), j1 = Math.min(h - 1, Math.ceil(syy + rb));
      const base = cols[ei], boost = e[6] && e[6] === sel ? 1.22 : 1;
      const dd0 = d[0] / r[0], dd1 = d[1] / r[1], dd2 = d[2] / r[2], a = dd0 * dd0 + dd1 * dd1 + dd2 * dd2;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const X = (i + 0.5 - w / 2) / kpx, Y = (h / 2 - j - 0.5) / kpx, o = toBody(X, Y, 400);
        const q0 = (o[0] - c[0]) / r[0], q1 = (o[1] - c[1]) / r[1], q2 = (o[2] - c[2]) / r[2];
        const b = 2 * (q0 * dd0 + q1 * dd1 + q2 * dd2), cc = q0 * q0 + q1 * q1 + q2 * q2 - 1, disc = b * b - 4 * a * cc; if (disc < 0) continue;
        const t = (-b - Math.sqrt(disc)) / (2 * a), z = 400 - t, p = j * w + i; if (z <= zb[p]) continue;
        zb[p] = z; ib[p] = ei;
        const hx = o[0] + t * d[0] - c[0], hy = o[1] + t * d[1] - c[1], hz = o[2] + t * d[2] - c[2];
        let nx = hx / (r[0] * r[0]), ny = hy / (r[1] * r[1]), nz = hz / (r[2] * r[2]); const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        const dif = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]), spec = Math.pow(Math.max(0, nx * Hh[0] + ny * Hh[1] + nz * Hh[2]), 28), rim = Math.pow(1 - Math.max(0, nx * V[0] + ny * V[1] + nz * V[2]), 2.6);
        const k4 = p * 4, sh = (0.26 + 0.74 * dif) * boost;
        px[k4] = Math.min(255, base[0] * sh + 255 * spec * 0.32 + base[0] * rim * 0.35); px[k4 + 1] = Math.min(255, base[1] * sh + 255 * spec * 0.32 + base[1] * rim * 0.35); px[k4 + 2] = Math.min(255, base[2] * sh + 255 * spec * 0.32 + base[2] * rim * 0.35); px[k4 + 3] = 255;
      }
    });
    octx.putImageData(img, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    const g = ctx.createRadialGradient(cv.width / 2, cv.height * 0.93, 4, cv.width / 2, cv.height * 0.93, cv.width * 0.22); g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cv.width / 2, cv.height * 0.93, cv.width * 0.22, cv.height * 0.03, 0, 0, Math.PI * 2); ctx.fill();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(off, 0, 0, cv.width, cv.height);
  }
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };
  function info() { const el = cv.parentNode && cv.parentNode.querySelector('.mm-info'); if (!el) return; if (!sel) { el.innerHTML = 'Tap a muscle to see what loaded it and when it is ready.'; return; } const o = st[sel], srcs = o.src.slice().sort((a, b) => b.v - a.v).slice(0, 3); el.innerHTML = '<b style="color:rgb(' + levelRGB(o.level).join(',') + ')">' + MUSCLES[sel] + ' · ' + levelWord(o.level) + '</b><br>' + (o.hours ? 'Ready in about ' + o.hours + ' h. ' : 'Ready to train. ') + (srcs.length ? 'Loaded by ' + srcs.map(x => esc(x.label) + ' ' + Math.round(x.h) + ' h ago').join(', ') + '.' : 'No recent load logged.'); }
  cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; moved = 0; auto = false; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (!down) return; const dx = e.clientX - down[0], dy = e.clientY - down[1]; moved += Math.abs(dx) + Math.abs(dy); yaw += dx * 0.012; pitch = clamp(pitch + dy * 0.006, -0.45, 0.45); down = [e.clientX, e.clientY]; ask(); });
  cv.addEventListener('pointerup', e => {
    if (down && moved < 6) { const rc = cv.getBoundingClientRect(), i = Math.floor((e.clientX - rc.left) / rc.width * w), j = Math.floor((e.clientY - rc.top) / rc.height * h), ei = i >= 0 && j >= 0 && i < w && j < h ? ib[j * w + i] : -1, mus = ei >= 0 ? BODY3D[ei][6] : null; sel = mus && mus !== sel ? mus : null; info(); ask(); }
    down = null;
  });
  function frame(t) { if (!cv.isConnected || !auto) return; yaw += 0.01; if (t - t0 > 16000) auto = false; render(); requestAnimationFrame(frame); }
  render(); info(); if (auto) requestAnimationFrame(frame);
}
function muscleCard() {
  const m = S.model, st = muscleState(m), keys = Object.keys(MUSCLES);
  const groups = [['Push', ['chest', 'shoulders', 'triceps']], ['Pull', ['upperback', 'biceps', 'forearms']], ['Legs', ['quads', 'hamstrings', 'glutes', 'calves']], ['Core', ['abs', 'lowerback']]].map(g => ({ n: g[0], l: avg(g[1].map(x => st[x].level)) })).sort((a, b) => a.l - b.l);
  const need = keys.filter(x => st[x].level >= 0.66).sort((a, b) => st[b].level - st[a].level), rec = keys.filter(x => st[x].level >= 0.25 && st[x].level < 0.66);
  const best = groups[0].l < 0.15 && groups[groups.length - 1].l < 0.15 ? 'Anything: every muscle group is rested' : groups[0].n + ' (most recovered)';
  const chip = x => '<span class="chip" style="padding:5px 10px"><i class="dot" style="background:rgb(' + levelRGB(st[x].level).join(',') + ')"></i>' + MUSCLES[x] + (st[x].hours ? ' · ' + st[x].hours + ' h' : '') + '</span>';
  return '<div class="card" style="--i:1.65"><div class="row"><h3 style="margin:0">Muscle readiness</h3><span class="dim">Drag to rotate, tap a muscle</span></div><div style="position:relative"><canvas data-body3d role="img" aria-label="Rotatable body showing muscle readiness: green rested, red rest needed" style="width:100%;height:390px;display:block;touch-action:none;margin-top:6px"></canvas><div class="mm-info muted" style="min-height:40px;margin-top:6px"></div></div>' +
    '<div class="legend"><span><i style="background:rgb(43,212,125)"></i>Rested</span><span><i style="background:rgb(255,194,75)"></i>Recovering</span><span><i style="background:rgb(255,77,77)"></i>Rest needed</span></div>' +
    '<div class="ins"><span>🎯</span><div>Best to train today: <b style="color:var(--txt)">' + best + '</b></div></div>' +
    (function () { const sugg = suggestStretches(m, null).slice(0, 4), wk = (m.tlog || []).filter(t => t.day >= weekStart(todayISO()) && (t.exercises || []).some(e => e.kind === 'stretch')).length; return '<div class="ins"><span>🧘</span><div>Stretches today: ' + sugg.map(esc).join(', ') + '. Stretching logged on ' + wk + ' day' + (wk === 1 ? '' : 's') + ' this week.</div></div>'; })() +
    (need.length ? '<div class="flabel" style="margin-top:10px">Rest needed</div><div class="chips" style="justify-content:flex-start">' + need.map(chip).join('') + '</div>' : '') +
    (rec.length ? '<div class="flabel" style="margin-top:10px">Recovering</div><div class="chips" style="justify-content:flex-start">' + rec.map(chip).join('') + '</div>' : '') +
    '<div class="dim" style="margin-top:10px">Estimated from your lift log (sets, RPE and which muscles each exercise uses) and your runs. Recovery takes about 40 h for big muscles and 28 h for small ones, longer when your verdict says ease off. Sessions logged without lift details do not count here.</div></div>';
}

/* ---------- lift progress ---------- */
function liftSessions(m, name) { const out = []; (m.tlog || []).forEach(t => (t.exercises || []).filter(e => e.name === name).forEach(e => { const b = Math.max(...e.sets.map(st => e1rm(st.kg, st.reps) || 0)); if (b > 0) out.push({ day: t.day, e1: b }); })); return out.sort((a, b) => (a.day < b.day ? -1 : 1)); }
function liftProgressCard() {
  const m = S.model; if (!(m.tlog || []).some(t => (t.exercises || []).length)) return '';
  const names = Array.from(new Set((m.tlog || []).flatMap(t => (t.exercises || []).filter(e => e.kind !== 'stretch').map(e => e.name)))).map(n => ({ n, s: liftSessions(m, n) })).filter(x => x.s.length).sort((a, b) => (b.s[b.s.length - 1].day > a.s[a.s.length - 1].day ? 1 : -1)).slice(0, 6);
  const ws = weekStart(todayISO()), sets = {}; Object.keys(MUSCLES).forEach(k => { sets[k] = 0; });
  (m.tlog || []).filter(t => t.day >= ws).forEach(t => (t.exercises || []).filter(e => e.kind !== 'stretch').forEach(e => { const map = exMuscles(e); Object.keys(map).forEach(k => { if (map[k] >= 0.8) sets[k] += e.sets.length; }); }));
  let h = '<div class="card" style="--i:1.66"><h3>Lift progress</h3>' + names.map(x => { const last = x.s[x.s.length - 1], pr = x.s.length > 1 && last.e1 >= Math.max(...x.s.map(y => y.e1)); return '<div class="row" style="min-height:44px;border-bottom:1px solid rgba(255,255,255,.06)"><div><b>' + esc(x.n) + '</b>' + (pr ? ' <span class="delta up" style="margin:0 0 0 6px">PR</span>' : '') + '<div class="dim">' + x.s.length + ' sessions · last ' + fmtDate(last.day) + '</div></div><div style="display:flex;align-items:center;gap:10px"><div style="width:90px">' + spark(x.s.slice(-10).map(y => y.e1), { color: '#7a9bff' }) + '</div><b class="num">' + Math.round(last.e1) + '</b></div></div>'; }).join('');
  const shown = Object.keys(MUSCLES).filter(k => sets[k] > 0);
  h += '<div class="flabel" style="margin-top:14px">Hard sets this week (main muscle only)</div>' + (shown.length ? shown.map(k => '<div style="margin-top:6px"><div class="row"><span style="font-size:13px">' + MUSCLES[k] + '</span><span class="dim">' + sets[k] + ' of 10–20</span></div><div class="bar" style="margin:4px 0 0"><i style="width:' + clamp(sets[k] / 20 * 100, 3, 100) + '%;' + (sets[k] < 10 ? 'background:#5a6890;box-shadow:none' : '') + '"></i></div></div>').join('') : '<div class="dim">No lift details logged this week yet.</div>');
  return h + '<div class="dim" style="margin-top:10px">Numbers are estimated maxes (Epley). 10 to 20 hard sets per muscle per week is a common range for muscle growth.</div></div>';
}

/* ---------- capabilities: six scores from your logs or direct tests ---------- */
const scaleLin = (v, pts) => { if (!isNum(v)) return null; const p = pts.slice().sort((a, b) => a[0] - b[0]); if (v <= p[0][0]) return p[0][1]; if (v >= p[p.length - 1][0]) return p[p.length - 1][1]; for (let i = 1; i < p.length; i++) if (v <= p[i][0]) { const t = (v - p[i - 1][0]) / (p[i][0] - p[i - 1][0]); return Math.round(p[i - 1][1] + t * (p[i][1] - p[i - 1][1])); } return null; };
function lastVal(rows, g, until) { const r = rows.filter(x => (!until || x.day <= until) && isNum(g(x))); return r.length ? { v: g(r[r.length - 1]), day: r[r.length - 1].day } : null; }
const fmtMS = s => Math.floor(s / 60) + ':' + pad(Math.round(s % 60));
function capScores(m, until) {
  const body = (m.body || []).slice().sort((a, b) => (a.day < b.day ? -1 : 1)), bw = lastVal(body, r => r.weight_kg, until), since = until ? addDays(until, -120) : addDays(todayISO(), -120);
  const tl = { tlog: (m.tlog || []).filter(t => !until || t.day <= until) };
  const lifts = ['Back squat', 'Bench press', 'Deadlift'].map(n => bestLift(tl, n, since)).filter(Boolean);
  const ratio = bw && lifts.length >= 2 ? lifts.reduce((t, b) => t + b.e1, 0) * 3 / lifts.length / bw.v : null;
  const grip = lastVal(body, r => r.c && r.c.t_grip, until), hang = lastVal(body, r => r.c && r.c.t_hang, until), run5 = lastVal(body, r => r.c && r.c.t_5k, until), reach = lastVal(body, r => r.c && r.c.t_reach, until), bf = lastVal(body, r => r.bodyfat_pct, until);
  const vo = m.days.filter(d => isNum(d.vo2) && (!until || d.date <= until)).slice(-1)[0], female = store.get('sex') === 'female';
  const gS = Math.max(scaleLin(grip && grip.v, [[35, 20], [45, 40], [55, 60], [65, 80], [75, 100]]) || 0, scaleLin(hang && hang.v, [[20, 20], [45, 45], [60, 60], [90, 85], [120, 100]]) || 0) || null;
  return [
    { k: 'Strength', s: scaleLin(ratio, [[3, 20], [4, 45], [5, 65], [6, 85], [7, 100]]), raw: ratio ? 'squat, bench and deadlift ' + ratio.toFixed(2) + ' × body weight' : 'needs body weight and two of squat, bench, deadlift' },
    { k: 'Grip', s: gS, raw: grip || hang ? [grip ? grip.v + ' kg grip' : '', hang ? hang.v + ' s hang' : ''].filter(Boolean).join(' · ') : 'add a grip or dead hang test' },
    { k: 'Aerobic', s: scaleLin(vo && vo.vo2, [[35, 20], [42, 40], [50, 65], [55, 80], [62, 100]]), raw: vo ? 'VO₂ max ' + vo.vo2 + ' (Garmin)' : 'needs a Garmin VO₂ max' },
    { k: 'Running', s: scaleLin(run5 && run5.v, [[1080, 100], [1200, 85], [1380, 65], [1560, 45], [1800, 25]]), raw: run5 ? '5 km in ' + fmtMS(run5.v) : 'add a 5 km time' },
    { k: 'Mobility', s: scaleLin(reach && reach.v, [[-10, 15], [0, 40], [10, 65], [20, 90], [25, 100]]), raw: reach ? 'sit and reach ' + (reach.v > 0 ? '+' : '') + reach.v + ' cm' : 'add a sit and reach test' },
    { k: 'Body comp', s: scaleLin(bf && bf.v, female ? [[16, 100], [20, 85], [24, 70], [30, 45], [35, 25]] : [[8, 100], [12, 85], [15, 70], [20, 45], [25, 25]]), raw: bf ? bf.v + '% body fat' : 'add body fat in Body metrics' },
  ];
}
function capRadar(now, before) {
  const cx = 160, cy = 132, R = 96, pt = (i, v) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [cx + R * v / 100 * Math.cos(a), cy + R * v / 100 * Math.sin(a)]; };
  let s = '<svg viewBox="0 0 320 264" role="img" aria-label="Capability radar">';
  [25, 50, 75, 100].forEach(l => { s += '<polygon points="' + [0, 1, 2, 3, 4, 5].map(i => pt(i, l).map(v => v.toFixed(1)).join(',')).join(' ') + '" fill="none" stroke="rgba(255,255,255,.08)"/>'; });
  [0, 1, 2, 3, 4, 5].forEach(i => { const e = pt(i, 100); s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + e[0].toFixed(1) + '" y2="' + e[1].toFixed(1) + '" stroke="rgba(255,255,255,.08)"/>'; });
  if (before && before.some(x => isNum(x.s))) s += '<polygon points="' + before.map((x, i) => pt(i, x.s || 0).map(v => v.toFixed(1)).join(',')).join(' ') + '" fill="none" stroke="rgba(255,255,255,.4)" stroke-dasharray="4 4"/>';
  s += '<polygon points="' + now.map((x, i) => pt(i, x.s || 0).map(v => v.toFixed(1)).join(',')).join(' ') + '" fill="rgba(122,155,255,.25)" stroke="#7a9bff" stroke-width="2" stroke-linejoin="round"/>';
  now.forEach((x, i) => { const p = pt(i, 116), anc = Math.abs(p[0] - cx) < 10 ? 'middle' : p[0] > cx ? 'start' : 'end'; s += '<text class="ax" x="' + p[0].toFixed(1) + '" y="' + (p[1] + 4).toFixed(1) + '" text-anchor="' + anc + '" style="font-size:11px;fill:' + (isNum(x.s) ? '#d8deee' : 'rgba(214,222,255,.4)') + '">' + x.k + (isNum(x.s) ? ' ' + x.s : '') + '</text>'; });
  return s + '</svg>';
}
function capsCard() {
  const m = S.model, now = capScores(m), have = now.filter(x => isNum(x.s)).length;
  return '<div class="card act tap" style="--i:1.67" data-open="caps" role="button"><div class="row"><h3 style="margin:0">Capabilities</h3><span class="dim">' + have + ' of 6 scored · Add tests ›</span></div><div style="margin-top:6px">' + capRadar(now, capScores(m, addDays(todayISO(), -56))) + '</div><div class="dim">Scores run 0 to 100 on a personal scale tuned to your goals (a 5 km in 20:00 scores 85). Dashed line: 8 weeks ago.</div></div>';
}
function sheetCaps() {
  const m = S.model, now = capScores(m), body = (m.body || []), lc = (body[body.length - 1] || {}).c || {};
  const inp = (id, label, ph) => '<div><div class="flabel">' + label + '</div><input class="inp" id="cp-' + id + '" inputmode="decimal" placeholder="' + esc(ph == null ? '' : ph) + '"></div>';
  return { title: 'Capabilities', html: '<div class="stack"><div class="card">' + capRadar(now, capScores(m, addDays(todayISO(), -56))) + now.map(x => '<div class="row" style="min-height:38px;border-bottom:1px solid rgba(255,255,255,.06)"><span><b>' + x.k + '</b><div class="dim">' + esc(x.raw) + '</div></span><b class="num">' + (isNum(x.s) ? x.s : '–') + '</b></div>').join('') + '</div>' +
    '<div class="card"><h3>Add test results</h3><div class="fgrid"><div><div class="flabel">Date</div><input class="inp" type="date" id="cp-day" value="' + todayISO() + '"></div>' + inp('grip', 'Grip kg (dynamometer)', lc.t_grip) + inp('hang', 'Dead hang seconds', lc.t_hang) + inp('5k', '5 km time (mm:ss)', lc.t_5k ? fmtMS(lc.t_5k) : '19:59') + inp('reach', 'Sit and reach cm', lc.t_reach) + '</div><button class="btn" style="margin-top:14px" data-act="savecaps">Save tests</button><div class="dim" style="margin-top:8px">Strength comes from your lift log, aerobic from Garmin and body composition from Body metrics, so those update by themselves.</div></div></div>' };
}
async function saveCaps() {
  const num = id => { const x = parseFloat((($('#cp-' + id) || {}).value || '').trim().replace(',', '.')); return isFinite(x) ? x : null; };
  const t5raw = (($('#cp-5k') || {}).value || '').trim(), mm = t5raw.match(/^(\d{1,2})[:.](\d{2})$/), t5 = mm ? +mm[1] * 60 + +mm[2] : null;
  const day = ($('#cp-day') || {}).value || todayISO(), rows = S.model.body || [], prev = rows.find(r => r.day === day) || {}, c = Object.assign({}, prev.c || {});
  const vals = { t_grip: num('grip'), t_hang: num('hang'), t_5k: t5, t_reach: num('reach') }; let any = false;
  Object.keys(vals).forEach(k => { if (vals[k] != null) { c[k] = vals[k]; any = true; } });
  if (!any) { toast(t5raw && !t5 ? 'Write the 5 km time as mm:ss' : 'Enter at least one test'); return; }
  const row = { day, weight_kg: prev.weight_kg != null ? prev.weight_kg : null, bodyfat_pct: prev.bodyfat_pct != null ? prev.bodyfat_pct : null, height_cm: prev.height_cm != null ? prev.height_cm : latestHeight(S.model), c, source: prev.source || 'manual' };
  try { if (S.source !== 'demo') await restWrite('body_metrics?on_conflict=day', 'POST', [row], 'resolution=merge-duplicates,return=minimal'); } catch (e) { toast(e.message); return; }
  S.model.body = rows.filter(r => r.day !== day).concat([row]).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (S.source !== 'demo') store.set('model', S.model);
  toast('Tests saved'); renderView(); refreshSheet();
}


/* ---------- exercise and stretch libraries ---------- */
const LIB = {
  shoulders: ['Overhead press', 'Push press', 'Z press', 'Seated dumbbell press', 'Arnold press', 'Landmine press', 'Machine shoulder press', 'Lateral raise', 'Cable lateral raise', 'Front raise', 'Rear delt fly', 'Reverse pec deck', 'Face pull', 'Upright row'],
  chest: ['Bench press', 'Paused bench press', 'Close-grip bench press', 'Incline bench press', 'Decline bench press', 'Floor press', 'Dumbbell bench press', 'Incline dumbbell press', 'Machine chest press', 'Push-up', 'Weighted push-up', 'Dips', 'Weighted dips', 'Cable fly', 'Pec deck', 'Dumbbell fly'],
  back: ['Deadlift', 'Sumo deadlift', 'Rack pull', 'Weighted pull-up', 'Pull-up', 'Chin-up', 'Lat pulldown', 'Barbell row', 'Pendlay row', 'Dumbbell row', 'Seal row', 'T-bar row', 'Seated cable row', 'Chest-supported row', 'Straight-arm pulldown', 'Shrug', 'Back extension', 'Good morning'],
  legs: ['Back squat', 'Front squat', 'Pause squat', 'Box squat', 'Safety bar squat', 'Hack squat', 'Leg press', 'Bulgarian split squat', 'Walking lunge', 'Reverse lunge', 'Step-up', 'Romanian deadlift', 'Stiff-leg deadlift', 'Hip thrust', 'Glute bridge', 'Leg extension', 'Leg curl', 'Nordic curl', 'Hip adduction', 'Hip abduction', 'Standing calf raise', 'Seated calf raise', 'Box jump'],
  arms: ['Barbell curl', 'EZ-bar curl', 'Dumbbell curl', 'Hammer curl', 'Incline dumbbell curl', 'Preacher curl', 'Cable curl', 'Triceps pushdown', 'Overhead triceps extension', 'Skull crusher', 'JM press', 'Diamond push-up'],
  grip: ['Farmer carry', 'Suitcase carry', 'Dead hang', 'Plate pinch', 'Thick-bar hold', 'Fat-grip deadlift', 'Towel pull-up', 'Wrist curl', 'Reverse wrist curl', 'Gripper'],
  abs: ['Hanging leg raise', 'Toes-to-bar', 'Ab wheel', 'Cable crunch', 'Plank', 'Side plank', 'Pallof press', 'Russian twist', 'Dragon flag', 'Dead bug', 'Decline sit-up'],
  full: ['Power clean', 'Clean and jerk', 'Snatch', 'Kettlebell swing', 'Turkish get-up', 'Thruster', 'Burpee', 'Sled push', 'Sled pull', 'Sandbag carry', 'Atlas stone', 'Wall ball', 'Rowing machine', 'SkiErg', 'Assault bike'],
};
const EXGROUP = {}; Object.keys(LIB).forEach(g => LIB[g].forEach(n => { if (!EXGROUP[n]) EXGROUP[n] = g; }));
const ALLEX = Object.keys(EXGROUP).sort((a, b) => a.localeCompare(b));
Object.assign(EXMAP, {
  'Push press': { shoulders: 1, triceps: .6, quads: .3 }, 'Z press': { shoulders: 1, triceps: .6, abs: .4 }, 'Paused bench press': { chest: 1, triceps: .6, shoulders: .5 }, 'Floor press': { chest: .8, triceps: .8 }, 'Incline dumbbell press': { chest: .9, shoulders: .6, triceps: .4 }, 'Weighted dips': { chest: .8, triceps: .9, shoulders: .4 }, 'Push-up': { chest: 1, triceps: .5, shoulders: .4 },
  'Sumo deadlift': { glutes: 1, quads: .7, hamstrings: .8, lowerback: .8, upperback: .5, forearms: .6 }, 'Rack pull': { lowerback: 1, upperback: .8, glutes: .6, forearms: .7 }, 'Chin-up': { upperback: 1, biceps: .8, forearms: .4 }, 'Pendlay row': { upperback: 1, lowerback: .5, biceps: .4 }, 'Dumbbell row': { upperback: 1, biceps: .5 }, 'Shrug': { upperback: 1, forearms: .5 }, 'Back extension': { lowerback: 1, glutes: .6, hamstrings: .5 }, 'Good morning': { hamstrings: 1, lowerback: .9, glutes: .6 },
  'Pause squat': { quads: 1, glutes: .8, lowerback: .4 }, 'Box squat': { quads: .9, glutes: .9, hamstrings: .4 }, 'Safety bar squat': { quads: 1, glutes: .7, upperback: .5 }, 'Hack squat': { quads: 1, glutes: .5 }, 'Walking lunge': { quads: 1, glutes: .9, hamstrings: .3 }, 'Hip thrust': { glutes: 1, hamstrings: .5 }, 'Nordic curl': { hamstrings: 1 }, 'Stiff-leg deadlift': { hamstrings: 1, glutes: .7, lowerback: .7 },
  'Power clean': { quads: .7, glutes: .7, hamstrings: .6, upperback: .7, shoulders: .4 }, 'Kettlebell swing': { glutes: 1, hamstrings: .8, lowerback: .5, forearms: .4 }, 'Thruster': { quads: .9, shoulders: .8, glutes: .6 }, 'Toes-to-bar': { abs: 1, forearms: .4 }, 'Plate pinch': { forearms: 1 }, 'Wrist curl': { forearms: 1 }, 'Reverse wrist curl': { forearms: 1 }, 'Suitcase carry': { forearms: 1, abs: .6 },
});
Object.assign(GROUPMAP, { grip: { forearms: 1 }, full: { quads: .6, glutes: .6, hamstrings: .5, upperback: .6, shoulders: .4 } });
const STRETCHES = [['Couch stretch', 'quads'], ['Standing quad stretch', 'quads'], ['Half-kneeling hip flexor stretch', 'quads'], ['Seated hamstring stretch', 'hamstrings'], ['Standing hamstring stretch', 'hamstrings'], ['Jefferson curl, light', 'hamstrings'],
  ['Pigeon pose', 'glutes'], ['Figure-four stretch', 'glutes'], ['90/90 hip switch', 'glutes'], ['Deep squat hold', 'glutes'], ['Wall calf stretch', 'calves'], ['Bent-knee calf stretch', 'calves'], ['Downward dog', 'calves'],
  ["Child's pose", 'lowerback'], ['Cat-cow', 'lowerback'], ['Knees to chest', 'lowerback'], ['Thread the needle', 'upperback'], ['Bench lat stretch', 'upperback'], ['Hanging lat stretch', 'upperback'],
  ['Doorway chest stretch', 'chest'], ['Floor chest opener', 'chest'], ['Cross-body shoulder stretch', 'shoulders'], ['Sleeper stretch', 'shoulders'], ['Wall slides', 'shoulders'],
  ['Overhead triceps stretch', 'triceps'], ['Wall biceps stretch', 'biceps'], ['Wrist flexor stretch', 'forearms'], ['Wrist extensor stretch', 'forearms'], ['Cobra stretch', 'abs'], ['Standing side bend', 'abs'], ["World's greatest stretch", 'quads']];
const exMuscles = e => EXMAP[e.name] || GROUPMAP[e.group] || GROUPMAP[EXGROUP[e.name]] || {};
function suggestStretches(m, L) {
  const w = {}, addm = (map, f) => Object.keys(map).forEach(k => { w[k] = (w[k] || 0) + map[k] * f; });
  (L ? L.ex : []).forEach(e => addm(exMuscles(e), 2));
  if (L && L.cat === 'run') addm({ quads: 1, hamstrings: 1, calves: 1.2, glutes: .8 }, 2);
  const st = muscleState(m); Object.keys(st).forEach(k => { if (st[k].level >= 0.25) w[k] = (w[k] || 0) + st[k].level; });
  const order = Object.keys(w).sort((a, b) => w[b] - w[a]), out = [];
  order.forEach(k => STRETCHES.filter(x => x[1] === k).slice(0, 2).forEach(x => { if (out.length < 6) out.push(x[0]); }));
  return out.length ? out : ["World's greatest stretch", 'Cat-cow', 'Couch stretch', 'Doorway chest stretch'];
}
function filterList(listSel, q) {
  const list = $(listSel); if (!list) return; const t = (q || '').trim().toLowerCase(); let shown = 0;
  $$('[data-name]', list).forEach(b => { const ok = !t || b.dataset.name.toLowerCase().includes(t); b.style.display = ok ? '' : 'none'; if (ok) shown++; });
  const none = $('.none', list); if (none) none.style.display = shown ? 'none' : '';
}
document.addEventListener('input', e => {
  const t = e.target; if (!t || !t.id) return;
  if (t.id === 'lg-search') { if (S.log) S.log.q = t.value; filterList('#lg-exlist', t.value); }
  if (t.id === 'lg-ssearch') { if (S.log) S.log.sq = t.value; filterList('#lg-stlist', t.value); }
  if (t.id === 'rec-search') filterList('#rec-list', t.value);
});

/* ---------- races and records ---------- */
const EVENTS = CFG.EVENTS || [
  { date: '2027-02-27', name: 'Strength record day', note: 'Deadlift 250, bench 120, overhead press 80, all-out maxes on the rest. Planned date.' },
  { date: '2027-04-24', name: 'Lidingöloppet Vårmilen 5 km', note: 'An option for the sub-20 5 km attempt.', option: true },
  { date: '2027-08-21', name: 'Tough Viking Stockholm 15 km', note: 'Ticket booked. Obstacle race at Kungl. Djurgården: running, grip and upper-body strength.' },
  { date: '2027-09-25', name: 'Lidingöloppet 30 km', note: 'The 30 km sold out early in 2026, so register early.' },
];
function eventsCard(i) {
  const today = todayISO(), up = EVENTS.filter(e => e.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!up.length) return '';
  const dup = {}; up.forEach(e => { dup[e.date] = (dup[e.date] || 0) + 1; });
  return '<div class="card" style="--i:' + i + '"><h3>Races and records</h3>' + up.map(e => { const dd = dayDiff(e.date, today), wk = Math.floor(dd / 7);
    return '<div style="display:grid;grid-template-columns:62px 1fr;gap:12px;align-items:start;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.06)"><div style="text-align:center;border-radius:14px;background:rgba(255,255,255,.06);padding:6px 0"><div class="dim" style="font-size:10.5px;letter-spacing:.08em;text-transform:uppercase">' + MN[+e.date.slice(5, 7) - 1] + '</div><div style="font-family:var(--fd);font-size:22px;font-weight:700;line-height:1.1">' + (+e.date.slice(8)) + '</div></div><div><div style="font-weight:700">' + esc(e.name) + (e.option ? ' <span class="dim">(option)</span>' : '') + '</div><div class="dim">' + (wk >= 1 ? wk + ' weeks' : dd + ' days') + ' to go' + (dup[e.date] > 1 ? ' · <span style="color:var(--warn)">same day as another event</span>' : '') + '</div><div class="muted" style="font-size:12.5px;margin-top:2px">' + esc(e.note || '') + '</div></div></div>'; }).join('') + '<div class="dim" style="margin-top:8px">Dates from the organisers and race listings. The season plan builds its blocks and tapers around these.</div></div>';
}

/* ---------- personal records (all time) ---------- */
function liftRecords(m) {
  const R = {};
  (m.tlog || []).forEach(t => (t.exercises || []).filter(e => e.kind !== 'stretch').forEach(e => e.sets.forEach(st => {
    const v = e1rm(st.kg, st.reps), r = R[e.name] || (R[e.name] = { name: e.name, best: null, heavy: null });
    if (v && (!r.best || v > r.best.e1)) r.best = { e1: v, kg: st.kg, reps: st.reps, day: t.day };
    if (isNum(st.kg) && (!r.heavy || st.kg > r.heavy.kg || (st.kg === r.heavy.kg && (st.reps || 0) > (r.heavy.reps || 0)))) r.heavy = { kg: st.kg, reps: st.reps, day: t.day };
  })));
  return Object.values(R).filter(r => r.best || r.heavy).sort((a, b) => ((b.best ? b.best.e1 : 0) - (a.best ? a.best.e1 : 0)));
}
function recordsCard() {
  const recs = liftRecords(S.model); if (!recs.length) return '';
  return '<div class="card" style="--i:1.68"><h3>Personal records · all time</h3><input class="inp" id="rec-search" placeholder="Search your lifts" autocomplete="off"><div id="rec-list" style="max-height:300px;overflow-y:auto;margin-top:8px">' + recs.map(r => '<div data-name="' + esc(r.name) + '" data-open="lift:' + esc(r.name) + '" role="button" class="tap" style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;min-height:48px;border-bottom:1px solid rgba(255,255,255,.06);cursor:pointer"><div><b>' + esc(r.name) + '</b><div class="dim">' + (r.heavy ? 'Heaviest ' + r.heavy.kg + ' kg × ' + r.heavy.reps + ' · ' + fmtDate(r.heavy.day) : '') + '</div></div><div style="text-align:right"><b class="num">' + (r.best ? Math.round(r.best.e1) + ' kg' : '–') + '</b><div class="dim">est. max</div></div></div>').join('') + '<div class="none muted" style="display:none;padding:10px 0">No lift matches.</div></div><div class="dim" style="margin-top:8px">Records never reset between seasons. Tap a lift for its full history.</div></div>';
}
function sheetLift(name) {
  const m = S.model, ss = liftSessions(m, name), r = liftRecords(m).find(x => x.name === name);
  const rows = []; (m.tlog || []).forEach(t => (t.exercises || []).filter(e => e.name === name).forEach(e => rows.push({ day: t.day, sets: e.sets })));
  rows.sort((a, b) => (a.day < b.day ? 1 : -1));
  return { title: name, html: '<div class="stack"><div class="card"><div class="stats3"><div><b>' + (r && r.best ? Math.round(r.best.e1) : '–') + '</b><span>Est. max kg</span></div><div><b>' + (r && r.heavy ? r.heavy.kg : '–') + '</b><span>Heaviest kg</span></div><div><b>' + rows.length + '</b><span>Sessions</span></div></div></div>' +
    (ss.length >= 2 ? '<div class="card"><h3>Estimated max per session</h3>' + lineChart({ pts: ss.map(x => ({ label: fmtDay(x.day), v: Math.round(x.e1) })), fmt: v => Math.round(v) + ' kg', ax: v => Math.round(v), color: '#7a9bff' }) + '</div>' : '') +
    '<div class="card"><h3>History</h3><table class="tbl">' + rows.map(x => '<tr><td>' + fmtDate(x.day) + '</td><td>' + x.sets.map(st => (isNum(st.kg) ? st.kg : '–') + '×' + (isNum(st.reps) ? st.reps : '–')).join(', ') + '</td></tr>').join('') + '</table></div></div>' };
}


/* ================= season plan and forecast ================= */
// A draft plan built around your dates. Edit BLOCKS in config.js (or ask Claude) to change it.
const BLOCKS = CFG.BLOCKS || [
  { start: '2026-12-28', end: '2027-02-13', name: 'Strength build', color: '#7a9bff', focus: 'Heavy compound lifts toward the February records. Easy running keeps the 5 km base.', wk: { gym: '3–4', runs: '2', easy: '60–90', hard: '0–1', long: '45' }, rpe: 'RPE 8 to 9 on top sets', f: 1 },
  { start: '2027-02-14', end: '2027-02-27', name: 'Peak and record day', color: '#b48cff', focus: 'Less volume, heavy singles, sleep first. Record attempts on 27 February.', wk: { gym: '3', runs: '1–2', easy: '40–60', hard: '0', long: '' }, rpe: 'RPE 9 to 10 on singles only', f: 0.7 },
  { start: '2027-02-28', end: '2027-03-07', name: 'Reset week', color: '#5ad1c0', focus: 'Deload after the records. Easy runs, mobility, plan the cut.', wk: { gym: '2', runs: '2–3', easy: '90', hard: '0', long: '50' }, rpe: 'RPE 6 or less', f: 0.55 },
  { start: '2027-03-08', end: '2027-04-24', name: 'Lean and 5 km speed', color: '#3ee6b8', focus: 'A gentle calorie deficit, two strength sessions to keep your lifts, intervals for the sub-20 5 km.', wk: { gym: '2', runs: '3–4', easy: '120–150', hard: '1–2', long: '60–70' }, rpe: 'RPE 8 on lifts, intervals at 5 km pace', f: 1 },
  { start: '2027-04-25', end: '2027-06-13', name: 'Base and grip', color: '#9be15d', focus: 'More easy running, grip and pulling strength, carries and hangs.', wk: { gym: '2–3', runs: '4', easy: '150–200', hard: '1', long: '75–90' }, rpe: 'RPE 7 to 8', f: 1.05 },
  { start: '2027-06-14', end: '2027-08-07', name: 'Obstacle race build', color: '#ffc24b', focus: 'Hills, intervals, carries and grip endurance. An optional half marathon time trial in mid July tests the sub-1:40.', wk: { gym: '2–3', runs: '4', easy: '150–200', hard: '2', long: '90–105' }, rpe: 'RPE 8', f: 1.1 },
  { start: '2027-08-08', end: '2027-08-21', name: 'Taper for Tough Viking', color: '#ff9f5a', focus: 'About 40% less volume, keep a little intensity, rest your grip for two days before.', wk: { gym: '1–2', runs: '3', easy: '90', hard: '1', long: '60' }, rpe: 'RPE 7', f: 0.6 },
  { start: '2027-08-22', end: '2027-09-11', name: 'Trail endurance', color: '#ff7a7a', focus: 'Long hilly runs building to about 25 km for Lidingöloppet.', wk: { gym: '1–2', runs: '4', easy: '200+', hard: '1', long: '120–150' }, rpe: 'RPE 7', f: 1.1 },
  { start: '2027-09-12', end: '2027-09-25', name: 'Taper for Lidingöloppet', color: '#ff5c8a', focus: 'Shorter runs, fresh legs, practise race-day fuel.', wk: { gym: '1', runs: '3', easy: '100', hard: '1', long: '75' }, rpe: 'RPE 7', f: 0.6 },
];
const blockAt = iso => BLOCKS.find(b => iso >= b.start && iso <= b.end) || null;
const nextBlock = iso => BLOCKS.find(b => b.start > iso) || null;
function rangeOf(s) { const t = String(s || '').trim(); if (!t) return null; const m2 = t.match(/^(\d+)(?:\s*[–-]\s*(\d+))?(\+)?/); if (!m2) return null; const a = +m2[1]; return [a, m2[3] ? Infinity : m2[2] ? +m2[2] : a]; }
function weekActuals(m) {
  const ws = weekStart(todayISO()), runs = m.acts.filter(a => a.date >= ws && /run/.test(a.type || ''));
  const wk = (m.sess || []).filter(x => x.date >= ws), gym = wk.filter(x => x.cat === 'gym').length;
  return { gym, runs: wk.filter(x => x.cat === 'run').length, easy: Math.round(runs.reduce((t, a) => t + (a.zones[0] + a.zones[1]) / 60, 0)), hard: m.acts.filter(a => a.date >= ws && (a.zones[3] + a.zones[4]) >= 480).length, long: Math.round(Math.max(0, ...runs.map(a => (a.dur || 0) / 60))) };
}
function timelineHTML(today) {
  const t0 = BLOCKS[0].start, t1 = BLOCKS[BLOCKS.length - 1].end, span = dayDiff(t1, t0) + 1, pos = d => clamp(dayDiff(d, t0) / span * 100, 0, 100);
  let months = ''; for (let d = t0.slice(0, 8) + '01'; d <= t1; d = addDays(d.slice(0, 8) + '28', 4).slice(0, 8) + '01') if (d >= t0) months += '<span style="position:absolute;left:' + pos(d).toFixed(2) + '%;top:0;font-size:10px;color:var(--dim)">' + MN[+d.slice(5, 7) - 1].slice(0, 1) + '</span>';
  const bars = BLOCKS.map(b => '<i title="' + esc(b.name) + '" style="position:absolute;left:' + pos(b.start).toFixed(2) + '%;width:' + Math.max(0.6, pos(addDays(b.end, 1)) - pos(b.start) - 0.4).toFixed(2) + '%;top:16px;height:16px;border-radius:5px;background:' + b.color + ';opacity:' + (b.end < today ? 0.35 : 1) + '"></i>').join('');
  const evs = EVENTS.filter(e => e.date >= t0 && e.date <= t1).map(e => '<i title="' + esc(e.name) + '" style="position:absolute;left:calc(' + pos(e.date).toFixed(2) + '% - 5px);top:36px;width:10px;height:10px;transform:rotate(45deg);background:#fff;border-radius:2px;opacity:' + (e.option ? 0.5 : 1) + '"></i>').join('');
  const now = today >= t0 && today <= t1 ? '<i style="position:absolute;left:' + pos(today).toFixed(2) + '%;top:12px;width:2px;height:24px;background:#fff;box-shadow:0 0 8px #fff"></i>' : '';
  return '<div style="position:relative;height:52px;margin-top:8px">' + months + bars + evs + now + '</div>';
}
function seasonCard(i) {
  const m = S.model, today = todayISO(), b = blockAt(today), nb = nextBlock(today);
  if (!b && !nb) return '';
  let h = '<div class="card" style="--i:' + i + '"><div class="row"><h3 style="margin:0">Season plan</h3><span class="dim">Dec to Sep · ◆ events</span></div>' + timelineHTML(today);
  if (b) {
    const left = dayDiff(b.end, today), act = weekActuals(m), rows = [['gym', 'Gym sessions', ''], ['runs', 'Runs', ''], ['easy', 'Easy running', ' min'], ['hard', 'Hard sessions', ''], ['long', 'Longest run', ' min']];
    h += '<div style="margin-top:6px;padding:12px;border-radius:16px;background:' + b.color + '1f;border:1px solid ' + b.color + '55"><div class="row"><b style="font-family:var(--fd);font-size:18px">' + esc(b.name) + '</b><span class="dim">' + (left > 0 ? left + ' days left' : 'last day') + '</span></div><div class="muted" style="margin-top:4px">' + esc(b.focus) + '</div></div>';
    h += '<div class="flabel" style="margin-top:12px">This week against the plan</div>' + rows.filter(r => b.wk[r[0]]).map(r => { const rg = rangeOf(b.wk[r[0]]), v = act[r[0]], ok = rg && v >= rg[0], over = rg && v > rg[1];
      return '<div class="row" style="min-height:34px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="font-size:13.5px">' + r[1] + '</span><span><b class="num" style="color:' + (over ? 'var(--warn)' : ok ? 'var(--good)' : 'var(--txt)') + '">' + v + r[2] + '</b><span class="dim"> / ' + b.wk[r[0]] + r[2] + '</span></span></div>'; }).join('') +
      '<div class="dim" style="margin-top:8px">' + esc(b.rpe) + '. Sessions are counted once even when both the watch and your log have them.</div>';
  }
  if (nb) h += '<div class="ins" style="margin-top:10px"><span style="width:10px;height:10px;border-radius:3px;background:' + nb.color + ';flex:0 0 10px;margin-top:5px"></span><div>Next: <b style="color:var(--txt)">' + esc(nb.name) + '</b> from ' + fmtDate(nb.start) + '. ' + esc(nb.focus) + '</div></div>';
  return h + '<div class="dim" style="margin-top:8px">A draft plan around your dates. Tell Claude what to change and it will update the blocks.</div></div>';
}
// Fitness and fatigue: 42- and 7-day averages of daily load. Form = fitness minus fatigue.
function loadHistory(m) {
  const sess = (m.rpe && m.rpe.sessions) || [];
  const ratios = sess.filter(s => isNum(s.entry.rpe) && s.act.dur > 600 && s.act.load > 0).map(s => s.act.load / (s.entry.rpe * s.act.dur / 60));
  const ratio = ratios.length >= 3 ? medOf(ratios) : 0.55, L = {};
  Object.keys(m.loadBy || {}).forEach(d => { L[d] = (L[d] || 0) + m.loadBy[d]; });
  (m.sess || []).filter(x => x.src === 'log').forEach(x => { L[x.date] = (L[x.date] || 0) + (isNum(x.entry.rpe) ? x.entry.rpe : 6) * 55 * ratio; });
  return { L, ratio };
}
function forecast(m) {
  const today = todayISO(), { L } = loadHistory(m), first = m.days.length ? m.days[0].date : today, start = addDays(today, -90) > first ? addDays(today, -90) : first;
  const k42 = 1 - Math.exp(-1 / 42), k7 = 1 - Math.exp(-1 / 7), pts = [];
  let ctl = 0, atl = 0;
  for (let d = start; d <= today; d = addDays(d, 1)) { const l = L[d] || 0; ctl += (l - ctl) * k42; atl += (l - atl) * k7; pts.push({ d, ctl, atl, tsb: ctl - atl, past: true }); }
  const hist = Math.min(28, pts.length), base = pts.slice(-hist).reduce((t, p) => t + (L[p.d] || 0), 0) / Math.max(1, hist);
  for (let k = 1; k <= 21; k++) { const d = addDays(today, k), b = blockAt(d), l = base * (b ? b.f : 1); ctl += (l - ctl) * k42; atl += (l - atl) * k7; pts.push({ d, ctl, atl, tsb: ctl - atl, past: false }); }
  return { pts, days: dayDiff(today, first) + 1, base };
}
function formOn(m, date) {
  const today = todayISO(); if (date <= today) return null;
  const { L } = loadHistory(m), f = forecast(m), last = f.pts.filter(p => p.past).slice(-1)[0]; if (!last) return null;
  let ctl = last.ctl, atl = last.atl; const k42 = 1 - Math.exp(-1 / 42), k7 = 1 - Math.exp(-1 / 7);
  for (let d = addDays(today, 1); d <= date; d = addDays(d, 1)) { const b = blockAt(d), l = f.base * (b ? b.f : 1); ctl += (l - ctl) * k42; atl += (l - atl) * k7; }
  return ctl - atl;
}
function forecastCard(i) {
  const m = S.model, f = forecast(m), pts = f.pts.slice(-49), today = todayISO();
  if (pts.length < 3) return '';
  const W = 340, H = 170, pl = 6, pr = 6, pt = 10, pb = 22, all = pts.flatMap(p => [p.ctl, p.atl, p.tsb]), lo = Math.min(-5, ...all), hi = Math.max(10, ...all);
  const x = k => pl + k / (pts.length - 1) * (W - pl - pr), y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb), ti = pts.findIndex(p => !p.past) - 1;
  const path = key => pts.map((p, k) => (k ? 'L' : 'M') + x(k).toFixed(1) + ' ' + y(p[key]).toFixed(1)).join(' ');
  const pastPath = key => pts.slice(0, ti + 1).map((p, k) => (k ? 'L' : 'M') + x(k).toFixed(1) + ' ' + y(p[key]).toFixed(1)).join(' ');
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Fitness, fatigue and form: past 4 weeks and the next 3 weeks">';
  s += '<rect x="' + pl + '" y="' + y(20).toFixed(1) + '" width="' + (W - pl - pr) + '" height="' + Math.max(0, y(5) - y(20)).toFixed(1) + '" fill="rgba(62,230,184,.10)"/>';
  s += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="rgba(255,255,255,.15)"/>';
  if (ti > 0) s += '<rect x="' + x(ti).toFixed(1) + '" y="' + pt + '" width="' + (W - pr - x(ti)).toFixed(1) + '" height="' + (H - pt - pb) + '" fill="rgba(255,255,255,.03)"/><line x1="' + x(ti).toFixed(1) + '" x2="' + x(ti).toFixed(1) + '" y1="' + pt + '" y2="' + (H - pb) + '" stroke="rgba(255,255,255,.5)" stroke-dasharray="3 4"/><text class="ax" x="' + (x(ti) + 4).toFixed(1) + '" y="' + (pt + 9) + '">Today</text>';
  [['ctl', '#7a9bff'], ['atl', '#ff7aa8'], ['tsb', '#3ee6b8']].forEach(c => { s += '<path d="' + path(c[0]) + '" fill="none" stroke="' + c[1] + '" stroke-width="2" stroke-dasharray="5 5" opacity=".7"/><path d="' + pastPath(c[0]) + '" fill="none" stroke="' + c[1] + '" stroke-width="2.4" stroke-linejoin="round"/>'; });
  EVENTS.forEach(e => { const k = pts.findIndex(p => p.d === e.date); if (k >= 0) s += '<rect x="' + (x(k) - 4).toFixed(1) + '" y="' + (H - pb + 4) + '" width="8" height="8" transform="rotate(45 ' + x(k).toFixed(1) + ' ' + (H - pb + 8) + ')" fill="#fff"/>'; });
  s += '<text class="ax" x="' + pl + '" y="' + (H - 4) + '">' + fmtDay(pts[0].d) + '</text><text class="ax" x="' + (W - pr) + '" y="' + (H - 4) + '" text-anchor="end">' + fmtDay(pts[pts.length - 1].d) + '</text></svg>';
  const now = f.pts.filter(p => p.past).slice(-1)[0], nxt = EVENTS.filter(e => e.date > today && !e.option).sort((a, b) => (a.date < b.date ? -1 : 1))[0], fo = nxt && formOn(m, nxt.date) != null ? Math.round(formOn(m, nxt.date)) : null;
  const word = v => (v > 20 ? 'very fresh, maybe detrained' : v >= 5 ? 'fresh' : v >= -10 ? 'productive' : v >= -25 ? 'loaded' : 'overloaded');
  let h = '<div class="card" style="--i:' + i + '"><div class="row"><h3 style="margin:0">Forecast</h3><span class="dim">Dashed: if you follow the plan</span></div><div class="stats3" style="margin-top:10px"><div><b style="color:#7a9bff">' + Math.round(now.ctl) + '</b><span>Fitness</span></div><div><b style="color:#ff7aa8">' + Math.round(now.atl) + '</b><span>Fatigue</span></div><div><b style="color:#3ee6b8">' + (now.tsb > 0 ? '+' : '') + Math.round(now.tsb) + '</b><span>Form</span></div></div><div style="margin-top:8px">' + s + '</div>';
  h += '<div class="legend"><span><i style="background:#7a9bff"></i>Fitness (6 weeks)</span><span><i style="background:#ff7aa8"></i>Fatigue (1 week)</span><span><i style="background:#3ee6b8"></i>Form</span></div>';
  h += '<div class="ins"><span>📈</span><div>Form now is <b style="color:var(--txt)">' + word(now.tsb) + '</b>.' + (nxt && fo != null ? ' Following the plan, form on ' + esc(nxt.name) + ' (' + fmtDate(nxt.date) + ') lands around <b style="color:var(--txt)">' + (fo > 0 ? '+' : '') + Math.round(fo) + '</b>, ' + word(fo) + (fo < 5 ? '. Cut more load in the final 10 days to arrive fresh.' : '. That is the zone you want for a test or race.') : '') + '</div></div>';
  if (f.days < 42) h += '<div class="dim" style="margin-top:8px">Fitness needs about 6 weeks of data to mean much. You have ' + f.days + ' days, so read it as a direction for now.</div>';
  return h + '<div class="dim" style="margin-top:8px">Load is your heart rate load from Garmin, plus Lock-in sessions without a watch recording (RPE × minutes, scaled to the same units). The forecast repeats your recent average load, adjusted for each block: tapers and deloads cut it.</div></div>';
}

/* ---------- export for Claude (no AI calls: you paste the file into a chat) ---------- */
const GOALS = CFG.GOALS || ['Half marathon under 1:40 (time goal, no race booked yet)', '5 km under 20:00', 'Tough Viking Stockholm 15 km on 21 August (ticket booked)', 'Lidingöloppet', 'February strength records: deadlift 250 kg, bench press 120 kg, overhead press 80 kg, all-out maxes on the other lifts', 'After February: leaner, more grip strength and mobility, summer shape'];
function exportMarkdown() {
  const m = S.model, ev = S.ev, set = zsel(), B = set.bounds, L = [], days = m.days.slice(-60);
  const f = v => (isNum(v) ? String(Math.round(v * 10) / 10) : '');
  L.push('# Pulse export · ' + todayISO(), '', 'Personal training and recovery data from Pulse: Garmin Forerunner 55 (sleep, resting HR, Body Battery, stress, workouts with per-second heart rate), Lock-in Tracker (session RPE), and manual logs. Please review it as a coach: what is working, what limits progress toward the goals, and what to change in the next 2 to 4 weeks. Say where the data is too thin to conclude.', '');
  L.push('## Goals', ...GOALS.map(g => '- ' + g), ...EVENTS.map(e => '- Event ' + e.date + ': ' + e.name + (e.note ? ' (' + e.note + ')' : '')), '- Trains by feel; sessions focus on the core lift of the day or general strength and hypertrophy; running builds toward the race goals.', '');
  L.push('## Settings', '- Heart rate zones: ' + set.name + ' (' + set.note + ')' + (B ? ': ' + ZNAME.map((n, i) => 'Z' + (i + 1) + ' ' + zoneRange(i, B)).join(', ') : ''), '- Max HR ' + MAXHR + ', resting HR ' + RESTHR + ', threshold estimate ' + LTHR, '- Phase: ' + phaseInfo(todayISO()).p.name + ' · season ' + seasonName(seasonOf(todayISO())), '');
  if (ev) L.push('## Today', '- Verdict: ' + (ev.tier ? TIERS[ev.tier].name : 'calibrating') + ' · ' + ev.reason, '- Suggested session: ' + prescribe(ev, m).head + ' (' + prescribe(ev, m).short + ')', '');
  L.push('## Daily data (last ' + days.length + ' days)', '', '| Date | Resting HR | Sleep h | Deep min | REM min | Bedtime | BB peak | Stress | Sleep breaths/min | HR load | Sessions | Lock-in RPE |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  days.forEach(d => { const s = d.sleep || {}, acts = m.acts.filter(a => a.date === d.date), rp = ((m.lockin && m.lockin.entries) || []).filter(e => e.date === d.date && isNum(e.rpe));
    L.push('| ' + d.date + ' | ' + f(d.rhr) + ' | ' + (s.total ? f(s.total / 3600) : '') + ' | ' + (s.deep ? Math.round(s.deep / 60) : '') + ' | ' + (s.rem ? Math.round(s.rem / 60) : '') + ' | ' + (isNum(s.bedMin) ? fmtClock(s.bedMin) : '') + ' | ' + f(d.bbMax) + ' | ' + f(d.stress) + ' | ' + f(s.resp) + ' | ' + (m.loadBy[d.date] || '') + ' | ' + acts.map(a => actLabel(a) + ' ' + Math.round((a.dur || 0) / 60) + 'min').join('; ') + ' | ' + rp.map(e => e.cat + ' ' + e.rpe).join('; ') + ' |'); });
  L.push('', '## Sessions (each counted once; watch and log merged)', ...(m.sess || []).filter(x => x.date >= addDays(todayISO(), -60)).map(x => '- ' + x.date + ' · ' + x.cat + ' · ' + (x.src === 'both' ? 'watch + log' : x.src === 'watch' ? 'watch only' : 'logged only') + (x.entry && isNum(x.entry.rpe) ? ' · RPE ' + x.entry.rpe : '') + (x.act ? ' · ' + Math.round((x.act.dur || 0) / 60) + ' min' : '')));
  L.push('', '## Workouts (last 60 days, zone minutes Z1..Z5 with the zones above)', '');
  m.acts.filter(a => a.date >= addDays(todayISO(), -60)).slice().reverse().forEach(a => { const h = m.hr && m.hr[a.id], rs = rpeOf(m, a.id);
    L.push('- ' + a.date + ' · ' + actLabel(a) + ' · ' + Math.round((a.dur || 0) / 60) + ' min' + (a.dist ? ' · ' + (a.dist / 1000).toFixed(1) + ' km' : '') + ' · avg HR ' + f(a.avgHr) + ', max ' + f(a.maxHr) + ' · zones ' + a.zones.map(z => Math.round(z / 60)).join('/') + ' min · load ' + a.load + (rs ? ' · RPE ' + rs.entry.rpe : '') + (h && h.best && h.best['1200'] ? ' · best 20 min HR ' + Math.round(h.best['1200']) : '')); });
  if ((m.tlog || []).some(t => (t.exercises || []).length)) { L.push('', '## Lift log', ''); m.tlog.filter(t => (t.exercises || []).length).slice(-40).forEach(t => { const lifts = t.exercises.filter(e => e.kind !== 'stretch'), str = t.exercises.filter(e => e.kind === 'stretch'); L.push('- ' + t.day + ' (' + catText(t.category) + (isNum(t.rpe) ? ', RPE ' + t.rpe : '') + '): ' + lifts.map(e => e.name + ' ' + e.sets.map(st => (isNum(st.kg) ? st.kg : '?') + 'kg×' + (isNum(st.reps) ? st.reps : '?')).join(', ')).join('; ') + (str.length ? (lifts.length ? '; ' : '') + 'stretches: ' + str.map(e => e.name).join(', ') : '')); }); }
  if ((m.body || []).length) { L.push('', '## Body measurements', ''); m.body.slice(-20).forEach(r => L.push('- ' + r.day + ': ' + [isNum(r.weight_kg) ? r.weight_kg + ' kg' : '', isNum(r.bodyfat_pct) ? r.bodyfat_pct + '% fat' : ''].filter(Boolean).concat(Object.keys(r.c || {}).map(k => k + ' ' + r.c[k] + ' cm')).join(', '))); }
  const blk = blockAt(todayISO()), fc = forecast(m), fl = fc.pts.filter(p => p.past).slice(-1)[0];
  L.push('', '## Season plan', ...BLOCKS.map(b => '- ' + b.start + ' to ' + b.end + ': ' + b.name + ' (gym ' + b.wk.gym + ', runs ' + b.wk.runs + ', easy ' + b.wk.easy + ' min, hard ' + b.wk.hard + (b.wk.long ? ', long run ' + b.wk.long + ' min' : '') + '). ' + b.focus), '- Current block: ' + (blk ? blk.name : 'none'));
  if (fl) L.push('', '## Fitness and fatigue', '- Fitness ' + Math.round(fl.ctl) + ', fatigue ' + Math.round(fl.atl) + ', form ' + Math.round(fl.tsb) + ' (from ' + fc.days + ' days of data; 42-day and 7-day averages of daily load)');
  L.push('', '## Capabilities', ...capScores(m).map(x => '- ' + x.k + ': ' + (isNum(x.s) ? x.s + '/100' : 'not scored') + ' (' + x.raw + ')'));
  const ms = muscleState(m); L.push('', '## Muscle readiness now', '- ' + Object.keys(MUSCLES).map(x => MUSCLES[x] + ' ' + levelWord(ms[x].level).toLowerCase() + (ms[x].hours ? ' (' + ms[x].hours + ' h)' : '')).join(', '));
  if (m.crew && m.crew.state === 'ok') { const c = crewStats(m, seasonOf(todayISO())); L.push('', '## Crew (' + seasonName(c.n) + ')', '- Rank ' + c.rank + ' of ' + PEOPLE.length + ', ' + c.me.sessions + ' sessions, ' + c.me.last7 + ' of the last 7 days trained'); }
  return L.join('\n') + '\n';
}
function downloadExport() {
  const blob = new Blob([exportMarkdown()], { type: 'text/markdown' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'pulse-export-' + todayISO() + '.md'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Export downloaded');
}
async function copyExport() {
  const txt = exportMarkdown();
  try { await navigator.clipboard.writeText(txt); toast('Copied. Paste it into a chat with Claude'); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Copied'); } catch (e2) { toast('Copy failed, use Download'); } ta.remove(); }
}

/* ---------- phone or web layout ---------- */
function applyLayout() { const pref = store.get('layout') || 'auto'; document.body.classList.toggle('web', pref === 'web' || (pref === 'auto' && window.innerWidth >= 1000)); }
window.addEventListener('resize', applyLayout);
function prefsCard() {
  const lay = store.get('layout') || 'auto';
  return '<div class="card"><h3>Layout</h3><div class="seggrp">' + [['auto', 'Auto'], ['phone', 'Phone'], ['web', 'Web']].map(o => '<button data-act="layout" data-v="' + o[0] + '" class="' + (lay === o[0] ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div><div class="dim" style="margin-top:8px">Web spreads the cards over a wide screen with a side menu. Auto picks web on screens 1000 px or wider.</div></div>' +
    '<div class="card"><h3>Export for Claude</h3><div class="muted">A Markdown file with your goals, the last 60 days of recovery data, workouts with zones, lift log, body measurements and crew stats. Paste or attach it in a chat with Claude for an in-depth review. No AI runs inside the app.</div><div style="display:flex;gap:8px;margin-top:12px"><button class="btn" data-act="exportmd">Download</button><button class="btn ghost" data-act="copymd">Copy</button></div></div>';
}
function sourcesCard() {
  const m = S.model; if (!m) return '';
  const lastAct = m.acts[0] ? fmtDate(m.acts[0].date) : '–', rows = crewRows(m).filter(r => r.pi === ME()).length;
  return '<div class="card"><h3>Sources</h3><div class="kv"><span class="dim">Garmin</span><b>' + m.days.length + ' days · last workout ' + lastAct + '</b><span class="dim">Heart rate files</span><b>' + Object.keys(m.hr || {}).length + ' sessions</b><span class="dim">Lock-in</span><b>' + (m.crew && m.crew.state === 'ok' ? rows + ' of your entries this and last season' : 'not connected') + '</b><span class="dim">Lift log</span><b>' + (m.tlog || []).length + ' sessions</b><span class="dim">Body log</span><b>' + (m.body || []).length + ' entries</b><span class="dim">Whoop</span><b>not connected yet</b></div></div>';
}

/* ---------- RPE: match to Garmin sessions, regression, scorecard ---------- */
const CATMAP = {
  gym: ['strength_training', 'indoor_cardio', 'hiit', 'cardio', 'fitness_equipment', 'training', 'other', 'uncategorized'],
  run: ['running', 'trail_running', 'treadmill_running', 'track_running', 'virtual_run'],
  swim: ['swimming', 'lap_swimming', 'open_water_swimming', 'pool_swimming'],
  spin: ['cycling', 'indoor_cycling', 'road_biking', 'mountain_biking', 'virtual_ride', 'gravel_cycling', 'spin'],
};
function linreg(pts) {
  const n = pts.length; if (n < 2) return null;
  const mx = avg(pts.map(p => p.x)), my = avg(pts.map(p => p.y)); let sxx = 0, sxy = 0, syy = 0;
  pts.forEach(p => { sxx += (p.x - mx) * (p.x - mx); sxy += (p.x - mx) * (p.y - my); syy += (p.y - my) * (p.y - my); });
  if (sxx < 0.5) return null;
  const b = sxy / sxx; return { a: my - b * mx, b, r: syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0, n };
}
function edwards(z) { return z.reduce((t, sec, i) => t + sec / 60 * (i + 1), 0); }
function zonesFromHist(hist, b) { const z = [0, 0, 0, 0, 0]; for (const k in hist) { const v = +k; z[(v >= b[0]) + (v >= b[1]) + (v >= b[2]) + (v >= b[3])] += hist[k]; } return z; }
function applyZones(m) {
  const set = zsel(); m.loadBy = {}; let nHr = 0;
  m.acts.forEach(a => {
    if (!a.zonesG) a.zonesG = a.zones.slice();
    const h = m.hr && m.hr[a.id];
    if (set.bounds && h && h.hist) { a.zones = zonesFromHist(h.hist, set.bounds); a.zsrc = 'hr'; nHr++; } else { a.zones = a.zonesG.slice(); a.zsrc = 'garmin'; }
    a.load = Math.round(edwards(a.zones)); m.loadBy[a.date] = (m.loadBy[a.date] || 0) + a.load;
  });
  m.zinfo = { set: set.id, nHr, n: m.acts.length };
}
/* ---------- one session, many sources: watch activity + Lock-in entry + lift details ---------- */
// Each workout is counted once. Pairing order: your manual links, then logging time (an entry logged during or
// soon after a watch activity belongs to it), then order within the day. Categories must fit, so an outdoor run
// never pairs with a gym session.
const actStartMs = a => { const t = Date.parse(String(a.start || '').replace(' ', 'T')); return isFinite(t) ? t : Date.parse(a.date + 'T12:00:00'); };
const localISO = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
function catFit(cat, type) { const types = CATMAP[cat], t = type || ''; if (types && types.includes(t)) return 2; if (cat === 'other') return /run|cycl|swim|bik|ride/.test(t) ? 0 : 1; return 0; }
function mergeSessions(m) {
  const L = m.lockin, entries = L && L.state === 'ok' ? L.entries.filter(e => e.date) : [], tl = m.tlog || [];
  const tByL = {}; tl.forEach(t => { if (t.lockin_id != null) tByL[String(t.lockin_id)] = t; });
  const links = {}; tl.forEach(t => { if (t.lockin_id != null && t.garmin_id != null) links[String(t.lockin_id)] = String(t.garmin_id); });
  entries.forEach(e => { const t = tByL[String(e.id)], at = (t && t.created_at) || e.at; const ms = at ? Date.parse(at) : NaN; e.atMs = isFinite(ms) && localISO(ms) === e.date ? ms : null; });
  const days = Array.from(new Set(entries.map(e => e.date).concat(m.acts.map(a => a.date)))).sort(), out = [], pairs = [];
  days.forEach(day => {
    const E = entries.filter(e => e.date === day).sort((x, y) => ((x.atMs || 0) - (y.atMs || 0)) || (+x.id - +y.id || 0)), A = m.acts.filter(a => a.date === day).sort((x, y) => actStartMs(x) - actStartMs(y));
    const usedA = new Set(), usedE = new Set(), P = [];
    E.forEach(e => { const l = links[String(e.id)]; if (l == null) return; usedE.add(e); if (l === '-1') return; const a = A.find(x => String(x.id) === l && !usedA.has(x.id)); if (a) { usedA.add(a.id); P.push({ e, a, how: 'linked' }); } });
    E.filter(e => !usedE.has(e) && e.atMs).forEach(e => {
      let best = null;
      A.forEach(a => { if (usedA.has(a.id) || !catFit(e.cat, a.type)) return; const s = actStartMs(a), en = s + (a.dur || 0) * 1000, gap = e.atMs < s - 20 * 60e3 ? s - e.atMs : e.atMs > en + 3 * 3600e3 ? e.atMs - en : 0;
        if (!best || gap < best.gap || (gap === best.gap && catFit(e.cat, a.type) > catFit(e.cat, best.a.type))) best = { a, gap }; });
      if (best && best.gap <= 2 * 3600e3) { usedA.add(best.a.id); usedE.add(e); P.push({ e, a: best.a, how: 'time' }); }
    });
    E.filter(e => !usedE.has(e)).forEach(e => {
      const c = A.filter(a => !usedA.has(a.id) && catFit(e.cat, a.type)).sort((x, y) => (catFit(e.cat, y.type) - catFit(e.cat, x.type)) || (actStartMs(x) - actStartMs(y)));
      if (c.length) { usedA.add(c[0].id); usedE.add(e); P.push({ e, a: c[0], how: 'order' }); }
    });
    P.forEach(p => { pairs.push(p); out.push({ key: 'e' + p.e.id, date: day, t: actStartMs(p.a), act: p.a, entry: p.e, tlog: tByL[String(p.e.id)] || null, how: p.how }); });
    E.filter(e => !usedE.has(e)).forEach(e => out.push({ key: 'e' + e.id, date: day, t: e.atMs || Date.parse(day + 'T12:00:00'), act: null, entry: e, tlog: tByL[String(e.id)] || null, how: links[String(e.id)] === '-1' ? 'linked' : '' }));
    A.filter(a => !usedA.has(a.id)).forEach(a => out.push({ key: 'a' + a.id, date: day, t: actStartMs(a), act: a, entry: null, tlog: null, how: '' }));
  });
  out.forEach(s => { s.cat = s.entry ? s.entry.cat : (CATMAP.run.includes(s.act.type) ? 'run' : CATMAP.swim.includes(s.act.type) ? 'swim' : CATMAP.spin.includes(s.act.type) ? 'spin' : 'gym'); s.src = s.act && s.entry ? 'both' : s.act ? 'watch' : 'log'; });
  m.sess = out.sort((x, y) => x.t - y.t);
  return pairs;
}
function sessionsCard(i) {
  const m = S.model, since = addDays(todayISO(), -6), list = (m.sess || []).filter(s => s.date >= since).slice().reverse();
  if (!list.length) return '';
  const badge = s => s.src === 'both' ? '<span class="delta up" style="margin:0">Watch + log</span>' : s.src === 'watch' ? '<span class="delta" style="margin:0;background:rgba(255,255,255,.08);color:var(--mut)">Watch only</span>' : '<span class="delta" style="margin:0;background:rgba(255,194,75,.16);color:#ffc24b">Logged only</span>';
  return '<div class="card" style="--i:' + i + '"><div class="row"><h3 style="margin:0">Sessions this week</h3><span class="dim">Each counted once</span></div>' + list.map(s => {
    const lifts = s.tlog ? (s.tlog.exercises || []).filter(e => e.kind !== 'stretch').length : 0, tm = s.act || s.entry.atMs ? new Date(s.t).toTimeString().slice(0, 5) : '';
    return '<div class="tap" role="button" data-open="sess:' + s.key + '" style="display:grid;grid-template-columns:52px 1fr auto;gap:10px;align-items:center;min-height:56px;border-bottom:1px solid rgba(255,255,255,.06);cursor:pointer"><div><b style="font-family:var(--fd)">' + DN[dow(s.date)].slice(0, 3) + '</b><div class="dim">' + (tm || '–') + '</div></div><div><div style="font-weight:700">' + (catEmoji[s.cat] || '⚡') + ' ' + esc(s.entry ? catText(s.entry.cat + (s.entry.runType ? ':' + s.entry.runType : '')) : actLabel(s.act)) + '</div><div class="dim">' + [s.act ? Math.round((s.act.dur || 0) / 60) + ' min · avg HR ' + Math.round(s.act.avgHr || 0) : '', s.entry && isNum(s.entry.rpe) ? 'RPE ' + s.entry.rpe : '', lifts ? lifts + ' lift' + (lifts > 1 ? 's' : '') : ''].filter(Boolean).join(' · ') + '</div></div>' + badge(s) + '</div>';
  }).join('') + '<div class="dim" style="margin-top:8px">A watch recording and a logged workout are paired by when you logged it and the type of training, so nothing is counted twice. Tap a session to fix a pairing.</div></div>';
}
function sheetSession(key) {
  const m = S.model, s = (m.sess || []).find(x => x.key === key);
  if (!s) return { title: 'Session', html: '<div class="muted">This session is no longer in the data.</div>' };
  let h = '<div class="stack"><div class="card"><div class="kv"><span class="dim">Date</span><b>' + fmtDate(s.date) + '</b><span class="dim">Sources</span><b>' + (s.src === 'both' ? 'Watch and your log' : s.src === 'watch' ? 'Watch only' : 'Your log only') + '</b>' + (s.how ? '<span class="dim">Paired by</span><b>' + ({ linked: 'you', time: 'logging time', order: 'order in the day' }[s.how]) + '</b>' : '') + (s.act ? '<span class="dim">Watch</span><b>' + esc(actLabel(s.act)) + ', ' + Math.round((s.act.dur || 0) / 60) + ' min</b>' : '') + (s.entry ? '<span class="dim">Logged</span><b>' + esc(catText(s.entry.cat + (s.entry.runType ? ':' + s.entry.runType : ''))) + (isNum(s.entry.rpe) ? ', RPE ' + s.entry.rpe : '') + '</b>' : '') + '</div></div>';
  if (s.entry) {
    const acts = m.acts.filter(a => a.date === s.date);
    h += '<div class="card"><h3>Which watch recording is this?</h3>' + acts.map(a => { const on = s.act && s.act.id === a.id; return '<button class="chip' + (on ? ' on' : '') + '" style="display:flex;width:100%;justify-content:space-between;margin-top:8px;padding:12px" data-act="sesslink" data-e="' + s.entry.id + '" data-a="' + a.id + '"><span>' + (on ? '✓ ' : '') + esc(actLabel(a)) + '</span><span class="dim">' + new Date(actStartMs(a)).toTimeString().slice(0, 5) + ' · ' + Math.round((a.dur || 0) / 60) + ' min</span></button>'; }).join('') + '<button class="chip' + (!s.act ? ' on' : '') + '" style="display:flex;width:100%;margin-top:8px;padding:12px" data-act="sesslink" data-e="' + s.entry.id + '" data-a="-1">' + (!s.act ? '✓ ' : '') + 'No watch recording</button><div class="dim" style="margin-top:10px">Your choice is saved and always wins over the automatic pairing.</div></div>';
  } else h += '<div class="card why">This recording has no logged workout. Log one with the + button (same day and type) and it pairs with this recording automatically.</div>';
  return { title: s.entry ? catText(s.entry.cat) : actLabel(s.act), html: h + '</div>' };
}
async function linkSession(entryId, garminId) {
  const m = S.model, e = ((m.lockin && m.lockin.entries) || []).find(x => String(x.id) === String(entryId)); if (!e) return;
  const row = (m.tlog || []).find(t => String(t.lockin_id) === String(entryId)), gid = +garminId;
  try {
    if (S.source !== 'demo') {
      if (row && row.id) await restWrite('training_log?id=eq.' + row.id, 'PATCH', { garmin_id: gid });
      else { const res = await restWrite('training_log', 'POST', [{ day: e.date, lockin_id: +entryId || null, category: e.cat, rpe: isNum(e.rpe) ? e.rpe : null, exercises: [], garmin_id: gid }], 'return=representation'); if (res && res[0]) (m.tlog = m.tlog || []).push(res[0]); }
    } else if (!row) (m.tlog = m.tlog || []).push({ day: e.date, lockin_id: entryId, category: e.cat, exercises: [], garmin_id: gid });
  } catch (err) { toast(err.message.indexOf('400') >= 0 ? 'Run schema_training_v2.sql in Supabase first' : err.message); return; }
  if (row) row.garmin_id = gid;
  if (S.source !== 'demo') store.set('model', m);
  setModel(m, S.source); refreshSheet(); toast('Pairing saved');
}

function enrich(m) {
  m.rpe = { sessions: [], unmatched: 0, loose: 0, reg: null };
  const L = m.lockin; if (!L || L.state !== 'ok') { mergeSessions(m); return; }
  const add = (e, a) => { const min = (a.dur || 0) / 60; m.rpe.sessions.push({ act: a, entry: e, loose: false, srpe: Math.round(e.rpe * min), lpm: min > 0 ? a.load / min : null }); };
  mergeSessions(m).filter(p => isNum(p.e.rpe)).forEach(p => add(p.e, p.a));
  m.rpe.unmatched = (m.sess || []).filter(x => x.src === 'log').length;
  m.rpe.sessions.sort((x, y) => (x.act.start < y.act.start ? -1 : 1));
  const ed = L.entries.map(e => e.date).filter(Boolean).sort(), ad = m.acts.map(a => a.date).sort(), aset = new Set(ad);
  m.rpe.diag = { eMin: ed[0] || null, eMax: ed[ed.length - 1] || null, aMin: ad[0] || null, aMax: ad[ad.length - 1] || null, nAct: m.acts.length, sinceWatch: ad.length ? ed.filter(d => d >= ad[0]).length : 0, both: Array.from(new Set(ed)).filter(d => aset.has(d)).length };
  const pts = m.rpe.sessions.filter(s => isNum(s.lpm)).map(s => ({ x: s.lpm, y: s.entry.rpe }));
  if (pts.length >= 8) m.rpe.reg = linreg(pts);
}
const rpeOf = (m, actId) => (m.rpe ? m.rpe.sessions.find(s => s.act.id === actId) : null);
function feltText(m, s) {
  const reg = m.rpe && m.rpe.reg; if (!reg || !isNum(s.lpm)) return null;
  const res = s.entry.rpe - (reg.a + reg.b * s.lpm);
  return { res, text: res >= 0.7 ? 'Felt ' + res.toFixed(1) + ' harder than usual' : res <= -0.7 ? 'Felt ' + Math.abs(res).toFixed(1) + ' easier than usual' : 'Felt as expected', cls: res >= 1.5 ? 'bad' : res >= 0.7 ? 'warn' : res <= -0.7 ? 'up' : '' };
}
function scorecard(m) {
  const R = m.rpe; if (!R || !R.reg) return { n: 0, groups: {} };
  const g = {}; let n = 0;
  R.sessions.forEach(s => {
    if (!isNum(s.lpm)) return; const idx = m.days.findIndex(d => d.date === s.act.date); if (idx < 0) return;
    const ev = evaluate(m, idx); if (!ev || ev.state !== 'live' || !ev.tier) return;
    (g[ev.tier] = g[ev.tier] || []).push(s.entry.rpe - (R.reg.a + R.reg.b * s.lpm)); n++;
  });
  return { n, groups: g };
}
function scatter(pts, reg) {
  const w = 340, h = 200, L = 28, R = 10, T = 10, B = 28, cid = ++UID;
  const xs = pts.map(p => p.x), lo = Math.min(...xs) - 0.2, hi = Math.max(...xs) + 0.2;
  const X = v => L + (w - L - R) * (v - lo) / (hi - lo || 1), Y = v => T + (h - T - B) * (1 - (v - 1) / 9);
  let s = '<svg viewBox="0 0 ' + w + ' ' + h + '">';
  [2, 4, 6, 8, 10].forEach(v => { s += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="rgba(255,255,255,.06)"/><text class="ax" x="' + (L - 6) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + v + '</text>'; });
  if (reg) { const y0 = clamp(reg.a + reg.b * lo, 1, 10), y1 = clamp(reg.a + reg.b * hi, 1, 10); s += '<line x1="' + X(lo).toFixed(1) + '" y1="' + Y(y0).toFixed(1) + '" x2="' + X(hi).toFixed(1) + '" y2="' + Y(y1).toFixed(1) + '" stroke="rgba(52,245,197,.7)" stroke-width="2" stroke-dasharray="5 4"/>'; }
  pts.forEach(p => { s += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="5.5" fill="#7a7cff" fill-opacity=".85" stroke="#fff" stroke-opacity=".6" style="filter:drop-shadow(0 0 5px #7a7cff)"/>'; });
  s += '<text class="ax" x="' + ((L + w - R) / 2) + '" y="' + (h - 6) + '" text-anchor="middle">Effort from heart rate (load per minute) →</text><line class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.4)" style="display:none"/>';
  CH[cid] = { w, items: pts.map(p => ({ x: X(p.x), text: p.label + ' · RPE ' + p.y })) };
  return '<div class="chart" data-cid="' + cid + '">' + s + '</svg><div class="tip"></div></div>';
}
function rpeCard() {
  const m = S.model, L = m.lockin, R = m.rpe, ev = S.ev;
  if (S.source !== 'demo' && !LK_ON) return '<div class="card why" style="--i:2"><h3>Felt vs measured</h3>Add your Lock-in Tracker details to <b>config.js</b> to compare how sessions felt (RPE) with what your heart rate says.</div>';
  if (!L || L.state === 'off') return '';
  if (L.state === 'err') return '<div class="card why" style="--i:2"><h3>Felt vs measured</h3><b>Lock-in Tracker is not connected.</b> ' + esc(L.msg || '') + ' <button data-open="settings" style="color:#fff;text-decoration:underline;display:inline">Details</button></div>';
  const n = R.sessions.length, wsd = weekStart(ev.day.date), since14 = addDays(ev.day.date, -13);
  const wk = R.sessions.filter(s => s.act.date >= wsd).reduce((a, s) => a + s.srpe, 0), r14 = avg(R.sessions.filter(s => s.act.date >= since14).map(s => s.entry.rpe));
  let h = '<div class="card" style="--i:2"><h3>Felt vs measured</h3><div class="stats3"><div><b>' + n + '</b><span>Matched</span></div><div><b>' + (r14 == null ? '–' : r14.toFixed(1)) + '</b><span>Avg RPE 14d</span></div><div><b>' + wk + '</b><span>RPE load wk</span></div></div>';
  if (n >= 4) h += '<div style="margin-top:14px">' + scatter(R.sessions.filter(s => isNum(s.lpm)).map(s => ({ x: s.lpm, y: s.entry.rpe, label: fmtDay(s.act.date) + ' ' + actLabel(s.act) })), R.reg) + '</div>';
  h += '<div class="muted" style="margin-top:10px">' + (R.reg ? 'Your RPE rises about ' + R.reg.b.toFixed(1) + ' points per extra unit of heart rate effort' + (R.reg.r < 0.3 ? ', but the link is weak so far.' : '.') + ' Sessions above the dashed line felt harder than usual for the effort.' : n < 8 ? 'Collecting matched sessions: ' + n + ' of 8 needed to learn how your RPE relates to your heart rate.' : 'Not enough spread in effort yet to fit a relationship.') + '</div>';
  if (R.loose) h += '<div class="dim" style="margin-top:6px">' + R.loose + ' matched by day only (the type differed).</div>';
  if (R.unmatched) h += '<div class="dim" style="margin-top:6px">' + R.unmatched + ' logged session' + (R.unmatched > 1 ? 's' : '') + ' had no matching watch recording that day.</div>';
  return h + '</div>';
}

/* ================= model: raw Garmin JSON -> daily records ================= */
const pct = v => (isNum(v) ? (v <= 1.5 ? v * 100 : v) : null);
const clockMin = ms => { if (!isNum(ms)) return null; const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); }; // GMT ms shown in device local time

function parseBB(p) {
  let ti = 0, li = 1;
  const desc = p.bodyBatteryValueDescriptorDTOList;
  if (Array.isArray(desc)) for (const d of desc) {
    const k = String(d.bodyBatteryValueDescriptorKey || '').toLowerCase();
    if (k.includes('timestamp')) ti = d.bodyBatteryValueDescriptorIndex;
    else if (k.includes('level')) li = d.bodyBatteryValueDescriptorIndex;
  }
  return (p.bodyBatteryValuesArray || []).filter(r => Array.isArray(r) && isNum(r[ti]) && isNum(r[li])).map(r => ({ t: r[ti], v: r[li] }));
}
function parseActivity(p) {
  const z = [1, 2, 3, 4, 5].map(i => num(p['hrTimeInZone_' + i]) || 0);
  const load = z.reduce((s, sec, i) => s + (sec / 60) * (i + 1), 0); // Edwards TRIMP: minutes in zone x zone number
  const st = String(p.startTimeLocal || '');
  return {
    id: p.activityId, date: st.slice(0, 10), start: st, type: (p.activityType && p.activityType.typeKey) || 'other', name: p.activityName || '',
    dur: num(p.duration), dist: num(p.distance), avgHr: num(p.averageHR), maxHr: num(p.maxHR), zones: z, load: Math.round(load), kcal: num(p.calories), elev: num(p.elevationGain),
  };
}
function buildModel(rows, actPayloads) {
  const by = {};
  const get = d => by[d] || (by[d] = { date: d });
  for (const r of rows) {
    const p = r.payload || {}, o = get(r.day);
    if (r.endpoint === 'daily-summaries') {
      const hr = p.heartRate || {}, bb = p.bodyBattery || {}, st = p.stress || {}, rs = p.respiration || {}, mv = (p.movement || {}).steps || {}, im = p.intensityMinutes || {}, cal = p.calories || {};
      o.rhr = isNum(hr.restingValue) && hr.restingValue > 0 ? hr.restingValue : null; o.hrMin = num(hr.minValue); o.hrMax = num(hr.maxValue);
      o.bbMax = num(bb.maxValue); o.bbMin = num(bb.minValue); o.bbCharged = num(bb.chargedValue); o.bbDrained = num(bb.drainedValue); o.bbNow = num(bb.latestValue);
      o.stress = num(st.avgLevel); o.stressHigh = pct(st.highStressProportion); o.stressRest = pct(st.restProportion);
      o.respDay = num(rs.avgValue); o.steps = num(mv.value); o.stepGoal = num(mv.goal);
      o.imMod = num(im.moderate); o.imVig = num(im.vigorous); o.imGoal = num(im.goal); o.kcal = num(cal.burnedTotal);
    } else if (r.endpoint === 'sleep-summaries') {
      const deep = num(p.deepSleepSeconds) || 0, light = num(p.lightSleepSeconds) || 0, rem = num(p.remSleepSeconds) || 0;
      let total = deep + light + rem; if (!total) total = num(p.sleepTimeSeconds);
      if (total) o.sleep = {
        total, deep, light, rem, awake: num(p.awakeSleepSeconds) || 0, nap: num(p.napTimeSeconds) || 0,
        resp: num(p.averageRespirationValue), respLo: num(p.lowestRespirationValue), respHi: num(p.highestRespirationValue),
        bedMin: clockMin(p.sleepStartTimestampGMT), wakeMin: clockMin(p.sleepEndTimestampGMT),
      };
      if (o.sleep && isNum(o.sleep.bedMin)) o.sleep.bedRel = (o.sleep.bedMin - 720 + 1440) % 1440; // minutes after noon, so 23:30 and 00:30 sit close together
    } else if (r.endpoint === 'body-battery') {
      if (o.bbCharged == null) o.bbCharged = num(p.charged);
      if (o.bbDrained == null) o.bbDrained = num(p.drained);
      const s = parseBB(p); if (s.length) o.bbSeries = s;
    } else if (r.endpoint === 'vo2-max') {
      const g = p.generic || p; if (isNum(g.vo2MaxValue) && (o.vo2 == null || p.generic)) o.vo2 = g.vo2MaxValue;
    }
  }
  const days = Object.values(by).sort((a, b) => (a.date < b.date ? -1 : 1));
  days.forEach((d, i) => { if (i < days.length - 4) delete d.bbSeries; });
  const acts = (actPayloads || []).filter(p => p && p.activityId).map(parseActivity).sort((a, b) => (a.start < b.start ? 1 : -1));
  const loadBy = {}; acts.forEach(a => { loadBy[a.date] = (loadBy[a.date] || 0) + a.load; });
  return { days, acts, loadBy, body: [], built: Date.now() };
}

/* ================= signals, baselines, verdict ================= */
const SIG = [
  { key: 'rhr', label: 'Resting HR', short: 'RHR', unit: 'bpm', worse: 1, floor: 2, val: d => d.rhr, fmt: v => String(Math.round(v)), ax: v => Math.round(v), color: '#ff5f8d',
    why: 'Resting heart rate that sits above your own normal is one of the oldest and most reliable signs of accumulated fatigue, illness or poor sleep.' },
  { key: 'sleep', label: 'Sleep', short: 'Sleep', unit: '', worse: -1, floor: 1800, val: d => d.sleep && d.sleep.total, fmt: fmtDur, ax: fmtDurS, color: '#7a5cff',
    why: 'Total time asleep (light, deep and REM) against your usual. Anything under 5h 30m counts as a flag whatever your baseline says.' },
  { key: 'bb', label: 'Body Battery', short: 'Battery', unit: '', worse: -1, floor: 8, val: d => d.bbMax, fmt: v => String(Math.round(v)), ax: v => Math.round(v), color: '#34f5c5',
    why: "The day's peak Body Battery, which in practice is how full you were after the night. Garmin's own estimate, built from heart rate, stress and activity." },
  { key: 'stress', label: 'Stress', short: 'Stress', unit: '', worse: 1, floor: 5, val: (d, p) => p && p.stress, base: d => d.stress, fmt: v => String(Math.round(v)), ax: v => Math.round(v), color: '#ffc24b', prior: true,
    why: "Yesterday's average stress level (0 to 100), measured from heart rate variability on the watch. Yesterday is used because today is still in progress." },
  { key: 'resp', label: 'Sleep breathing', short: 'Breathing', unit: 'br/min', worse: 1, floor: 1, val: d => d.sleep && d.sleep.resp, fmt: v => v.toFixed(1), ax: v => v.toFixed(0), color: '#5ab8ff', support: true,
    why: 'Average breathing rate during sleep. A sustained rise together with a higher resting heart rate is a classic early sign that you are fighting something off. It only counts alongside resting HR.' },
];
const SIGK = Object.fromEntries(SIG.map(s => [s.key, s]));
const TIERS = {
  push: { cls: 't-push', name: 'PUSH', sub: 'Good day for a hard session', ico: '🔥', head: 'Key session', body: 'Intervals, heavy lifting or a long run fits today.' },
  normal: { cls: 't-normal', name: 'STEADY', sub: 'Train as planned, stay controlled', ico: '🎯', head: 'Planned session', body: 'Stick to the plan and skip any extra volume.' },
  ease: { cls: 't-ease', name: 'EASE OFF', sub: 'Keep it light today', ico: '🌿', head: 'Easy day', body: 'Zone 1 to 2 or technique work, shorter than usual.' },
  recover: { cls: 't-recover', name: 'RECOVER', sub: 'Rest and protect your sleep', ico: '🛌', head: 'Recovery day', body: 'Walk, mobility, early night. Skip hard training.' },
};

function readinessIndex(m) {
  for (let i = m.days.length - 1; i >= 0; i--) if (m.days[i].sleep) return i;
  return m.days.length - 1;
}
function windowDays(m, i) { const start = addDays(m.days[i].date, -RULES.window); return m.days.filter((d, k) => k < i && d.date >= start); }

function evaluate(m, i) {
  const day = m.days[i]; if (!day) return null;
  const prev = m.days[i - 1] && m.days[i - 1].date === addDays(day.date, -1) ? m.days[i - 1] : null;
  const win = windowDays(m, i);
  const nBase = win.filter(d => d.sleep || isNum(d.rhr)).length;
  const sigs = SIG.map(s => {
    const x = s.val(day, prev);
    const b = baseline(win.map(d => (s.base ? s.base(d) : s.val(d, null))));
    const o = { key: s.key, def: s, value: isNum(x) ? x : null, base: b, status: 'none', z: 0, delta: null, scale: null };
    if (o.value != null && b.n >= RULES.minBase) {
      o.scale = Math.max(1.4826 * (b.mad || 0), s.floor);
      o.delta = o.value - b.med;
      o.z = s.worse * o.delta / o.scale;
      o.status = o.z >= RULES.zBad ? 'bad' : o.z >= RULES.zFlag ? 'flag' : 'ok';
    }
    if (s.key === 'sleep' && o.value != null && o.value < RULES.sleepHardMin) o.status = o.status === 'bad' ? 'bad' : 'flag', o.hard = true;
    return o;
  });
  const core = sigs.filter(s => !s.def.support);
  const flagged = core.filter(s => s.status === 'flag' || s.status === 'bad');
  const rhr = sigs[0], resp = sigs[4];
  const illness = (rhr.status !== 'ok' && rhr.status !== 'none') && (resp.status === 'flag' || resp.status === 'bad');
  const state = nBase < RULES.minPreview ? 'calibrating' : nBase < RULES.minLive ? 'preview' : 'live';
  let tier = null, note = '';
  if (state !== 'calibrating') {
    const f = flagged.length;
    tier = (f >= 3 || (illness && f >= 2)) ? 'recover' : f === 2 ? 'ease' : f === 1 ? 'normal' : 'push';
    if (illness && tier !== 'recover') note = 'Resting HR and breathing are both up: a possible strain or illness signal.';
  }
  // load context: a week far above your typical week downgrades a push
  const wk = weekLoad(m, day.date);
  if (tier === 'push' && wk.target && wk.done > wk.target * RULES.spike && state === 'live') { tier = 'normal'; note = "This week's training load is already well above your typical week."; }
  const phrase = {
    rhr: s => 'Resting HR ' + Math.round(s.value) + ' vs ' + Math.round(s.base.med) + ' usual',
    sleep: s => s.hard ? 'Only ' + fmtDur(s.value) + ' of sleep' : 'Sleep ' + fmtDur(s.value) + ', ' + fmtDur(Math.abs(s.delta)) + ' under usual',
    bb: s => 'Body Battery peaked at ' + Math.round(s.value) + ' (usual ' + Math.round(s.base.med) + ')',
    stress: s => "Yesterday's stress " + Math.round(s.value) + ' vs ' + Math.round(s.base.med) + ' usual',
  };
  let reason;
  if (state === 'calibrating') reason = 'Learning your normal. Your verdict switches on after ' + RULES.minLive + ' days of data.';
  else if (!flagged.length) reason = 'Every core signal is inside your normal range.';
  else reason = flagged.sort((a, b) => b.z - a.z).slice(0, 2).map(s => phrase[s.key](s)).join(' · ');
  if (note) reason += (reason ? ' ' : '') + note;
  // focus outlook
  const sl = sigs[1], bbS = sigs[2];
  let focus = null;
  if (sl.status !== 'none' && bbS.status !== 'none') {
    const fl = x => x.status === 'flag' || x.status === 'bad';
    focus = (fl(sl) && fl(bbS)) ? 'low' : (sl.z < 0.5 && bbS.z < 0.5) ? 'high' : 'mid';
  }
  return { day, prev, sigs, core, flagged, state, tier, reason, nBase, focus, week: wk };
}
const FOCUS = {
  high: { name: 'High', body: 'Front-load your hardest thinking. You have the reserves.' },
  mid: { name: 'Medium', body: 'Do deep work early and add a break after lunch.' },
  low: { name: 'Low', body: 'Keep demanding thinking short and protect tonight\'s sleep.' },
};
function weekStart(iso) { return addDays(iso, -dow(iso)); }
function weekLoad(m, iso) {
  const ws = weekStart(iso);
  let done = 0; for (const k in m.loadBy) if (k >= ws && k <= iso) done += m.loadBy[k];
  const sums = [];
  for (let w = 1; w <= 4; w++) {
    const a = addDays(ws, -7 * w), b = addDays(a, 6);
    const have = m.days.filter(d => d.date >= a && d.date <= b).length;
    let s = 0; for (const k in m.loadBy) if (k >= a && k <= b) s += m.loadBy[k];
    if (have >= 5) sums.push(s);
  }
  const target = sums.length >= 2 ? quant(sums.slice().sort((x, y) => x - y), 0.5) : null;
  return { done: Math.round(done), target: target == null ? null : Math.round(target), ws };
}
function makePlan(m, i, ev) {
  const win = windowDays(m, i);
  const sl = baseline(win.map(d => d.sleep && d.sleep.total));
  const wk = baseline(win.slice(-14).map(d => d.sleep && d.sleep.wakeMin));
  let bed = null, target = null;
  if (sl.n >= RULES.minBase && wk.n >= RULES.minBase) {
    target = Math.max(7 * 3600, sl.med);
    bed = wk.med - (target + 20 * 60) / 60; // 20 min allowance for time awake in bed
  }
  return { target, bed, wake: wk.n ? wk.med : null, week: ev.week };
}

/* ================= demo data (same raw shapes as the real tables) ================= */
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function demoModel(tier) {
  const rnd = mulberry(11), g = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
  const calib = tier === 'calib'; const N = calib ? 6 : 46;
  const OFF = {
    push: { rhr: -2.5, sl: 0.7, bb: 9, st1: -6, rs: -0.3 }, normal: { rhr: 3.4, sl: 0, bb: 0, st1: 0, rs: 0 },
    ease: { rhr: 4, sl: -1.3, bb: 0, st1: 0, rs: 0 }, recover: { rhr: 6.5, sl: -2.4, bb: -24, st1: 15, rs: 1.9 }, calib: { rhr: 0, sl: 0, bb: 0, st1: 0, rs: 0 },
  }[tier] || { rhr: 4, sl: -1.3, bb: 0, st1: 0, rs: 0 };
  const today = todayISO(), rows = [], acts = [], entries = [];
  for (let k = N - 1; k >= 0; k--) {
    const date = addDays(today, -k), wkend = dow(date) >= 5;
    const rhr = Math.round(52 + g() * 1.3 + (k === 0 ? OFF.rhr : 0));
    const sleepH = 7.25 + g() * 0.55 + (wkend ? 0.25 : 0) + (k === 0 ? OFF.sl : 0);
    const bbMax = Math.round(clamp(79 + g() * 5 + (k === 0 ? OFF.bb : 0), 20, 100));
    const stress = Math.round(28 + g() * 4 + (k === 1 ? OFF.st1 : 0));
    const resp = +(14.3 + g() * 0.35 + (k === 0 ? OFF.rs : 0)).toFixed(1);
    rows.push({ day: date, endpoint: 'daily-summaries', seq: 0, payload: { calendarDate: date, heartRate: { restingValue: rhr, minValue: rhr - 6, maxValue: 150 + Math.round(g() * 8) }, bodyBattery: { maxValue: bbMax, minValue: 14 + Math.round(g() * 4), chargedValue: bbMax - 20 + Math.round(g() * 4), drainedValue: 66 + Math.round(g() * 6), latestValue: 40 }, stress: { avgLevel: stress, highStressProportion: clamp(0.12 + g() * 0.03, 0.02, 0.4), restProportion: 0.35 }, respiration: { avgValue: Math.round(resp + 1) }, movement: { steps: { value: Math.round(8500 + g() * 2200), goal: 10000 } }, intensityMinutes: { moderate: Math.round(20 + g() * 10), vigorous: Math.round(12 + g() * 8), goal: 150 }, calories: { burnedTotal: Math.round(2650 + g() * 160) } } });
    const total = sleepH * 3600, deep = total * (0.17 + g() * 0.02), rem = total * (0.22 + g() * 0.025), light = total - deep - rem;
    const [y, mo, dd] = date.split('-').map(Number);
    const wake = new Date(y, mo - 1, dd, 6, 30 + Math.round(g() * 14) + (wkend ? 50 : 0)).getTime();
    const bed = wake - (total * 1000 + 1100000 + Math.round(g() * 600000));
    rows.push({ day: date, endpoint: 'sleep-summaries', seq: 0, payload: { calendarDate: date, deepSleepSeconds: Math.round(deep), lightSleepSeconds: Math.round(light), remSleepSeconds: Math.round(rem), awakeSleepSeconds: Math.round(900 + g() * 300), sleepTimeSeconds: Math.round(total), averageRespirationValue: resp, lowestRespirationValue: resp - 3, highestRespirationValue: resp + 4, sleepStartTimestampGMT: Math.round(bed), sleepEndTimestampGMT: wake } });
    if (k < 4) {
      const ser = [], t0 = wake - 7 * 3600000; let lvl = bbMax - 55;
      for (let t = t0; t <= wake; t += 900000) { lvl = Math.min(bbMax, lvl + 55 / 28); ser.push([t, Math.round(lvl)]); }
      const end = k === 0 ? Math.min(Date.now(), wake + 15 * 3600000) : wake + 16 * 3600000; lvl = bbMax;
      for (let t = wake + 900000; t <= end; t += 900000) { lvl = Math.max(12, lvl - 0.9 - Math.abs(g()) * 0.4); ser.push([t, Math.round(lvl)]); }
      rows.push({ day: date, endpoint: 'body-battery', seq: 0, payload: { date, charged: bbMax - 20, drained: 66, bodyBatteryValueDescriptorDTOList: [{ bodyBatteryValueDescriptorIndex: 0, bodyBatteryValueDescriptorKey: 'timestamp' }, { bodyBatteryValueDescriptorIndex: 1, bodyBatteryValueDescriptorKey: 'bodyBatteryLevel' }], bodyBatteryValuesArray: ser } });
    }
    if (k % 7 === 0) rows.push({ day: date, endpoint: 'vo2-max', seq: 0, payload: { generic: { calendarDate: date, vo2MaxValue: +(45 + (N - k) * 0.03).toFixed(1) } } });
    if (k > 0 && k % 2 === 0 && !(calib && k > 4)) {
      const types = ['running', 'strength_training', 'cycling', 'running', 'walking'], ty = types[(k / 2) % types.length | 0];
      const ivl = ty === 'running' && k % 6 === 0, dur = Math.round(2400 + rnd() * 2400), mix = ivl ? [.1, .22, .12, .3, .26] : ty === 'strength_training' ? [.25, .4, .25, .08, .02] : ty === 'walking' ? [.6, .35, .05, 0, 0] : [.1, .42, .3, .14, .04];
      const p = { activityId: 9000 + k, activityName: ivl ? 'Intervals' : { running: 'Easy run', strength_training: 'Strength', cycling: 'Ride', walking: 'Walk' }[ty], activityType: { typeKey: ty }, startTimeLocal: date + ' 17:' + pad(10 + (k % 40)) + ':00', duration: dur, distance: ty === 'strength_training' ? 0 : dur * 3.1, averageHR: Math.round(128 + g() * 6), maxHR: Math.round(168 + g() * 5), calories: Math.round(dur / 60 * 9), elevationGain: Math.round(40 + rnd() * 120) };
      mix.forEach((f, i) => { p['hrTimeInZone_' + (i + 1)] = Math.round(dur * f); });
      acts.push(p);
      const lpm = mix.reduce((a, f, i) => a + f * (i + 1), 0);
      if (rnd() > 0.12) entries.push({ date, cat: { running: 'run', strength_training: 'gym', cycling: 'spin', walking: 'other' }[ty], runType: '', rpe: clamp(Math.round(0.8 + lpm * 1.6 + 0.35 * (rhr - 52) + g() * 0.7), 1, 10) });
    }
  }
  entries.push({ date: addDays(today, -3), cat: 'gym', runType: '', rpe: 6 });
  const mm = buildModel(rows, acts);
  mm.lockin = { state: 'ok', table: 'demo', cols: {}, entries: entries.map((e, k) => Object.assign({ id: 'd' + k }, e)), monthBase: 0 };
  const crow = [], zkey = iso => (+iso.slice(0, 4)) + '-' + (+iso.slice(5, 7) - 1) + '-' + (+iso.slice(8, 10)), prob = [0, .62, .48, .55, .3, .4, .22, .5, .35, .12];
  mm.lockin.entries.forEach(e => crow.push({ id: e.id, person_index: 0, day_key: zkey(e.date), rpe: e.rpe, category: e.cat === 'run' ? 'run:long' : e.cat, season: seasonOf(e.date) }));
  for (let k = 45; k >= 0; k--) { const dd = addDays(today, -k); for (let p = 1; p < 10; p++) if (rnd() < prob[p]) crow.push({ id: 'c' + k + '_' + p, person_index: p, day_key: zkey(dd), rpe: Math.round(4 + rnd() * 5), category: rnd() < .55 ? 'gym' : 'run', season: seasonOf(dd) }); }
  mm.crew = { state: 'ok', rows: crow };
  mm.tlog = [{ day: addDays(today, -1), lockin_id: 'ly', category: 'gym', rpe: 9, exercises: [{ group: 'legs', name: 'Back squat', sets: [{ kg: 150, reps: 5 }, { kg: 150, reps: 5 }, { kg: 150, reps: 5 }, { kg: 150, reps: 5 }, { kg: 150, reps: 4 }] }, { group: 'legs', name: 'Romanian deadlift', sets: [{ kg: 140, reps: 8 }, { kg: 140, reps: 8 }, { kg: 140, reps: 8 }] }, { group: 'arms', name: 'Barbell curl', sets: [{ kg: 40, reps: 10 }, { kg: 40, reps: 10 }] }] }];
  for (let k = 40; k >= 1; k -= 5) { const dd = addDays(today, -k), t = (40 - k) / 40; mm.tlog.push({ day: dd, lockin_id: 'l' + k, category: 'gym', rpe: 8, exercises: [{ group: 'legs', name: 'Deadlift', sets: [{ kg: Math.round(200 + t * 15), reps: 3 }, { kg: Math.round(200 + t * 15), reps: 3 }] }, { group: 'chest', name: 'Bench press', sets: [{ kg: Math.round(95 + t * 7.5), reps: 5 }, { kg: Math.round(95 + t * 7.5), reps: 4 }] }, { group: 'shoulders', name: 'Overhead press', sets: [{ kg: Math.round(57 + t * 5), reps: 5 }] }] }); }
  mm.body = [];
  for (let w = 9; w >= 0; w--) { const dd = addDays(today, -7 * w), t = 9 - w; mm.body.push({ day: dd, weight_kg: +(81.6 + t * 0.15 + g() * 0.15).toFixed(1), bodyfat_pct: +(14.6 + t * 0.03 + g() * 0.2).toFixed(1), height_cm: 181, c: { neck: 38, shoulders: +(121 + t * 0.1).toFixed(1), chest: +(100 + t * 0.2).toFixed(1), waist: +(82 + t * 0.05 + g() * 0.2).toFixed(1), hips: 98, bicepL: +(35.6 + t * 0.08).toFixed(1), bicepR: +(36 + t * 0.08).toFixed(1), thighL: +(58 + t * 0.12).toFixed(1), thighR: +(58.4 + t * 0.12).toFixed(1), calfL: 38, calfR: 38.2 }, source: 'manual' }); }
  Object.assign(mm.body[0].c, { t_grip: 52, t_hang: 50, t_5k: 1310, t_reach: 4 }); Object.assign(mm.body[mm.body.length - 1].c, { t_grip: 56, t_hang: 62, t_5k: 1265, t_reach: 6 });
  mm.hr = {};
  const GR = [[97, 115], [116, 135], [136, 154], [155, 174], [175, 194]];
  acts.forEach(p => {
    const hist = {}; let tot = 0, wsum = 0, mx = 0;
    for (let i = 0; i < 5; i++) { const sec = p['hrTimeInZone_' + (i + 1)] || 0; if (!sec) continue; const lo = GR[i][0], hi = GR[i][1], span = hi - lo + 1; for (let v = lo; v <= hi; v++) hist[v] = (hist[v] || 0) + sec / span; tot += sec; wsum += sec * (lo + hi) / 2; mx = Math.max(mx, i === 4 ? 188 : hi); }
    Object.keys(hist).forEach(k => { hist[k] = Math.round(hist[k]); });
    const top = n => { const ks = Object.keys(hist).map(Number).sort((x, y) => y - x); let need = n, sum = 0; for (const k of ks) { const t = Math.min(hist[k], need); sum += t * k; need -= t; if (need <= 0) break; } return need > 0 ? null : sum / n; };
    const best = {}; [30, 60, 300, 600, 1200, 1800].forEach(n => { const v = top(n); if (v) best[String(n)] = +v.toFixed(1); });
    mm.hr[p.activityId] = { hist, best, mean: wsum / tot, max: Math.max(mx, Math.round(best['30'] || 0)), max30: best['30'], n: tot };
  });
  return mm;
}

/* ================= charts (hand-rolled SVG) ================= */
let UID = 0; const CH = {};
function arcPath(cx, cy, r, a0, a1) { const p = a => [cx + r * Math.sin(a * Math.PI / 180), cy - r * Math.cos(a * Math.PI / 180)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return 'M' + x0.toFixed(2) + ',' + y0.toFixed(2) + ' A' + r + ',' + r + ' 0 ' + ((a1 - a0) > 180 ? 1 : 0) + ' 1 ' + x1.toFixed(2) + ',' + y1.toFixed(2); }
function smooth(p) {
  if (p.length < 2) return '';
  let d = 'M' + p[0][0].toFixed(1) + ',' + p[0][1].toFixed(1);
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] || p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] || p2;
    d += ' C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ',' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + ' ' + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ',' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
  }
  return d;
}
function segs(points) { const out = []; let cur = []; for (const p of points) { if (p) cur.push(p); else { if (cur.length) out.push(cur); cur = []; } } if (cur.length) out.push(cur); return out; }
function spark(vals, o) {
  o = o || {}; const w = 135, h = 42, pd = 4, nums = vals.filter(isNum);
  if (nums.length < 2) return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '"></svg>';
  let lo = Math.min(...nums), hi = Math.max(...nums);
  if (o.band) { lo = Math.min(lo, o.band[0]); hi = Math.max(hi, o.band[1]); }
  if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
  const X = i => pd + (w - 2 * pd) * i / (vals.length - 1), Y = v => h - pd - (h - 2 * pd) * (v - lo) / (hi - lo);
  const pts = vals.map((v, i) => isNum(v) ? [X(i), Y(v)] : null), id = 'g' + (++UID), c = o.color || '#5ab8ff';
  let s = '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c + '" stop-opacity=".38"/><stop offset="1" stop-color="' + c + '" stop-opacity="0"/></linearGradient></defs>';
  if (o.band) s += '<rect x="0" y="' + Y(o.band[1]).toFixed(1) + '" width="' + w + '" height="' + Math.max(3, Y(o.band[0]) - Y(o.band[1])).toFixed(1) + '" rx="3" fill="rgba(255,255,255,.08)"/>';
  for (const g of segs(pts)) { if (g.length < 2) continue; const d = smooth(g); s += '<path d="' + d + ' L' + g[g.length - 1][0] + ',' + h + ' L' + g[0][0] + ',' + h + ' Z" fill="url(#' + id + ')"/><path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="2" stroke-linecap="round"/>'; }
  const last = pts.slice().reverse().find(Boolean);
  if (last) s += '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3.2" fill="' + c + '" style="filter:drop-shadow(0 0 4px ' + c + ')"/>';
  return s + '</svg>';
}
function lineChart(o) {
  const w = 340, h = o.h || 176, L = 6, R = 6, T = 14, B = 22, pts = o.pts, n = pts.length, nums = pts.map(p => p.v).filter(isNum);
  if (nums.length < 2) return '<div class="muted" style="padding:18px 0">Not enough data for a chart yet.</div>';
  let lo = Math.min(...nums), hi = Math.max(...nums);
  if (o.band) { lo = Math.min(lo, o.band[0]); hi = Math.max(hi, o.band[1]); }
  const padv = (hi - lo || 1) * 0.12; lo -= padv; hi += padv;
  const X = i => L + (w - L - R) * i / Math.max(1, n - 1), Y = v => T + (h - T - B) * (1 - (v - lo) / (hi - lo));
  const id = 'g' + (++UID), c = o.color || '#5ab8ff', cid = ++UID;
  let s = '<svg viewBox="0 0 ' + w + ' ' + h + '"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c + '" stop-opacity=".4"/><stop offset="1" stop-color="' + c + '" stop-opacity="0"/></linearGradient></defs>';
  for (let k = 0; k < 4; k++) { const v = lo + (hi - lo) * k / 3, y = Y(v); s += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="rgba(255,255,255,.06)"/><text class="ax" x="' + (L + 2) + '" y="' + (y - 3).toFixed(1) + '">' + esc((o.ax || (x => Math.round(x)))(v)) + '</text>'; }
  if (o.band) s += '<rect x="' + L + '" y="' + Y(o.band[1]).toFixed(1) + '" width="' + (w - L - R) + '" height="' + (Y(o.band[0]) - Y(o.band[1])).toFixed(1) + '" rx="6" fill="rgba(52,245,197,.09)" stroke="rgba(52,245,197,.22)" stroke-dasharray="3 4"/>';
  if (isNum(o.med)) s += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + Y(o.med).toFixed(1) + '" y2="' + Y(o.med).toFixed(1) + '" stroke="rgba(255,255,255,.3)" stroke-dasharray="2 5"/>';
  const xy = pts.map((p, i) => isNum(p.v) ? [X(i), Y(p.v)] : null);
  for (const g of segs(xy)) { if (g.length < 2) continue; const d = smooth(g); s += '<path d="' + d + ' L' + g[g.length - 1][0].toFixed(1) + ',' + (h - B) + ' L' + g[0][0].toFixed(1) + ',' + (h - B) + ' Z" fill="url(#' + id + ')"/><path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="2.5" stroke-linecap="round" style="filter:drop-shadow(0 0 5px ' + c + '66)"/>'; }
  pts.forEach((p, i) => { if (p.flag && xy[i]) s += '<circle cx="' + xy[i][0].toFixed(1) + '" cy="' + xy[i][1].toFixed(1) + '" r="3.6" fill="#ffc24b" stroke="#05070d" stroke-width="1.5"/>'; });
  const last = xy.slice().reverse().find(Boolean);
  if (last) s += '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="4.6" fill="' + c + '" stroke="#fff" stroke-width="1.6" style="filter:drop-shadow(0 0 6px ' + c + ')"/>';
  s += '<line class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.5)" style="display:none"/>';
  [0, Math.floor((n - 1) / 2), n - 1].forEach((i, k) => { s += '<text class="ax" x="' + X(i).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="' + (k === 0 ? 'start' : k === 2 ? 'end' : 'middle') + '">' + esc(pts[i].label) + '</text>'; });
  CH[cid] = { w, items: pts.map((p, i) => ({ x: X(i), text: p.label + ' · ' + (isNum(p.v) ? (o.fmt || String)(p.v) : 'no data') })) };
  return '<div class="chart" data-cid="' + cid + '">' + s + '</svg><div class="tip"></div></div>';
}
function barChart(o) {
  const w = 340, h = o.h || 150, L = 4, R = 4, T = 16, B = 22, it = o.items, n = it.length, vals = it.map(x => x.v).filter(isNum);
  if (!vals.length) return '<div class="muted" style="padding:18px 0">Nothing logged yet.</div>';
  const hi = Math.max(...vals, o.target || 0) * 1.12 || 1, bw = (w - L - R) / n, id = 'g' + (++UID), cid = ++UID, c = o.color || '#5ab8ff';
  const Y = v => T + (h - T - B) * (1 - v / hi);
  let s = '<svg viewBox="0 0 ' + w + ' ' + h + '"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c + '"/><stop offset="1" stop-color="' + c + '" stop-opacity=".25"/></linearGradient></defs>';
  s += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + (h - B) + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.1)"/>';
  it.forEach((x, i) => {
    const bx = L + i * bw + bw * 0.18, ww = bw * 0.64;
    if (isNum(x.v) && x.v > 0) s += '<rect x="' + bx.toFixed(1) + '" y="' + Y(x.v).toFixed(1) + '" width="' + ww.toFixed(1) + '" height="' + Math.max(2, h - B - Y(x.v)).toFixed(1) + '" rx="' + Math.min(6, ww / 2).toFixed(1) + '" fill="' + (x.color ? x.color : 'url(#' + id + ')') + '"' + (x.cur ? ' style="filter:drop-shadow(0 0 6px ' + c + ')"' : '') + '/>';
    else s += '<rect x="' + bx.toFixed(1) + '" y="' + (h - B - 3) + '" width="' + ww.toFixed(1) + '" height="3" rx="1.5" fill="rgba(255,255,255,.12)"/>';
    if (n <= 9 || i % 2 === (n - 1) % 2) s += '<text class="ax" x="' + (bx + ww / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle">' + esc(x.label) + '</text>';
  });
  if (o.target) s += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + Y(o.target).toFixed(1) + '" y2="' + Y(o.target).toFixed(1) + '" stroke="rgba(255,255,255,.45)" stroke-dasharray="3 4"/><text class="ax" x="' + (w - R) + '" y="' + (Y(o.target) - 4).toFixed(1) + '" text-anchor="end">typical</text>';
  s += '<line class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.4)" style="display:none"/>';
  CH[cid] = { w, items: it.map((x, i) => ({ x: L + i * bw + bw / 2, text: (x.tip || x.label) + ' · ' + (isNum(x.v) ? (o.fmt || String)(x.v) : 'none') })) };
  return '<div class="chart" data-cid="' + cid + '">' + s + '</svg><div class="tip"></div></div>';
}
const STAGE = { deep: '#7a5cff', rem: '#32d4ff', light: '#5a78d6', awake: '#ffb04a' };
function stageChart(nights) {
  const w = 340, h = 170, L = 4, R = 4, T = 10, B = 22, n = nights.length;
  const hi = Math.max(...nights.map(x => x.deep + x.rem + x.light + x.awake)) * 1.05 || 1, bw = (w - L - R) / n, cid = ++UID;
  const Y = v => T + (h - T - B) * (1 - v / hi);
  let s = '<svg viewBox="0 0 ' + w + ' ' + h + '"><line x1="' + L + '" x2="' + (w - R) + '" y1="' + (h - B) + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.1)"/>';
  nights.forEach((x, i) => {
    const bx = L + i * bw + bw * 0.16, ww = bw * 0.68; let acc = 0;
    ['deep', 'rem', 'light', 'awake'].forEach(k => { const v = x[k]; if (v > 0) { const y1 = Y(acc + v), y0 = Y(acc); s += '<rect x="' + bx.toFixed(1) + '" y="' + y1.toFixed(1) + '" width="' + ww.toFixed(1) + '" height="' + Math.max(1, y0 - y1 - 1).toFixed(1) + '" rx="3" fill="' + STAGE[k] + '"/>'; acc += v; } });
    if (n <= 9 || i % 2 === (n - 1) % 2) s += '<text class="ax" x="' + (bx + ww / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle">' + esc(x.label) + '</text>';
  });
  s += '<line class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.4)" style="display:none"/>';
  CH[cid] = { w, items: nights.map((x, i) => ({ x: L + i * bw + bw / 2, text: x.label + ' · ' + fmtDur(x.deep + x.rem + x.light) + ' (deep ' + fmtDurS(x.deep) + ', REM ' + fmtDurS(x.rem) + ')' })) };
  return '<div class="chart" data-cid="' + cid + '">' + s + '</svg><div class="tip"></div></div><div class="legend"><span><i style="background:' + STAGE.deep + '"></i>Deep</span><span><i style="background:' + STAGE.rem + '"></i>REM</span><span><i style="background:' + STAGE.light + '"></i>Light</span><span><i style="background:' + STAGE.awake + '"></i>Awake</span></div>';
}
function bbCurve(series, color) {
  if (!series || series.length < 3) return '<div class="muted" style="padding:18px 0">Intraday curve not available yet.</div>';
  const w = 340, h = 170, L = 6, R = 6, T = 12, B = 22, t0 = series[0].t, t1 = series[series.length - 1].t, id = 'g' + (++UID), cid = ++UID;
  const X = t => L + (w - L - R) * (t - t0) / (t1 - t0 || 1), Y = v => T + (h - T - B) * (1 - v / 100);
  const xy = series.map(p => [X(p.t), Y(p.v)]), d = smooth(xy);
  let s = '<svg viewBox="0 0 ' + w + ' ' + h + '"><defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + color + '" stop-opacity=".5"/><stop offset="1" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>';
  [0, 25, 50, 75, 100].forEach(v => { s += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="rgba(255,255,255,.06)"/><text class="ax" x="' + (L + 2) + '" y="' + (Y(v) - 3).toFixed(1) + '">' + v + '</text>'; });
  s += '<path d="' + d + ' L' + xy[xy.length - 1][0].toFixed(1) + ',' + (h - B) + ' L' + xy[0][0].toFixed(1) + ',' + (h - B) + ' Z" fill="url(#' + id + ')"/><path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2.5" style="filter:drop-shadow(0 0 5px ' + color + '88)"/>';
  const lp = xy[xy.length - 1]; s += '<circle cx="' + lp[0].toFixed(1) + '" cy="' + lp[1].toFixed(1) + '" r="4.6" fill="' + color + '" stroke="#fff" stroke-width="1.6"/>';
  const first = new Date(t0); const h0 = new Date(t0); h0.setMinutes(0, 0, 0);
  for (let t = h0.getTime() + 3600000; t < t1; t += 3600000) { const dt = new Date(t); if (dt.getHours() % 4 === 0) s += '<text class="ax" x="' + X(t).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle">' + pad(dt.getHours()) + ':00</text>'; }
  s += '<line class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.5)" style="display:none"/>';
  CH[cid] = { w, items: series.filter((p, i) => i % 2 === 0).map(p => ({ x: X(p.t), text: fmtClock(clockMin(p.t)) + ' · ' + p.v })) };
  return '<div class="chart" data-cid="' + cid + '">' + s + '</svg><div class="tip"></div></div>';
}
const ZC = ['#4aa8ff', '#34f5c5', '#ffd24b', '#ff8a3d', '#ff4f6d'];
const zoneStrip = z => { const t = z.reduce((a, b) => a + b, 0) || 1; return '<div class="zones">' + z.map((v, i) => v > 0 ? '<i style="flex:' + (v / t).toFixed(3) + ';background:' + ZC[i] + '"></i>' : '').join('') + '</div>'; };

/* ---------- heart rate zones: the core intensity insights ---------- */
const ZNAME = ['Warm-up', 'Easy', 'Aerobic', 'Threshold', 'Maximum'];
const ZPCT = ['50–60%', '60–70%', '70–80%', '80–90%', '90–100%'];
const fmtZ = v => !v ? '0' : v < 60 ? Math.round(v) + 's' : (v < 600 ? String(Math.round(v / 6) / 10).replace(/\.0$/, '') : String(Math.round(v / 60))) + ' min';
const sumZ = a => a.reduce((t, x) => t + x, 0);
const medOf = arr => { const v = arr.filter(isNum).sort((x, y) => x - y); return v.length ? quant(v, 0.5) : null; };
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
const isStrength = a => CATMAP.gym.includes(a.type);
const hiSec = z => z[3] + z[4];
const isHard = a => !isStrength(a) && (hiSec(a.zones) >= 480 || a.zones[4] >= 180);
function zsum(list) { const z = [0, 0, 0, 0, 0]; list.forEach(a => a.zones.forEach((v, i) => { z[i] += v; })); return z; }
function zoneStats(m, end) {
  const ws = weekStart(end), endu = m.acts.filter(a => !isStrength(a)), rng = (f, t) => endu.filter(a => a.date >= f && a.date <= t);
  const weeks = []; for (let w = 7; w >= 0; w--) { const a = addDays(ws, -7 * w), l = rng(a, addDays(a, 6)); weeks.push({ ws: a, z: zsum(l), n: l.length }); }
  const prev = weeks.slice(0, 7).slice(-4).filter(x => x.n > 0);
  const hards = endu.filter(a => isHard(a) && a.date <= end).sort((x, y) => (x.date < y.date ? 1 : -1));
  const last28 = rng(addDays(end, -27), end);
  return {
    week: zsum(rng(ws, end)), d28: zsum(last28), weeks, nEndu28: last28.length,
    typicalHi: prev.length >= 2 ? medOf(prev.map(x => hiSec(x.z))) : null,
    daysSinceHard: hards.length ? dayDiff(end, hards[0].date) : null,
    medHard: medOf(hards.filter(a => a.date >= addDays(end, -27)).map(a => hiSec(a.zones))),
    strengthWeek: m.acts.filter(a => isStrength(a) && a.date >= ws && a.date <= end).reduce((t, a) => t + (a.dur || 0), 0),
  };
}
function zoneInsights(zs) {
  const z = zs.d28, t = sumZ(z), out = [], pc = v => Math.round(v * 100) + '%';
  if (t < 90 * 60) return [{ ico: '📡', text: 'Collecting endurance sessions. The intensity mix needs about 90 minutes of heart rate data over 4 weeks (you have ' + Math.round(t / 60) + ').' }];
  const low = (z[0] + z[1]) / t, mid = z[2] / t, high = (z[3] + z[4]) / t;
  out.push({ ico: '📊', text: 'Last 4 weeks of endurance: ' + pc(low) + ' easy (Z1–2), ' + pc(mid) + ' in Z3, ' + pc(high) + ' hard (Z4–5). Zone 5 alone: ' + fmtZ(z[4]) + '.' });
  if (mid > 0.3) out.push({ ico: '⚠️', text: pc(mid) + ' of your time sits in Z3. That is hard enough to tire you and too easy to drive the biggest gains. Make easy sessions truly easy and hard ones truly hard.' });
  else if (low < 0.65) out.push({ ico: '⚠️', text: 'Only ' + pc(low) + ' of your endurance time is easy. A common guideline is roughly 75 to 80% in Z1–2, which lets you absorb the hard work.' });
  if (high < 0.08) out.push({ ico: '🎯', text: 'Only ' + fmtZ(z[3] + z[4]) + ' in Z4–5 over 4 weeks. When recovery is green, one interval session a week adds the missing stimulus.' });
  else if (high > 0.25) out.push({ ico: '🔥', text: pc(high) + ' of your time is hard. Above about 20% recovery usually suffers, so watch your verdict closely.' });
  if (out.length === 1) out.push({ ico: '✅', text: 'This is a well-balanced mix. Keep easy days easy.' });
  return out;
}
function prescribe(ev, m) {
  const zs = zoneStats(m, ev.day.date), tier = ev.tier, typical = zs.typicalHi, wkHi = hiSec(zs.week), dsh = zs.daysSinceHard;
  const why = [tier ? 'Recovery verdict: ' + TIERS[tier].name.toLowerCase() : 'Recovery verdict still calibrating'];
  if (dsh != null) why.push(dsh === 0 ? 'Hard session today' : dsh === 1 ? 'Hard session yesterday' : 'Last hard session ' + dsh + ' days ago');
  why.push('Z4–5 this week: ' + fmtZ(wkHi) + (typical != null ? ' (typical ' + fmtZ(typical) + ')' : ''));
  if (zs.week[4] > 0) why.push('Z5 this week: ' + fmtZ(zs.week[4]));
  const target = clamp(Math.round((zs.medHard != null ? zs.medHard : 720) / 60), 8, 24), n = clamp(Math.round(target / 4), 2, 6);
  const B = curBounds();
  const lift = 'Lifting instead? Heart rate understates strength work, so cap it at RPE 7 today.';
  let r;
  if (tier === 'recover') r = { ico: '🛌', head: 'Rest day', short: 'Nothing above Zone 1 today.', lines: ['Rest, or a walk and mobility with heart rate in Z1' + (B ? ' (under ' + B[0] + ' bpm).' : '.'), 'Be asleep by your planned bedtime.'] };
  else if (tier === 'ease') r = { ico: '🌿', head: 'Easy aerobic', short: 'Stay in Z1–Z2 for 30–45 min.', lines: [B ? 'Keep the whole session below ' + B[1] + ' bpm (Z1 to Z2). If you cross it, slow down.' : 'Keep the whole session in Z1 to Z2. If your watch reaches Z3, slow down.', 'Target 30 to 45 minutes.', 'Skip intervals and heavy lifting today.'] };
  else if (tier === 'push' && (dsh == null || dsh >= 2) && !(typical != null && wkHi >= typical * 1.1)) r = { ico: '🔥', head: 'Intensity session', short: n + '×4 min in Z4–5 (' + n * 4 + ' min).', lines: ['10 to 15 min warm-up in Z1 to Z2.', n + ' intervals of 4 min in Z4 to Z5' + (B ? ' (' + B[2] + '+ bpm)' : '') + ', with 3 min easy between. That is about ' + n * 4 + ' min at Z4–5.', 'Cool down 10 min in Z1 to Z2.', 'Stop early if you cannot hold Z4 in the last interval.', lift] };
  else if (tier === 'push') r = { ico: '🎯', head: 'Aerobic quality', short: dsh != null && dsh <= 1 ? 'Hard work is recent. Keep Z4–5 under 5 min.' : 'Z4–5 already at ' + fmtZ(wkHi) + '. Hold intensity.', lines: ['45 to 75 min mostly in Z2' + (B ? ' (' + B[0] + '–' + (B[1] - 1) + ' bpm)' : '') + ', up to 10 min in Z3.', 'Keep Z4–5 under 5 minutes' + (B ? ' (' + B[2] + '+ bpm)' : '') + '.', lift] };
  else r = { ico: tier ? '🎯' : '📡', head: tier ? 'Aerobic session' : 'Train by feel', short: '45–75 min mostly in Z2.', lines: ['Mostly Z2' + (B ? ' (' + B[0] + '–' + (B[1] - 1) + ' bpm)' : '') + '. Up to 10 min in Z3 is fine.', 'Keep Z4–5 under 3 minutes today' + (B ? ' (' + B[2] + '+ bpm)' : '') + '.', lift].concat(tier ? [] : ['Your recovery verdict switches on after ' + RULES.minLive + ' days of data.']) };
  r.why = why; r.zs = zs; r.tier = tier; return r;
}
function zoneMini(z) {
  return '<div class="zgrid">' + z.map((v, i) => '<div' + (i === 4 && v > 0 ? ' class="z5"' : '') + '><b style="color:' + ZC[i] + '">Z' + (i + 1) + '</b> <span class="num">' + fmtZ(v) + '</span></div>').join('') + '</div>';
}
function zoneRows(z) {
  const t = sumZ(z) || 1, mx = Math.max(...z, 1), B = curBounds(), sub = i => (B ? zoneRange(i, B) : ZPCT[i] + ' max HR');
  return '<div class="zrows">' + [4, 3, 2, 1, 0].map(i => '<div class="zr"><b class="zl" style="background:' + ZC[i] + '22;color:' + ZC[i] + '">Z' + (i + 1) + '</b><div class="zn">' + ZNAME[i] + ' <i class="zp">' + sub(i) + '</i></div><div class="zb"><i style="width:' + (z[i] / mx * 100).toFixed(1) + '%;background:' + ZC[i] + ';box-shadow:0 0 10px ' + ZC[i] + '88"></i></div><div class="zv num"><b>' + fmtZ(z[i]) + '</b> <i>' + Math.round(z[i] / t * 100) + '%</i></div></div>').join('') + '</div>';
}
function zoneChart(weeks) {
  const w = 340, h = 180, L = 4, R = 4, T = 10, B = 22, n = weeks.length, cid = ++UID;
  const hi = Math.max(...weeks.map(x => sumZ(x.z)), 60) * 1.05, bw = (w - L - R) / n, Y = v => T + (h - T - B) * (1 - v / hi);
  let s = '<svg viewBox="0 0 ' + w + ' ' + h + '"><line x1="' + L + '" x2="' + (w - R) + '" y1="' + (h - B) + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.1)"/>';
  weeks.forEach((x, i) => {
    const bx = L + i * bw + bw * 0.16, ww = bw * 0.68; let acc = 0;
    x.z.forEach((v, k) => { if (v > 0) { const y1 = Y(acc + v), y0 = Y(acc); s += '<rect x="' + bx.toFixed(1) + '" y="' + y1.toFixed(1) + '" width="' + ww.toFixed(1) + '" height="' + Math.max(1, y0 - y1 - 0.8).toFixed(1) + '" rx="2.5" fill="' + ZC[k] + '"/>'; acc += v; } });
    s += '<text class="ax" x="' + (bx + ww / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle">' + parseInt(x.ws.slice(8), 10) + ' ' + MN[parseInt(x.ws.slice(5, 7), 10) - 1] + '</text>';
  });
  s += '<line class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.4)" style="display:none"/>';
  CH[cid] = { w, items: weeks.map((x, i) => ({ x: L + i * bw + bw / 2, text: 'Week of ' + fmtDate(x.ws) + ' · Z5 ' + fmtZ(x.z[4]) + ', Z4 ' + fmtZ(x.z[3]) + ', total ' + fmtZ(sumZ(x.z)) })) };
  return '<div class="chart" data-cid="' + cid + '">' + s + '</svg><div class="tip"></div></div><div class="legend">' + ZC.map((c, i) => '<span><i style="background:' + c + '"></i>Z' + (i + 1) + '</span>').join('') + '</div>';
}
function intensityCard(i) {
  const m = S.model, ev = S.ev, zs = zoneStats(m, ev.day.date), z = zs.week, hi = hiSec(z);
  const ins = zoneInsights(zs)[0];
  return '<div class="card act tap" style="--i:' + i + '" data-open="zones" role="button"><div class="row"><div class="eyebrow">Time in zones · this week</div><span class="dim">Details ›</span></div>' +
    '<div class="row" style="margin:8px 0 12px;align-items:baseline"><div><span class="big num">' + (z[4] ? fmtZ(z[4]).replace(' min', '') : '0') + '</span><span class="muted"> ' + (z[4] && z[4] >= 60 ? 'min' : '') + ' in Z5</span></div><div class="muted">Z4–5 ' + fmtZ(hi) + (zs.typicalHi != null ? ' · typical ' + fmtZ(zs.typicalHi) : '') + '</div></div>' +
    zoneRows(z) + '<div class="muted" style="margin-top:10px">' + esc(ins.text) + '</div></div>';
}
function zonesFull() {
  const m = S.model, zs = zoneStats(m, S.ev.day.date), ins = zoneInsights(zs), t = sumZ(zs.d28);
  let h = '<div class="card" style="--i:1"><h3>Last 4 weeks · endurance</h3>' + zoneRows(zs.d28) + '</div>';
  h += '<div class="card" style="--i:2"><h3>Minutes per week</h3>' + zoneChart(zs.weeks) + '<div class="muted" style="margin-top:8px">Run, ride, swim and walk sessions. Gym sessions are left out because heart rate understates lifting effort' + (zs.strengthWeek ? ' (' + fmtDur(zs.strengthWeek) + ' of strength this week)' : '') + '.</div></div>';
  h += '<div class="card" style="--i:3"><h3>What your mix says</h3>' + ins.map(x => '<div class="ins"><span>' + x.ico + '</span><div>' + esc(x.text) + '</div></div>').join('') + '</div>';
  h += zonesInfoCard();
  return h;
}
function calib(m) {
  const o = { n: 0, max1: 0, max30: 0, b: {}, d: {} };
  Object.keys(m.hr || {}).forEach(id => {
    const a = m.acts.find(x => String(x.id) === String(id)); if (!a || isStrength(a)) return;
    const h = m.hr[id]; o.n++; o.max1 = Math.max(o.max1, h.max || 0); o.max30 = Math.max(o.max30, h.max30 || 0);
    ['300', '600', '1200', '1800', '3600'].forEach(k => { if (h.best && h.best[k] && h.best[k] > (o.b[k] || 0)) { o.b[k] = h.best[k]; o.d[k] = a.date; } });
  });
  return o;
}
function calibCard() {
  const c = calib(S.model), f = v => (v ? Math.round(v) : '–');
  if (!c.n) return '<div class="card why" style="--i:1.6"><h3>Zone calibration</h3>Per-second heart rate has not arrived yet. It appears after the updated pipeline has processed your sessions.</div>';
  let h = '<div class="card" style="--i:1.6"><h3>Zone calibration · ' + c.n + ' sessions</h3><div class="stats3"><div><b>' + f(c.max30) + '</b><span>Max 30 s</span></div><div><b>' + f(c.b['300']) + '</b><span>Best 5 min</span></div><div><b>' + f(c.b['1200']) + '</b><span>Best 20 min</span></div></div>';
  h += '<div class="ins"><span>🫀</span><div>Highest single reading ' + c.max1 + ' bpm, against a configured max of ' + MAXHR + '. Wrist sensors can spike, so a clean maximal effort is the real test.</div></div>';
  if (c.b['1200']) h += '<div class="ins"><span>🎯</span><div>If your best 20 minutes (' + f(c.b['1200']) + ' bpm on ' + fmtDate(c.d['1200']) + ') was an all-out effort, threshold is about <b>' + Math.round(c.b['1200'] - 5) + ' to ' + Math.round(c.b['1200']) + ' bpm</b>. Zones currently assume ' + LTHR + '.</div></div>';
  return h + '<div class="ins"><span>⚙️</span><div>Active definition: <b>' + esc(zsel().name) + '</b>. Change it in Settings.</div></div></div>';
}
function zonesInfoCard() {
  const set = zsel(), B = set.bounds, zi = S.model.zinfo || { nHr: 0, n: 0 };
  const rows = ZNAME.map((nme, i) => '<b style="color:' + ZC[i] + '">Z' + (i + 1) + '</b> ' + nme + ' · ' + (B ? zoneRange(i, B) : ZPCT[i] + ' of max HR')).join('<br>');
  return '<div class="card why" style="--i:4"><h3>The zones</h3><b>' + esc(set.name) + '</b> · ' + esc(set.note) + '<br><br>' + rows + '<br><br>' + (B ? 'Minutes come from your per-second heart rate for ' + zi.nHr + ' of ' + zi.n + ' sessions' + (zi.nHr < zi.n ? ' (the rest use Garmin zones until the pipeline has processed them)' : '') + '. Change the definition in Settings.' : 'These are the zones your watch recorded, which differ by sport.') + '</div>';
}
function sheetZones() { return { title: 'Intensity', html: '<div class="stack">' + zonesFull() + '</div>' }; }
function sheetRx() {
  const r = prescribe(S.ev, S.model), ins = zoneInsights(r.zs)[1] || zoneInsights(r.zs)[0];
  return { title: "Today's session", html: '<div class="stack"><div class="card" style="--i:0"><div class="pl"><div class="ico" style="font-size:24px">' + r.ico + '</div><div><b style="font-size:22px">' + r.head + '</b><div class="muted">' + esc(r.short) + '</div></div></div><div class="hr"></div>' + r.lines.map(l => '<div class="ins"><span>•</span><div>' + esc(l) + '</div></div>').join('') + '</div>' +
    '<div class="card" style="--i:1"><h3>Why this</h3>' + r.why.map(l => '<div class="ins"><span>→</span><div>' + esc(l) + '</div></div>').join('') + '<div class="ins"><span>→</span><div>' + esc(ins.text) + '</div></div></div>' +
    '<div class="card why" style="--i:2"><h3>How this is built</h3>The recovery verdict sets how hard you can go. Your own zone history sets the targets: your typical weekly Z4–5 time, when your last hard session was, and how many minutes in Z4–5 you usually do on hard days. The patterns (hard days spaced about 48 hours apart, mostly easy volume) are common endurance training practice. Your RPE logs will show over time how well the plan fits you.</div></div>' };
}
function sheetAct(id) {
  const m = S.model, a = m.acts.find(x => String(x.id) === String(id)); if (!a) return null;
  const z = a.zones, t = sumZ(z), hi = hiSec(z), rs = rpeOf(m, a.id), ft = rs ? feltText(m, rs) : null;
  let kind;
  if (isStrength(a)) kind = 'Strength session. Heart rate understates lifting effort, so treat these zones as a rough guide only.';
  else if (!t) kind = 'No heart rate zone data was recorded for this session.';
  else if (hi >= 480 || z[4] >= 180) kind = 'Intensity session: ' + fmtZ(hi) + ' in Z4–5, including ' + fmtZ(z[4]) + ' in Z5.';
  else if ((z[0] + z[1]) / t >= 0.8) kind = 'Easy aerobic session: ' + Math.round((z[0] + z[1]) / t * 100) + '% in Z1–2.';
  else if (z[2] / t >= 0.4) kind = 'Gray-zone session: ' + Math.round(z[2] / t * 100) + '% in Z3. Too hard to count as easy, too easy to count as a hard day.';
  else kind = 'Mixed session: ' + Math.round((z[0] + z[1]) / t * 100) + '% easy, ' + Math.round(z[2] / t * 100) + '% in Z3, ' + Math.round(hi / t * 100) + '% in Z4–5.';
  return { title: actLabel(a), html: '<div class="stack"><div class="card" style="--i:0"><div class="t" style="display:flex;gap:12px;align-items:center"><div class="em" style="width:46px;height:46px;border-radius:15px;display:grid;place-items:center;font-size:23px;background:rgba(122,124,255,.2)">' + (ACT_EMOJI[a.type] || '⚡') + '</div><div><b style="font-size:17px">' + esc(actLabel(a)) + '</b><div class="dim">' + fmtDate(a.date) + '</div></div></div><div class="stats3"><div><b>' + fmtDur(a.dur) + '</b><span>Time</span></div><div><b>' + (a.avgHr ? Math.round(a.avgHr) : '–') + '</b><span>Avg HR</span></div><div><b>' + (a.maxHr ? Math.round(a.maxHr) : '–') + '</b><span>Max HR</span></div></div></div>' +
    '<div class="card" style="--i:1"><h3>Time in zones</h3>' + zoneStrip(z) + '<div style="height:12px"></div>' + zoneRows(z) + '<div class="muted" style="margin-top:12px">' + esc(kind) + '</div><div class="dim" style="margin-top:8px">' + (a.zsrc === 'hr' ? 'Zones from per-second heart rate · ' + esc(zsel().name) : 'Zones as recorded by your watch') + '</div></div>' +
    '<div class="card" style="--i:2"><div class="stats3"><div><b>' + a.load + '</b><span>HR load</span></div><div><b>' + (rs ? rs.entry.rpe : '–') + '</b><span>RPE</span></div><div><b>' + (rs ? rs.srpe : '–') + '</b><span>RPE load</span></div></div>' + (ft ? '<div style="margin-top:10px"><span class="delta ' + ft.cls + '">' + ft.text + '</span></div>' : '') + (!rs ? '<div class="muted" style="margin-top:10px">No RPE matched to this session.</div>' : '') + '</div></div>' };
}

function bindCharts(root) {
  $$('.chart', root).forEach(el => {
    const meta = CH[el.dataset.cid]; if (!meta) return;
    const tip = $('.tip', el), cur = $('.cur', el), svg = $('svg', el);
    const move = e => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * meta.w / r.width;
      let best = 0, bd = 1e9; meta.items.forEach((it, i) => { const d = Math.abs(it.x - px); if (d < bd) { bd = d; best = i; } });
      const it = meta.items[best]; el.classList.add('hot');
      if (cur) { cur.setAttribute('x1', it.x); cur.setAttribute('x2', it.x); cur.style.display = ''; }
      tip.textContent = it.text; tip.style.left = clamp(it.x * r.width / meta.w, 70, r.width - 70) + 'px';
    };
    const off = () => { el.classList.remove('hot'); if (cur) cur.style.display = 'none'; };
    el.addEventListener('pointerdown', move); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', off); el.addEventListener('pointerleave', off); el.addEventListener('pointercancel', off);
  });
}

/* ================= icons ================= */
const IC = (p, vb) => '<svg viewBox="' + (vb || '0 0 24 24') + '">' + p + '</svg>';
const ICON = {
  today: IC('<path d="M3 12h4l2-6 4 12 2-6h6"/>'),
  heart: IC('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
  moon: IC('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>'),
  plus: IC('<path d="M12 5v14M5 12h14"/>'),
  plan: IC('<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'),
  bolt: IC('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'),
  refresh: IC('<path d="M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4"/>'),
  gear: IC('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  x: IC('<path d="M6 6l12 12M18 6 6 18"/>'),
};
const TRGB = { push: '52,245,197', normal: '90,184,255', ease: '255,170,70', recover: '255,95,141' };
const ACT_EMOJI = { running: '🏃', trail_running: '🏃', treadmill_running: '🏃', cycling: '🚴', indoor_cycling: '🚴', road_biking: '🚴', walking: '🚶', hiking: '🥾', strength_training: '🏋️', other: '🏋️', uncategorized: '🏋️', fitness_equipment: '🏋️', swimming: '🏊', lap_swimming: '🏊', yoga: '🧘' };
const actLabel = a => (a.name && !/^(other|activity|untitled|uncategorized|gym ?& ?fitness equipment|fitness equipment)$/i.test(a.name.trim())) ? a.name : (a.type === 'other' || a.type === 'uncategorized' || a.type === 'fitness_equipment') ? 'Gym' : a.type.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

/* ================= state & render ================= */
const S = { mode: 'login', tab: 'today', model: null, ev: null, plan: null, i: 0, source: '', loading: false, err: '', demo: null, sheet: null };
const root = $('#app');

function setModel(m, source) {
  S.model = m; S.source = source; applyZones(m); enrich(m);
  if (m.days.length) { S.i = readinessIndex(m); S.ev = evaluate(m, S.i); S.plan = makePlan(m, S.i, S.ev); } else { S.ev = null; S.plan = null; }
  if (S.mode === 'app') renderView(); else mountApp();
}
function toast(t) { const el = $('.toast'); if (!el) return; el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200); }

function mountApp() {
  S.mode = 'app';
  root.innerHTML = '<div class="ptr">Pull to refresh</div><div class="scroll" id="scroll"></div>' +
    '<nav class="tabbar">' + [['today', 'Today', ICON.today], ['recovery', 'Recovery', ICON.heart], ['sleep', 'Sleep', ICON.moon], ['training', 'Training', ICON.bolt], ['plan', 'Plan', ICON.plan]].map(t => '<button data-tab="' + t[0] + '">' + t[2] + '<span>' + t[1] + '</span></button>').join('') + '</nav>' +
    '<div class="sheet" id="sheet"><div class="dim-bg" data-act="close"></div><div class="panel"><div class="grab"><i></i></div><div class="shead"><h2></h2><button class="ibtn" data-act="close" aria-label="Close">' + ICON.x + '</button></div><div class="sbody"></div></div></div><div class="toast"></div>';
  bindGestures();
  renderView();
}
function renderView() {
  const sc = $('#scroll'); if (!sc) return;
  const keep = sc.scrollTop;
  $$('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  let h;
  if (!S.model) h = header('Pulse', 'Loading your data') + '<div class="stack"><div class="skel"></div><div class="skel" style="height:150px"></div><div class="skel"></div></div>';
  else if (!S.ev) h = header('Pulse', '') + '<div class="card empty"><b>No data came back</b><p>Either the garmin-pull workflow has not stored data yet, or your login email does not match the access policy in Supabase' + (auth.s && auth.s.email ? ' (you are signed in as ' + esc(auth.s.email) + ')' : '') + '. Check Settings, then the policy emails in the SQL editor.</p></div>';
  else h = ({ today: viewToday, recovery: viewRecovery, sleep: viewSleep, training: viewTraining, plan: viewPlan }[S.tab] || viewToday)();
  sc.innerHTML = h; sc.scrollTop = keep; post(sc);
}
function post(el) {
  bindCharts(el);
  const q1 = $('#lg-search', el); if (q1 && q1.value) filterList('#lg-exlist', q1.value);
  const q2 = $('#lg-ssearch', el); if (q2 && q2.value) filterList('#lg-stlist', q2.value);
  $$('canvas[data-body3d]', el).forEach(cv => { try { initBody3D(cv); } catch (e) { /* drawing is optional */ } });
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) $$('.cn', el).forEach(n => {
    const to = parseFloat(n.dataset.count), t0 = performance.now();
    (function f(t) { const k = clamp((t - t0) / 800, 0, 1), e = 1 - Math.pow(1 - k, 3); n.textContent = Math.round(to * e); if (k < 1) requestAnimationFrame(f); })(t0);
  });
}
function setTab(t) { S.tab = t; renderView(); $('#scroll').scrollTo({ top: 0 }); }

function header(title, sub) {
  const hr = new Date().getHours(), g = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  let b = '';
  if (S.source === 'demo') b += '<div class="banner demo">Demo data. Nothing here is real.</div>';
  if (S.err) b += '<div class="banner">Could not refresh (' + esc(S.err) + '). Showing saved data.</div>';
  return '<div class="top"><div><h1>' + esc(title === 'greet' ? g : title) + '</h1><small>' + esc(sub) + '</small></div><div class="acts"><button class="ibtn plus" data-act="openlog" aria-label="Log workout">' + ICON.plus + '</button><button class="ibtn' + (S.loading ? ' spin' : '') + '" data-act="refresh" aria-label="Refresh">' + ICON.refresh + '</button><button class="ibtn" data-open="settings" aria-label="Settings">' + ICON.gear + '</button></div></div>' + b;
}
const syncText = () => { const d = new Date(S.model.built); return 'synced ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const seriesFor = (key, n) => { const def = SIGK[key], get = def.base ? def.base : d => def.val(d, null); return S.model.days.slice(Math.max(0, S.i - n + 1), S.i + 1).map(get); };
const bandOf = sg => (sg.base.n >= RULES.minBase && sg.scale) ? [sg.base.med - sg.scale, sg.base.med + sg.scale] : null;

function deltaPill(sg) {
  if (sg.delta == null) return '<span class="delta">building baseline</span>';
  const d = sg.def, a = Math.abs(sg.delta);
  if (a < d.floor * 0.25) return '<span class="delta">on usual</span>';
  const t = d.key === 'sleep' ? fmtDur(a) : d.key === 'resp' ? a.toFixed(1) : String(Math.round(a));
  const cls = sg.status === 'bad' ? 'bad' : sg.status === 'flag' ? 'warn' : sg.z <= -0.5 ? 'up' : '';
  return '<span class="delta ' + cls + '">' + (sg.delta > 0 ? '▲' : '▼') + ' ' + t + ' vs usual</span>';
}
function tile(key, i) {
  const sg = S.ev.sigs.find(x => x.key === key), d = sg.def, v = sg.value;
  const label = d.label, unit = key === 'stress' ? 'yesterday' : d.unit;
  const val = v == null ? '<span class="muted">–</span>' : key === 'sleep' ? '<span>' + fmtDur(v) + '</span>' : '<span class="cn" data-count="' + Math.round(v) + '">' + Math.round(v) + '</span>' + (unit ? '<small>' + unit + '</small>' : '');
  return '<button class="card tile tap" style="--i:' + i + '" data-open="' + key + '"><div class="eyebrow">' + label + '</div><div class="val num">' + val + '</div>' + deltaPill(sg) + spark(seriesFor(key, 14), { band: bandOf(sg), color: d.color }) + '</button>';
}

/* ---------- hero ---------- */
function hero(ev) {
  const cal = ev.state === 'calibrating', T = ev.tier ? TIERS[ev.tier] : null;
  const R = 96; let ring = '';
  if (cal) {
    const f = clamp(ev.nBase / RULES.minLive, 0.03, 1), a1 = Math.min(359.9, 360 * f), len = (R * a1 * Math.PI / 180).toFixed(1);
    ring = '<svg viewBox="0 0 240 240"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5ab8ff"/><stop offset="1" stop-color="#b07bff"/></linearGradient></defs><circle class="track" cx="120" cy="120" r="' + R + '"/><path class="seg" d="' + arcPath(120, 120, R, 0, a1) + '" style="--len:' + len + ';--k:0;stroke:url(#cg);filter:drop-shadow(0 0 8px rgba(140,130,255,.7))"/></svg>' +
      '<div class="ringc"><div class="eyebrow">Learning you</div><div class="tier num" style="font-size:40px">Day ' + ev.nBase + '</div><div class="tiersub">of ' + RULES.minLive + ' to unlock your verdict</div></div>';
  } else {
    let segsH = '';
    ev.core.forEach((sg, k) => {
      const a0 = k * 90 + 6, a1 = a0 + 78, len = (R * 78 * Math.PI / 180).toFixed(1), cls = sg.status === 'flag' ? 'flag' : sg.status === 'bad' ? 'bad' : sg.status === 'ok' ? 'ok' : 'none';
      segsH += '<path class="track" d="' + arcPath(120, 120, R, a0, a1) + '"/><path class="seg ' + cls + '" d="' + arcPath(120, 120, R, a0, a1) + '" style="--len:' + len + ';--k:' + k + '"/>';
    });
    ring = '<svg viewBox="0 0 240 240">' + segsH + '</svg><div class="ringc"><div class="eyebrow">Recovery</div><div class="tier">' + T.name + '</div><div class="tiersub">' + (ev.state === 'preview' ? 'Early read · low confidence' : T.sub) + '</div></div>';
  }
  const chips = ev.core.map(sg => {
    const cls = cal ? '' : sg.status === 'flag' ? 'flag' : sg.status === 'bad' ? 'bad' : sg.status === 'ok' ? 'ok' : '';
    const v = sg.value == null ? '–' : sg.key === 'sleep' ? fmtDurS(sg.value) : sg.def.fmt(sg.value);
    return '<span class="chip" data-open="' + sg.key + '"><i class="dot ' + cls + '"></i>' + sg.def.short + ' ' + v + '</span>';
  }).join('');
  const conf = ev.state === 'preview' ? '<div class="chip conf">Preview · low confidence · day ' + ev.nBase + ' of ' + RULES.minLive + '</div>' : ev.state === 'live' ? '<div class="chip conf">Live · baseline of ' + Math.min(ev.nBase, RULES.window) + ' days</div>' : '';
  return '<div class="card hero tap ' + (cal ? 't-calib' : T.cls) + '" style="--i:1" data-open="verdict" role="button"><div class="ringwrap">' + ring + '</div><div class="reason">' + esc(ev.reason) + '</div><div class="chips">' + chips + '</div>' + conf + '</div>';
}

/* ---------- today ---------- */
function viewToday() {
  const m = S.model, ev = S.ev, p = S.plan, T = ev.tier ? TIERS[ev.tier] : null;
  const noSleep = new Date().getHours() >= 6 && !m.days.some(d => d.date === todayISO() && d.sleep);
  let h = header('greet', fmtDate(ev.day.date) + ' · ' + syncText()) + (noSleep ? '<div class="banner">Last night\'s sleep has not arrived yet. Open Garmin Connect to sync your watch. The pipeline picks it up on its next run, and pulling to refresh here only reloads what is already stored.</div>' : '') + '<div class="stack">' + hero(ev);
  const rx = prescribe(ev, m);
  h += '<div class="grid2"><div class="card sug tap" data-open="rx" role="button" style="--i:2;--tr:' + (T ? TRGB[ev.tier] : '122,155,255') + '"><div class="ico">' + rx.ico + '</div><div><b>' + rx.head + '</b><p>' + esc(rx.short) + '</p></div></div>';
  const F = ev.focus ? FOCUS[ev.focus] : null;
  h += '<div class="card sug" style="--i:3;--tr:155,123,255"><div class="ico">🧠</div><div><b>Focus: ' + (F ? F.name : '–') + '</b><p>' + (F ? F.body : 'Needs a night of sleep and a Body Battery reading.') + '</p></div></div></div>';
  h += '<div class="grid2">' + tile('rhr', 4) + tile('sleep', 5) + tile('bb', 6) + tile('stress', 7) + '</div>';
  h += intensityCard(7.5);
  h += crewCard(7.6);
  // load
  const w = ev.week, items = []; for (let k = 13; k >= 0; k--) { const dt = addDays(ev.day.date, -k); items.push({ label: String(parseInt(dt.slice(8), 10)), v: m.loadBy[dt] || 0, tip: fmtDay(dt), cur: dt === ev.day.date }); }
  h += '<div class="card act tap" style="--i:8" data-tab="training" role="button"><div class="row"><div class="eyebrow">Training load · this week</div><span class="dim">Details ›</span></div><div class="row" style="margin-top:8px;align-items:baseline"><div class="big num">' + w.done + '</div><div class="muted">' + (w.target ? 'typical week ' + w.target : 'typical week unlocks after 2 full weeks') + '</div></div>' +
    (w.target ? '<div class="bar"><i style="width:' + clamp(w.done / w.target * 100, 2, 100) + '%"></i></div>' : '') +
    barChart({ items, h: 92, color: '#7a7cff', fmt: v => Math.round(v) + ' load' }) + '</div>';
  // plan
  h += '<div class="card act tap" style="--i:9" data-open="plan" role="button"><div class="eyebrow" style="margin-bottom:10px">Plan ahead</div>' +
    '<div class="pl"><div class="ico">🌙</div><div><b>' + (p.bed != null ? 'Asleep by ' + fmtClock(p.bed) : 'Learning your sleep pattern') + '</b><div class="muted">' + (p.bed != null ? 'for ' + fmtDur(p.target) + ' · wake around ' + fmtClock(p.wake) : 'Needs about ' + RULES.minBase + ' nights of data') + '</div></div></div><div class="hr"></div>' +
    '<div class="pl"><div class="ico">📈</div><div><b>' + (p.week.target ? Math.max(0, p.week.target - p.week.done) + ' load points left' : 'Weekly budget not ready') + '</b><div class="muted">' + (p.week.target ? 'before you pass a typical week' : 'Appears after 2 full weeks of training') + '</div></div></div></div>';
  // last activity
  const a = m.acts[0];
  if (a) h += '<div class="card act tap" style="--i:10" data-open="act:' + a.id + '" role="button"><div class="eyebrow" style="margin-bottom:10px">Latest session</div><div class="t"><div class="em">' + (ACT_EMOJI[a.type] || '⚡') + '</div><div><div class="nm">' + esc(actLabel(a)) + '</div><div class="dim">' + fmtDate(a.date) + '</div></div></div>' +
    '<div class="stats3"><div><b>' + fmtDur(a.dur) + '</b><span>Time</span></div><div><b>' + (a.avgHr ? Math.round(a.avgHr) : '–') + '</b><span>Avg HR</span></div><div><b>' + a.load + '</b><span>Load</span></div></div>' + zoneStrip(a.zones) + zoneMini(a.zones) + (function () { const rs = rpeOf(m, a.id); if (!rs) return ''; const ft = feltText(m, rs); return '<div class="chips" style="justify-content:flex-start;margin-top:12px"><span class="chip">RPE ' + rs.entry.rpe + '</span>' + (ft ? '<span class="chip">' + ft.text + '</span>' : '') + '</div>'; })() + '</div>';
  h += '</div><div class="foot">Rules v' + RULES.version + ' are hypotheses, not medical advice. <button data-open="verdict">How it works</button></div>';
  return h;
}

/* ---------- recovery ---------- */
function viewRecovery() {
  const ev = S.ev;
  let h = header('Recovery', 'Your signals against your own normal') + '<div class="stack">';
  SIG.forEach((d, i) => {
    const sg = ev.sigs.find(x => x.key === d.key), b = sg.base, band = bandOf(sg);
    const val = sg.value == null ? '–' : d.fmt(sg.value);
    const cls = sg.status === 'flag' ? 'flag' : sg.status === 'bad' ? 'bad' : sg.status === 'ok' ? 'ok' : '';
    const usual = band ? 'usual ' + d.fmt(b.med) + ' (' + d.fmt(Math.max(0, band[0])) + ' to ' + d.fmt(band[1]) + ')' : 'building baseline';
    h += '<button class="card tap" style="--i:' + (i + 1) + '" data-open="' + d.key + '"><div class="sig"><div><div class="eyebrow"><i class="dot ' + cls + '" style="display:inline-block;margin-right:7px"></i>' + (d.key === 'stress' ? 'Stress · yesterday' : d.label) + '</div><div class="v num" style="margin-top:6px">' + val + '<small>' + d.unit + '</small></div><div class="dim" style="margin-top:2px">' + usual + '</div></div><div>' + spark(seriesFor(d.key, 21), { band, color: d.color }) + '</div></div></button>';
  });
  return h + '</div><div class="foot"><button data-open="verdict">How your verdict is calculated</button></div>';
}

/* ---------- sleep ---------- */
function miniRing(frac, color, text, sub) {
  const r = 46, C = 2 * Math.PI * r, f = clamp(frac, 0, 1);
  return '<div style="position:relative;width:120px;height:120px;flex:0 0 120px"><svg viewBox="0 0 120 120" width="120" height="120"><circle cx="60" cy="60" r="' + r + '" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="10"/><circle cx="60" cy="60" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + (C * f).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 60 60)" style="filter:drop-shadow(0 0 6px ' + color + ')"/></svg><div style="position:absolute;inset:0;display:grid;place-items:center;text-align:center"><div><b class="num" style="font-size:19px">' + text + '</b><div class="dim">' + sub + '</div></div></div></div>';
}
const stageStrip = s => { const t = s.deep + s.rem + s.light + s.awake || 1; return '<div class="zones">' + ['deep', 'rem', 'light', 'awake'].map(k => s[k] > 0 ? '<i style="flex:' + (s[k] / t).toFixed(3) + ';background:' + STAGE[k] + '"></i>' : '').join('') + '</div>'; };
function viewSleep() {
  const m = S.model, nights = m.days.filter(d => d.sleep).slice(-14), d = m.days[S.i].sleep ? m.days[S.i] : nights[nights.length - 1];
  let h = header('Sleep', d ? 'Night ending ' + fmtDate(d.date) : 'No sleep recorded yet') + '<div class="stack">';
  if (!d) return h + '<div class="card empty">Wear the watch tonight and sleep data will appear here.</div></div>';
  const s = d.sleep, tgt = S.plan.target || 8 * 3600;
  h += '<div class="card" style="--i:1"><div class="row" style="gap:16px;align-items:center">' + miniRing(s.total / tgt, '#7a5cff', fmtDur(s.total), 'of ' + fmtDurS(tgt)) + '<div style="flex:1" class="kv">' +
    '<span class="dim">Bedtime</span><b>' + fmtClock(s.bedMin) + '</b><span class="dim">Wake</span><b>' + fmtClock(s.wakeMin) + '</b><span class="dim">Deep</span><b>' + fmtDur(s.deep) + '</b><span class="dim">REM</span><b>' + fmtDur(s.rem) + '</b><span class="dim">Light</span><b>' + fmtDur(s.light) + '</b><span class="dim">Awake</span><b>' + fmtDur(s.awake) + '</b></div></div>' + '<div style="margin-top:14px">' + stageStrip(s) + '</div>' +
    '<div class="legend"><span><i style="background:' + STAGE.deep + '"></i>Deep</span><span><i style="background:' + STAGE.rem + '"></i>REM</span><span><i style="background:' + STAGE.light + '"></i>Light</span><span><i style="background:' + STAGE.awake + '"></i>Awake</span></div></div>';
  h += '<div class="card" style="--i:2"><h3>Last ' + nights.length + ' nights</h3>' + stageChart(nights.map(x => ({ label: String(parseInt(x.date.slice(8), 10)), deep: x.sleep.deep, rem: x.sleep.rem, light: x.sleep.light, awake: x.sleep.awake }))) + '</div>';
  const bed = nights.map(x => x.sleep.bedRel).filter(isNum);
  if (bed.length >= RULES.minBase) {
    const mu = avg(bed), sd = Math.sqrt(avg(bed.map(x => (x - mu) * (x - mu)))), lab = sd < 30 ? 'Very consistent' : sd < 60 ? 'Moderately consistent' : 'Irregular';
    h += '<div class="card" style="--i:3"><h3>Bedtime consistency</h3><div class="row" style="align-items:baseline"><div class="big num">±' + Math.round(sd) + '<span class="muted" style="font-size:16px"> min</span></div><div class="muted">' + lab + '</div></div><div class="muted" style="margin-top:8px">Typical bedtime ' + fmtClock(mu + 720) + '. A steady bedtime is one of the cheapest recovery levers you have.</div></div>';
  }
  const last7 = nights.slice(-7).map(x => x.sleep.total), a7 = avg(last7);
  if (a7 != null) h += '<div class="card" style="--i:4"><h3>7 night average</h3><div class="row" style="align-items:baseline"><div class="big num">' + fmtDur(a7) + '</div><div class="muted">' + (a7 >= tgt ? 'at or above your target' : fmtDur(tgt - a7) + ' under your target') + '</div></div></div>';
  return h + '</div>';
}

/* ---------- training ---------- */
function viewTraining() {
  const m = S.model, ev = S.ev, curWs = weekStart(ev.day.date), items = [];
  for (let w = 7; w >= 0; w--) { const a = addDays(curWs, -7 * w), b = addDays(a, 6); let s = 0; for (const k in m.loadBy) if (k >= a && k <= b) s += m.loadBy[k]; items.push({ label: parseInt(a.slice(8), 10) + ' ' + MN[parseInt(a.slice(5, 7), 10) - 1], v: Math.round(s), tip: 'Week of ' + fmtDate(a), cur: w === 0 }); }
  let h = header('Training', ev.week.done + ' load this week') + '<div class="stack">';
  h += '<div class="card" style="--i:1"><h3>Weekly load</h3>' + barChart({ items, h: 160, color: '#7a7cff', target: ev.week.target, fmt: v => v + ' load' }) + '<div class="muted" style="margin-top:8px">Load = minutes in each heart rate zone multiplied by the zone number (Edwards method). Your own pattern matters more than the absolute number.</div></div>';
  h += '<div class="card" style="--i:1.5"><h3>Intensity · endurance</h3>' + (function () { const zs = zoneStats(m, ev.day.date); return zoneRows(zs.d28) + '<div style="height:12px"></div>' + zoneChart(zs.weeks) + '<div style="margin-top:10px">' + zoneInsights(zs).map(x => '<div class="ins"><span>' + x.ico + '</span><div>' + esc(x.text) + '</div></div>').join('') + '</div>'; })() + '</div>';
  h += sessionsCard(1.6);
  h += calibCard();
  h += muscleCard();
  h += liftCard();
  h += liftProgressCard();
  h += recordsCard();
  h += capsCard();
  h += rpeCard();
  const vo = m.days.filter(d => isNum(d.vo2));
  if (vo.length >= 2) h += '<div class="card" style="--i:2"><div class="row"><div><div class="eyebrow">VO₂ max</div><div class="big num" style="margin-top:6px">' + vo[vo.length - 1].vo2 + '</div></div><div style="width:150px">' + spark(vo.map(d => d.vo2), { color: '#34f5c5' }) + '</div></div></div>';
  h += '<div class="card" style="--i:3"><h3>Recent sessions</h3>';
  if (!m.acts.length) h += '<div class="muted">No sessions recorded yet.</div>';
  m.acts.slice(0, 12).forEach((a, i) => {
    h += (i ? '<div class="hr"></div>' : '') + '<div class="act tap" data-open="act:' + a.id + '" role="button"><div class="t"><div class="em">' + (ACT_EMOJI[a.type] || '⚡') + '</div><div style="flex:1"><div class="nm">' + esc(actLabel(a)) + '</div><div class="dim">' + fmtDate(a.date) + '</div></div><div class="num" style="text-align:right"><b>' + a.load + '</b><div class="dim">load</div></div></div>' +
      '<div class="muted" style="margin-top:8px">' + fmtDur(a.dur) + (a.dist ? ' · ' + (a.dist / 1000).toFixed(1) + ' km' : '') + (a.avgHr ? ' · avg ' + Math.round(a.avgHr) + ' bpm' : '') + (function () { const rs = rpeOf(m, a.id); if (!rs) return ''; const ft = feltText(m, rs); return ' · <b style="color:#fff">RPE ' + rs.entry.rpe + '</b>' + (ft ? ' <span class="delta ' + ft.cls + '" style="margin:0 0 0 4px">' + ft.text + '</span>' : ''); })() + '</div>' + zoneStrip(a.zones) + zoneMini(a.zones) + '</div>';
  });
  h += '</div>';
  return h + '</div>';
}

/* ================= sheets ================= */
function sheetSignal(key) {
  const def = SIGK[key], ev = S.ev, sg = ev.sigs.find(x => x.key === key), m = S.model, band = bandOf(sg);
  const days = m.days.slice(Math.max(0, S.i - 29), S.i + 1), get = def.base ? def.base : d => def.val(d, null);
  const pts = days.map(d => { const v = get(d); return { label: fmtDay(d.date), v: isNum(v) ? v : null, flag: !!(band && isNum(v) && def.worse * (v - sg.base.med) / sg.scale >= RULES.zFlag) }; });
  const vals = pts.map(p => p.v).filter(isNum), a7 = avg(days.slice(-7).map(get));
  const best = vals.length ? (def.worse > 0 ? Math.min(...vals) : Math.max(...vals)) : null, worst = vals.length ? (def.worse > 0 ? Math.max(...vals) : Math.min(...vals)) : null;
  const f = v => (v == null ? '–' : def.fmt(v)), cls = sg.status === 'flag' ? 'flag' : sg.status === 'bad' ? 'bad' : sg.status === 'ok' ? 'ok' : '';
  let h = '<div class="stack"><div class="card" style="--i:0"><div class="row"><div><div class="eyebrow"><i class="dot ' + cls + '" style="display:inline-block;margin-right:7px"></i>' + (key === 'stress' ? 'Yesterday' : 'Latest') + '</div><div class="big num" style="margin-top:8px">' + f(sg.value) + '<span class="muted" style="font-size:16px"> ' + def.unit + '</span></div></div><div style="text-align:right">' + deltaPill(sg) + '<div class="dim" style="margin-top:6px">' + (band ? 'usual ' + f(sg.base.med) + ' (' + f(Math.max(0, band[0])) + ' to ' + f(band[1]) + ')' : 'baseline building') + '</div></div></div></div>';
  h += '<div class="card" style="--i:1"><h3>Last ' + pts.length + ' days</h3>' + lineChart({ pts, band, med: band ? sg.base.med : null, fmt: f, ax: def.ax, color: def.color }) + '<div class="legend"><span><i style="background:rgba(52,245,197,.4)"></i>Your normal range</span><span><i style="background:#ffc24b"></i>Flagged day</span></div></div>';
  h += '<div class="card" style="--i:2"><div class="stats3"><div><b>' + f(a7) + '</b><span>7d avg</span></div><div><b>' + f(sg.base.med) + '</b><span>Usual</span></div><div><b>' + f(worst) + '</b><span>Worst</span></div></div></div>';
  if (key === 'sleep') {
    const nights = days.filter(d => d.sleep).slice(-14);
    h += '<div class="card" style="--i:3"><h3>Sleep stages</h3>' + stageChart(nights.map(x => ({ label: String(parseInt(x.date.slice(8), 10)), deep: x.sleep.deep, rem: x.sleep.rem, light: x.sleep.light, awake: x.sleep.awake }))) + '</div>';
  }
  if (key === 'bb') {
    const withS = m.days.filter(d => d.bbSeries).slice(-1)[0];
    if (withS) h += '<div class="card" style="--i:3"><h3>' + fmtDay(withS.date) + ' · intraday</h3>' + bbCurve(withS.bbSeries, def.color) + '</div>';
    h += '<div class="card" style="--i:4"><h3>Recharge per day</h3>' + barChart({ items: days.slice(-14).map(d => ({ label: String(parseInt(d.date.slice(8), 10)), v: d.bbCharged, tip: fmtDay(d.date) })), h: 130, color: '#34f5c5', fmt: v => '+' + Math.round(v) }) + '</div>';
  }
  if (key === 'stress') h += '<div class="card" style="--i:3"><h3>Time in high stress</h3>' + barChart({ items: days.slice(-14).map(d => ({ label: String(parseInt(d.date.slice(8), 10)), v: d.stressHigh, tip: fmtDay(d.date) })), h: 130, color: '#ffc24b', fmt: v => Math.round(v) + '%' }) + '</div>';
  h += '<div class="card" style="--i:5"><h3>Last 7 days</h3><table class="tbl">' + days.slice(-7).reverse().map(d => '<tr><td>' + fmtDate(d.date) + '</td><td>' + f(get(d)) + ' ' + def.unit + '</td></tr>').join('') + '</table></div>';
  h += '<div class="card why" style="--i:6"><h3>How this feeds your verdict</h3>' + def.why + '<br><br>' + (def.support ? 'It is supporting evidence only.' : 'It flags when it is about one robust standard deviation worse than your own 28 day median, and never on a difference smaller than ' + (key === 'sleep' ? '30 minutes' : def.floor + (key === 'rhr' ? ' bpm' : ' points')) + '.') + '</div></div>';
  return { title: key === 'stress' ? 'Stress' : def.label, html: h };
}
function sheetVerdict() {
  const ev = S.ev;
  const rows = ev.sigs.map(sg => { const b = bandOf(sg), cls = sg.status === 'flag' ? 'flag' : sg.status === 'bad' ? 'bad' : sg.status === 'ok' ? 'ok' : ''; return '<tr><td><i class="dot ' + cls + '" style="display:inline-block;margin-right:8px"></i>' + sg.def.label + '</td><td>' + (sg.value == null ? '–' : sg.def.fmt(sg.value)) + ' <span class="dim">/ ' + (b ? sg.def.fmt(sg.base.med) : '?') + '</span></td></tr>'; }).join('');
  const T = ev.tier ? TIERS[ev.tier] : null;
  return { title: 'How your verdict works', html: '<div class="stack"><div class="card"><h3>Today vs your usual</h3><table class="tbl">' + rows + '</table><div class="dim" style="margin-top:8px">Value / usual (28 day median). Stress is yesterday\'s average.</div></div>' +
    '<div class="card why"><h3>The rule</h3>Each core signal (resting HR, sleep, Body Battery, stress) is compared with <b>your own</b> last ' + RULES.window + ' days. A signal flags when it is about one robust standard deviation worse than your median.<br><br><b>0 flags: Push.</b> 1 flag: <b>Steady.</b> 2 flags: <b>Ease off.</b> 3 or more flags, or resting HR and breathing both up with another flag: <b>Recover.</b><br><br>Under 5h 30m of sleep always flags. A week of training load far above your typical week turns a Push into Steady.<br><br>Verdicts are hidden for the first ' + RULES.minPreview + ' days, shown as a low-confidence preview until day ' + RULES.minLive + ', then live.</div>' +
    '<div class="card why"><h3>Honest limits</h3>These thresholds are sensible hypotheses, not validated science. Your watch has no overnight HRV, so the verdict leans on resting HR, sleep, Body Battery and stress. Treat it as a prompt to listen to your body, not an order. Not medical advice.' + '</div>' + (function () { const m = S.model, sc = scorecard(m), need = 20; if (S.source !== 'demo' && !LK_ON) return ''; if (sc.n < need) return '<div class="card why"><h3>Does the verdict match how it felt?</h3>Once ' + need + ' sessions with a live verdict and an RPE are logged, this compares how sessions felt on Push days versus Ease off and Recover days. Collecting: <b>' + sc.n + '</b> of ' + need + '. This is how we will tune the rules with evidence instead of guesses.</div>'; const names = { push: 'Push', normal: 'Steady', ease: 'Ease off', recover: 'Recover' }; const rows = ['push', 'normal', 'ease', 'recover'].filter(k => sc.groups[k]).map(k => '<tr><td>' + names[k] + ' <span class="dim">(' + sc.groups[k].length + ')</span></td><td>' + (avg(sc.groups[k]) >= 0 ? '+' : '−') + Math.abs(avg(sc.groups[k])).toFixed(1) + '</td></tr>').join(''); return '<div class="card"><h3>Does the verdict match how it felt?</h3><table class="tbl">' + rows + '</table><div class="dim" style="margin-top:8px">Average RPE versus what your heart rate predicted. Positive means harder than expected. If the verdict works, Push days sit lowest and Recover days highest. Small samples mislead, so read this as a hint.</div></div>'; })() + '</div>' };
}
function sheetPlan() {
  const p = S.plan;
  return { title: 'Plan ahead', html: '<div class="stack"><div class="card why"><h3>Bedtime target</h3>Target sleep is the larger of 7 hours and your usual sleep duration (' + (p.target ? fmtDur(p.target) : 'not enough data yet') + '). Your usual wake time (' + (p.wake != null ? fmtClock(p.wake) : '–') + ') minus that target, plus 20 minutes allowed for time awake in bed, gives <b>' + (p.bed != null ? fmtClock(p.bed) : '–') + '</b>.</div><div class="card why"><h3>Weekly load budget</h3>Your typical week is the median of your last full weeks of training load (' + (p.week.target || 'not enough weeks yet') + '). This week so far: <b>' + p.week.done + '</b>. Going well past a typical week is when overload risk rises, so the budget shows what is left before you get there.</div></div>' };
}
function zoneSetCard() {
  const cur = zsel(), B = cur.bounds;
  const seg = ZSETS.map(z => '<button data-act="zoneset" data-v="' + z.id + '" class="' + (cur.id === z.id ? 'on' : '') + '">' + z.short + '</button>').join('');
  return '<div class="card"><h3>Heart rate zones</h3><div class="seggrp">' + seg + '</div><div class="muted" style="margin-top:12px"><b style="color:#fff">' + esc(cur.name) + '</b> · ' + esc(cur.note) + '</div>' + (B ? '<div class="dim" style="margin-top:6px">' + ZNAME.map((n, i) => 'Z' + (i + 1) + ' ' + zoneRange(i, B)).join(' · ') + '</div>' : '') + '</div>';
}
function lockinCard() {
  const L = S.model && S.model.lockin; let body;
  if (!L || L.state === 'off') body = S.source === 'demo' ? 'Not used in demo.' : (LK_ON ? 'Not loaded yet.' : 'Not configured. Add LOCKIN_KEY in config.js.');
  else if (L.state === 'err') body = '<b style="color:var(--warn)">Not connected.</b> ' + esc(L.msg || '');
  else body = '<div class="kv"><span class="dim">Table</span><b>' + esc(L.table) + '</b><span class="dim">Your rows</span><b>' + L.entries.length + '</b><span class="dim">With RPE</span><b>' + L.entries.filter(e => isNum(e.rpe)).length + '</b><span class="dim">Matched to watch</span><b>' + S.model.rpe.sessions.length + (S.model.rpe.loose ? ' (' + S.model.rpe.loose + ' by day)' : '') + '</b>' + (function () { const g = S.model.rpe.diag; if (!g) return ''; return '<span class="dim">Month numbering</span><b>' + (L.monthBase === 0 ? 'starts at 0' : 'starts at 1') + (L.monthAuto ? ' (detected)' : '') + '</b><span class="dim">Your entries</span><b>' + (g.eMin || '–') + ' to ' + (g.eMax || '–') + '</b><span class="dim">Watch sessions</span><b>' + g.nAct + (g.aMin ? ' (' + g.aMin + ' to ' + g.aMax + ')' : '') + '</b><span class="dim">Entries since watch</span><b>' + g.sinceWatch + '</b><span class="dim">Days with both</span><b>' + g.both + '</b>'; })() + (L.cols && L.cols.person ? '<span class="dim">Columns</span><b>' + [L.cols.person, L.cols.date, L.cols.cat, L.cols.rpe].filter(Boolean).map(esc).join(', ') + '</b>' : '') + '</div>';
  return '<div class="card why"><h3>Lock-in Tracker</h3>' + body + '</div>';
}
function sheetSettings() {
  const demo = S.source === 'demo';
  const seg = ['push', 'normal', 'ease', 'recover', 'calib'].map(k => '<button data-act="demotier" data-v="' + k + '" class="' + (S.demo === k ? 'on' : '') + '">' + ({ push: 'Push', normal: 'Steady', ease: 'Ease', recover: 'Recover', calib: 'New' }[k]) + '</button>').join('');
  return { title: 'Settings', html: '<div class="stack"><div class="card"><div class="kv"><span class="dim">App version</span><b>' + APP_VERSION + '</b><span class="dim">Account</span><b>' + esc(demo ? 'Demo mode' : (auth.s && auth.s.email) || 'Signed in') + '</b><span class="dim">Data</span><b>' + esc(S.source === 'cache' ? 'Saved copy' : S.source === 'demo' ? 'Synthetic' : 'Live from your Supabase') + '</b>' + (S.model ? '<span class="dim">Updated</span><b>' + syncText().replace('synced ', '') + '</b><span class="dim">Days loaded</span><b>' + S.model.days.length + '</b>' : '') + '</div></div>' + prefsCard() + phaseCard() + bodyCard() + zoneSetCard() + sourcesCard() + lockinCard() +
    (demo ? '<div class="card"><h3>Preview a state</h3><div class="seggrp">' + seg + '</div></div>' : '') +
    '<button class="btn" data-act="refresh">Refresh now</button>' + (demo ? '' : '<button class="btn ghost" data-act="clearcache">Clear saved copy</button>') + '<button class="btn ghost" data-act="signout">' + (demo ? 'Exit demo' : 'Sign out') + '</button>' +
    '<div class="card why"><h3>Rule constants</h3>Baseline window ' + RULES.window + ' days · flag at ' + RULES.zFlag + ' robust SD · preview from day ' + RULES.minPreview + ' · live from day ' + RULES.minLive + '. Edit RULES at the top of app.js to tune.</div></div>' };
}
function buildSheet(key) {
  return key === 'verdict' ? sheetVerdict() : key === 'plan' ? sheetPlan() : key === 'settings' ? sheetSettings() : key === 'zones' ? sheetZones() : key === 'rx' ? sheetRx() : key === 'body' ? sheetBody() : key === 'log' ? sheetLog() : key === 'caps' ? sheetCaps() : key.startsWith('lift:') ? sheetLift(key.slice(5)) : key.startsWith('sess:') ? sheetSession(key.slice(5)) : key === 'crew' ? sheetCrew() : key.startsWith('day:') ? sheetDay(key.slice(4)) : key.startsWith('act:') ? sheetAct(key.slice(4)) : SIGK[key] ? sheetSignal(key) : null;
}
function refreshSheet() {
  if (!S.sheet) return; const o = buildSheet(S.sheet), sh = $('#sheet'); if (!o || !sh) return;
  const body = $('.sbody', sh), keep = body.scrollTop; $('h2', sh).textContent = o.title; body.innerHTML = o.html; body.scrollTop = keep; post(body);
}
function openSheet(key) {
  if (!S.ev && key !== 'settings') return;
  const o = buildSheet(key); if (!o) return;
  const sh = $('#sheet'); $('h2', sh).textContent = o.title; const body = $('.sbody', sh); body.innerHTML = o.html; body.scrollTop = 0; post(body);
  S.sheet = key; sh.classList.add('open'); history.pushState({ sheet: key }, '');
}
function closeSheet(fromPop) {
  const sh = $('#sheet'); if (!sh || !S.sheet) return; sh.classList.remove('open'); S.sheet = null;
  if (!fromPop && history.state && history.state.sheet) history.back();
}


/* ================= body metrics ================= */
const BODY_FIELDS = [['neck', 'Neck'], ['shoulders', 'Shoulders'], ['chest', 'Chest'], ['waist', 'Waist (navel)'], ['hips', 'Hips'], ['bicepL', 'Biceps L'], ['bicepR', 'Biceps R'], ['forearmL', 'Forearm L'], ['forearmR', 'Forearm R'], ['thighL', 'Thigh L'], ['thighR', 'Thigh R'], ['calfL', 'Calf L'], ['calfR', 'Calf R']];
const f1 = v => (isNum(v) ? String(Math.round(v * 10) / 10) : '–');
const latestBody = m => { const b = (m && m.body) || []; return b.length ? b[b.length - 1] : null; };
function latestHeight(m) { const b = ((m && m.body) || []).slice().reverse().find(r => isNum(r.height_cm)); return b ? b.height_cm : null; }
function navyBF(sex, hCm, neckCm, waistCm, hipCm) {
  // The 86.010 / 163.205 constants are for inches, so convert from cm first.
  if (!hCm || !neckCm || !waistCm) return null;
  const h = hCm / 2.54, neck = neckCm / 2.54, waist = waistCm / 2.54, hip = hipCm ? hipCm / 2.54 : null;
  if (sex === 'female') { if (!hip || waist + hip - neck <= 0) return null; return 163.205 * Math.log10(waist + hip - neck) - 97.684 * Math.log10(h) - 78.387; }
  if (waist - neck <= 0) return null;
  return 86.010 * Math.log10(waist - neck) - 70.041 * Math.log10(h) + 36.76;
}
const bAvg = (r, a, b) => { const x = r.c && r.c[a], y = r.c && r.c[b]; return isNum(x) && isNum(y) ? (x + y) / 2 : isNum(x) ? x : isNum(y) ? y : null; };
const BODY_ROWS = [['Weight', 'kg', r => r.weight_kg], ['Body fat', '%', r => r.bodyfat_pct], ['Waist', 'cm', r => r.c && r.c.waist], ['Chest', 'cm', r => r.c && r.c.chest], ['Shoulders', 'cm', r => r.c && r.c.shoulders], ['Biceps', 'cm', r => bAvg(r, 'bicepL', 'bicepR')], ['Forearm', 'cm', r => bAvg(r, 'forearmL', 'forearmR')], ['Thigh', 'cm', r => bAvg(r, 'thighL', 'thighR')], ['Calf', 'cm', r => bAvg(r, 'calfL', 'calfR')]];
function lastTwo(rows, g) { const v = rows.map(r => ({ d: r.day, x: g(r) })).filter(o => isNum(o.x)); return v.length ? { cur: v[v.length - 1], prev: v.length > 1 ? v[v.length - 2] : null } : null; }
async function restWrite(path, method, body, prefer) {
  const go = async () => fetch(BASE + '/rest/v1/' + path, { method, headers: { apikey: KEY, Authorization: 'Bearer ' + (await auth.token()), 'Content-Type': 'application/json', Prefer: prefer || 'return=minimal' }, body: body == null ? undefined : JSON.stringify(body) });
  let r = await go(); if (r.status === 401) { await auth.refresh(); r = await go(); }
  if (!r.ok) throw new Error('Save failed (' + r.status + ')' + (r.status === 404 ? ': a table is missing, run the matching schema file in Supabase' : r.status === 403 || r.status === 401 ? ': check the access policy' : ''));
  return String(prefer || '').indexOf('representation') >= 0 ? r.json().catch(() => null) : null;
}

/* ---------- body trend charts ---------- */
const BM = (k, name, unit, series) => ({ k, name, unit, series });
const cg = key => r => r.c && r.c[key];
const BODY_METRICS = [
  BM('weight', 'Weight', 'kg', [['Weight', r => r.weight_kg, '#5ab8ff']]),
  BM('bf', 'Body fat', '%', [['Body fat', r => r.bodyfat_pct, '#ffc24b']]),
  BM('waist', 'Waist', 'cm', [['Waist', cg('waist'), '#ffc24b']]),
  BM('chest', 'Chest', 'cm', [['Chest', cg('chest'), '#34f5c5']]),
  BM('shoulders', 'Shoulders', 'cm', [['Shoulders', cg('shoulders'), '#34f5c5']]),
  BM('biceps', 'Biceps', 'cm', [['Left', cg('bicepL'), '#b07bff'], ['Right', cg('bicepR'), '#5ab8ff']]),
  BM('forearm', 'Forearm', 'cm', [['Left', cg('forearmL'), '#b07bff'], ['Right', cg('forearmR'), '#5ab8ff']]),
  BM('thigh', 'Thigh', 'cm', [['Left', cg('thighL'), '#b07bff'], ['Right', cg('thighR'), '#5ab8ff']]),
  BM('calf', 'Calf', 'cm', [['Left', cg('calfL'), '#b07bff'], ['Right', cg('calfR'), '#5ab8ff']]),
  BM('neck', 'Neck', 'cm', [['Neck', cg('neck'), '#ff8a3d']]),
  BM('hips', 'Hips', 'cm', [['Hips', cg('hips'), '#ff8a3d']]),
];
const dayNum = iso => Date.parse(iso + 'T00:00:00Z') / 86400000;
const shortDate = iso => parseInt(iso.slice(8), 10) + ' ' + MN[parseInt(iso.slice(5, 7), 10) - 1];
function timeChart(series, unit) {
  const w = 340, h = 200, L = 36, R = 12, T = 16, B = 24, cid = ++UID, all = [].concat(...series.map(x => x.pts));
  if (all.length < 2) return '<div class="muted" style="padding:20px 0">Add at least two entries to see a trend.</div>';
  const t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t)), span = Math.max(1, t1 - t0);
  let lo = Math.min(...all.map(p => p.v)), hi = Math.max(...all.map(p => p.v));
  const minSpan = unit === 'kg' ? 1 : unit === '%' ? 1 : 1; if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const padv = (hi - lo) * 0.15; lo -= padv; hi += padv;
  const X = t => L + (w - L - R) * (t - t0) / span, Y = v => T + (h - T - B) * (1 - (v - lo) / (hi - lo));
  let s = '<svg viewBox="0 0 ' + w + ' ' + h + '">';
  for (let k = 0; k < 4; k++) { const v = lo + (hi - lo) * k / 3, y = Y(v); s += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="rgba(255,255,255,.07)"/><text class="ax" x="' + (L - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + f1(v) + '</text>'; }
  series.forEach(sr => {
    const p = sr.pts.slice().sort((a, b) => a.t - b.t); if (!p.length) return;
    const id = 'g' + (++UID);
    if (series.length === 1 && p.length > 1) s += '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + sr.color + '" stop-opacity=".32"/><stop offset="1" stop-color="' + sr.color + '" stop-opacity="0"/></linearGradient></defs><path d="M' + p.map(q => X(q.t).toFixed(1) + ',' + Y(q.v).toFixed(1)).join(' L') + ' L' + X(p[p.length - 1].t).toFixed(1) + ',' + (h - B) + ' L' + X(p[0].t).toFixed(1) + ',' + (h - B) + ' Z" fill="url(#' + id + ')"/>';
    if (p.length > 1) s += '<path d="M' + p.map(q => X(q.t).toFixed(1) + ',' + Y(q.v).toFixed(1)).join(' L') + '" fill="none" stroke="' + sr.color + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" style="filter:drop-shadow(0 0 5px ' + sr.color + '77)"/>';
    p.forEach((q, i) => { const last = i === p.length - 1; s += '<circle cx="' + X(q.t).toFixed(1) + '" cy="' + Y(q.v).toFixed(1) + '" r="' + (last ? 5 : 3.4) + '" fill="' + sr.color + '"' + (last ? ' stroke="#fff" stroke-width="1.6"' : '') + '/>'; });
  });
  const dates = Array.from(new Set(all.map(p => p.d))).sort();
  const xl = [dates[0]].concat(span > 40 ? [dates[Math.floor((dates.length - 1) / 2)]] : []).concat(dates.length > 1 ? [dates[dates.length - 1]] : []);
  xl.forEach((d, k) => { s += '<text class="ax" x="' + X(dayNum(d)).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="' + (k === 0 ? 'start' : k === xl.length - 1 ? 'end' : 'middle') + '">' + shortDate(d) + '</text>'; });
  s += '<line class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (h - B) + '" stroke="rgba(255,255,255,.45)" style="display:none"/>';
  CH[cid] = { w, items: dates.map(d => ({ x: X(dayNum(d)), text: shortDate(d) + ' · ' + series.map(sr => { const q = sr.pts.find(p => p.d === d); return q ? (series.length > 1 ? sr.name + ' ' : '') + f1(q.v) + ' ' + unit : null; }).filter(Boolean).join(', ') })) };
  return '<div class="chart" data-cid="' + cid + '">' + s + '</svg><div class="tip"></div></div>' + (series.length > 1 ? '<div class="legend">' + series.map(sr => '<span><i style="background:' + sr.color + '"></i>' + sr.name + '</span>').join('') + '</div>' : '');
}
function bodyTrendCard(i) {
  const rows = (S.model.body || []).slice().sort((a, b) => (a.day < b.day ? -1 : 1)), key = S.bodyMetric || 'weight', met = BODY_METRICS.find(x => x.k === key) || BODY_METRICS[0];
  const chips = BODY_METRICS.map(x => { const has = rows.some(r => x.series.some(sr => isNum(sr[1](r)))); return '<button class="chip' + (x.k === met.k ? ' on' : '') + (has ? '' : ' empty') + '" data-act="bodymetric" data-v="' + x.k + '">' + x.name + '</button>'; }).join('');
  const series = met.series.map(sr => ({ name: sr[0], color: sr[2], pts: rows.filter(r => isNum(sr[1](r))).map(r => ({ d: r.day, t: dayNum(r.day), v: +sr[1](r) })) }));
  const stats = series.filter(sr => sr.pts.length).map(sr => {
    const a = sr.pts[0], z = sr.pts[sr.pts.length - 1], days = dayNum(z.d) - dayNum(a.d), dlt = z.v - a.v;
    return '<div class="ins"><span style="color:' + sr.color + '">●</span><div><b style="color:#fff">' + (series.length > 1 ? sr.name + ' ' : '') + f1(z.v) + ' ' + met.unit + '</b>' + (sr.pts.length > 1 ? ' · ' + (dlt >= 0 ? '+' : '−') + f1(Math.abs(dlt)) + ' ' + met.unit + ' since ' + shortDate(a.d) + (days >= 21 ? ' (' + (dlt >= 0 ? '+' : '−') + f1(Math.abs(dlt / days * 30)) + ' per month)' : '') : ' · first entry') + '</div></div>';
  }).join('');
  return '<div class="card" style="--i:' + (i || 0) + '"><h3>Trends</h3><div class="chiprow">' + chips + '</div><div style="margin-top:12px">' + timeChart(series, met.unit) + '</div>' + (stats || '') + '</div>';
}
function sheetBody() {
  const m = S.model, rows = m.body || [], last = rows[rows.length - 1] || {}, lc = last.c || {}, sex = store.get('sex') || '';
  const inp = (id, label, ph, val) => '<div><div class="flabel">' + label + '</div><input class="inp" id="bm-' + id + '" inputmode="decimal" autocomplete="off" placeholder="' + (ph == null ? '' : esc(ph)) + '" value="' + (val == null ? '' : esc(val)) + '"></div>';
  let h = '<div class="stack">' + bodyTrendCard(0) + '<div class="card" style="--i:1"><h3>New measurement</h3><div class="fgrid"><div><div class="flabel">Date</div><input class="inp" type="date" id="bm-day" value="' + todayISO() + '"></div>' + inp('weight', 'Weight kg', last.weight_kg) + inp('bf', 'Body fat %', last.bodyfat_pct) + inp('height', 'Height cm', null, last.height_cm || latestHeight(m)) + '</div>' +
    '<div class="flabel" style="margin:16px 0 8px">Tape measurements, cm</div><div class="fgrid">' + BODY_FIELDS.map(f => inp(f[0], f[1], lc[f[0]])).join('') + '</div>' +
    '<div class="flabel" style="margin:16px 0 8px">Estimate body fat from tape (US Navy method)</div><div class="fgrid"><div><select class="inp" id="bm-sex"><option value="">Choose sex</option><option value="male"' + (sex === 'male' ? ' selected' : '') + '>Male</option><option value="female"' + (sex === 'female' ? ' selected' : '') + '>Female</option></select></div><div><button class="btn ghost" style="padding:12px" data-act="estbf">Estimate</button></div></div>' +
    '<div class="dim" style="margin-top:8px">Needs height, neck, waist (and hips for women). Accuracy is roughly plus or minus 3 points. Only filled fields are saved, and empty ones keep their earlier values for that date.</div>' +
    '<button class="btn" style="margin-top:16px" data-act="savebody">Save</button></div>';
  const wk = lastTwo(rows, r => r.weight_kg), ch = BODY_ROWS.map(b => { const t = lastTwo(rows, b[2]); return t && t.prev ? '<tr><td>' + b[0] + '</td><td>' + f1(t.cur.x) + ' ' + b[1] + '</td><td style="color:' + (t.cur.x - t.prev.x === 0 ? 'var(--dim)' : 'var(--txt)') + '">' + (t.cur.x - t.prev.x > 0 ? '+' : t.cur.x - t.prev.x < 0 ? '−' : '±') + f1(Math.abs(t.cur.x - t.prev.x)) + '</td></tr>' : ''; }).join('');
  if (ch) h += '<div class="card" style="--i:1"><h3>Change since the previous entry</h3><table class="tbl">' + ch + '</table></div>';
  h += '<div class="card why" style="--i:4"><h3>Weight from iPhone Health</h3>A web app cannot read Apple Health directly. An iOS Shortcuts automation can send your latest weight here, and I can set that up with a small secured endpoint if you want it. Until then, type it in.</div></div>';
  return { title: 'Body metrics', html: h };
}
async function saveBody() {
  const val = id => { const x = parseFloat((($('#bm-' + id) || {}).value || '').trim().replace(',', '.')); return isFinite(x) && x > 0 ? x : null; };
  const day = ($('#bm-day') || {}).value || todayISO(), rows = S.model.body || [], prev = rows.find(r => r.day === day) || {};
  const c = Object.assign({}, prev.c || {}); BODY_FIELDS.forEach(f => { const v = val(f[0]); if (v != null) c[f[0]] = v; });
  const row = { day, weight_kg: val('weight') != null ? val('weight') : (prev.weight_kg != null ? prev.weight_kg : null), bodyfat_pct: val('bf') != null ? val('bf') : (prev.bodyfat_pct != null ? prev.bodyfat_pct : null), height_cm: val('height') != null ? val('height') : (prev.height_cm != null ? prev.height_cm : latestHeight(S.model)), c, source: 'manual' };
  if (row.weight_kg == null && row.bodyfat_pct == null && !Object.keys(c).length) { toast('Enter at least one value'); return; }
  try { if (S.source !== 'demo') await restWrite('body_metrics?on_conflict=day', 'POST', [row], 'resolution=merge-duplicates,return=minimal'); }
  catch (e) { toast(e.message); return; }
  S.model.body = rows.filter(r => r.day !== day).concat([row]).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (S.source !== 'demo') store.set('model', S.model);
  toast('Saved'); renderView(); refreshSheet();
}
function estimateBF() {
  const val = id => { const x = parseFloat((($('#bm-' + id) || {}).value || '').trim().replace(',', '.')); return isFinite(x) && x > 0 ? x : null; };
  const sex = ($('#bm-sex') || {}).value; if (!sex) { toast('Choose sex first'); return; } store.set('sex', sex);
  const last = latestBody(S.model) || {}, lc = last.c || {};
  const bf = navyBF(sex, val('height') || latestHeight(S.model), val('neck') || lc.neck, val('waist') || lc.waist, val('hips') || lc.hips);
  if (bf == null || !isFinite(bf)) { toast('Needs height, neck and waist' + (sex === 'female' ? ' and hips' : '')); return; }
  $('#bm-bf').value = (Math.round(bf * 10) / 10).toFixed(1); toast('Estimated ' + bf.toFixed(1) + '% (plus or minus 3)');
}
function bodyCard() {
  const last = latestBody(S.model);
  return '<div class="card"><h3>Body metrics</h3>' + (last ? '<div class="kv"><span class="dim">Latest</span><b>' + fmtDate(last.day) + '</b>' + (isNum(last.weight_kg) ? '<span class="dim">Weight</span><b>' + f1(last.weight_kg) + ' kg</b>' : '') + (isNum(last.bodyfat_pct) ? '<span class="dim">Body fat</span><b>' + f1(last.bodyfat_pct) + '%</b>' : '') + (last.c && isNum(last.c.waist) ? '<span class="dim">Waist</span><b>' + f1(last.c.waist) + ' cm</b>' : '') + '</div>' : '<div class="muted">No measurements yet.</div>') + '<button class="btn" style="margin-top:14px" data-open="body">Measurements and trends</button></div>';
}
function phaseCard() {
  const ph = phaseInfo(todayISO());
  return '<div class="card"><h3>Training phase</h3><div class="muted"><b style="color:#fff">' + esc(ph.p.name) + '</b>' + (ph.p.id === 'strength' ? ' until ' + fmtDate(ph.end) + ' (' + ph.daysLeft + ' days)' : '') + '</div><div class="flabel" style="margin-top:14px">Strength and muscle phase ends</div><input class="inp" type="date" data-pref="strengthEnd" value="' + ph.end + '"><div class="dim" style="margin-top:8px">After this date the plan switches to grip, mobility and getting leaner.</div></div>';
}

/* ================= weekly plan ================= */
const PHASES = { strength: { id: 'strength', name: 'Strength and muscle', goal: 'gain' }, lean: { id: 'lean', name: 'Grip, mobility and leaner', goal: 'lean' } };
function phaseInfo(dateISO) {
  const end = store.get('strengthEnd') || CFG.STRENGTH_END || '2027-02-28';
  return { p: dateISO <= end ? PHASES.strength : PHASES.lean, end, daysLeft: dayDiff(end, todayISO()) };
}
const SES = {
  rest: { name: 'Rest day', kind: 'rest', rpe: [1, 2], min: 0, icon: '🛌', tip: 'Full rest. A relaxed walk is fine. Sleep is the training today.' },
  mobility: { name: 'Mobility and easy movement', kind: 'mob', rpe: [2, 3], min: 25, icon: '🧘', tip: '15 to 25 minutes: hips, thoracic spine, shoulders and ankles, plus an easy walk. Nothing that leaves you tired.' },
  lower_str: { name: 'Lower body, strength', kind: 'gym', rpe: [7, 9], min: 65, icon: '🏋️', tip: 'Main squat or hinge: build to a top set at RPE 8 to 9, then two back-off sets at RPE 7. Accessories at RPE 7 to 8.' },
  lower_vol: { name: 'Lower body, volume', kind: 'gym', rpe: [7, 8], min: 60, icon: '🏋️', tip: 'Three to four sets of 8 to 12 per movement at RPE 7 to 8 (one to three reps in reserve). Strict form, controlled lowering.' },
  upper_a: { name: 'Upper body A, push focus', kind: 'gym', rpe: [7, 9], min: 60, icon: '🏋️', tip: 'Heavy press first (top set RPE 8 to 9), then rows and shoulders at RPE 7 to 8. Isolation work can finish at RPE 9.' },
  upper_b: { name: 'Upper body B, pull focus', kind: 'gym', rpe: [7, 9], min: 60, icon: '🏋️', tip: 'Weighted pull-ups or rows first (top set RPE 8 to 9), then pressing and arms at RPE 7 to 8. Finish with grip work if you like.' },
  z2: { name: 'Easy aerobic, Zone 2', kind: 'cardio', rpe: [3, 4], min: 45, icon: '🏃', tip: 'Conversational pace for 40 to 60 minutes. It builds your aerobic base and speeds recovery between lifting days.' },
  quality: { name: 'Quality run or ride', kind: 'cardio', hard: true, rpe: [7, 9], min: 45, icon: '⚡', tip: 'Warm up 15 minutes, then intervals (for example 4 x 4 min hard) or a 20 minute tempo, then cool down. Keep it at least two days from your next heavy leg session.' },
  grip_a: { name: 'Strength with grip work A', kind: 'gym', rpe: [7, 8], min: 60, icon: '🤜', tip: 'Heavy compound lifts at RPE 7 to 8, stopping one to two reps short of failure while you are getting leaner. Finish with dead hangs, farmer carries and thick-bar holds.' },
  grip_b: { name: 'Strength with grip work B', kind: 'gym', rpe: [7, 8], min: 60, icon: '🤜', tip: 'Pulling and pressing at RPE 7 to 8, then plate pinches, wrist work and heavy carries. Keep volume moderate so grip is fresh for the next session.' },
  intervals: { name: 'Intervals', kind: 'cardio', hard: true, rpe: [8, 9], min: 45, icon: '⚡', tip: 'Warm up 15 minutes, then hard repeats (for example 6 x 3 min) with easy jogging between, then cool down. This is your main calorie and fitness session of the week.' },
  long_z2: { name: 'Long easy session', kind: 'cardio', rpe: [3, 5], min: 75, icon: '🚴', tip: 'Steady and relaxed for 60 to 90 minutes. Fuel properly: a long session in a deficit is where people undereat.' },
};
const WEEK = { strength: ['lower_str', 'upper_a', 'z2', 'lower_vol', 'upper_b', 'quality', 'rest'], lean: ['grip_a', 'z2', 'intervals', 'grip_b', 'mobility', 'long_z2', 'rest'] };
const mk = key => Object.assign({ key }, SES[key], { rpe: SES[key].rpe.slice() });
const rpeText = r => (r[0] === r[1] ? 'RPE ' + r[0] : 'RPE ' + r[0] + '–' + r[1]);
const rpeCol = r => (r[1] <= 4 ? '#5ab8ff' : r[1] <= 6 ? '#34f5c5' : r[1] <= 8 ? '#ffc24b' : '#ff5f8d');
function weeklySrpe(m, ws) { return m.rpe ? m.rpe.sessions.filter(s => s.act.date >= ws && s.act.date <= addDays(ws, 6)).reduce((t, s) => t + s.srpe, 0) : 0; }
function planWeek(m, ev) {
  const today = todayISO(), ws = weekStart(today), wk = weekLoad(m, today), tier = ev.tier, hr = new Date().getHours(), stale = ev.day.date < today;
  const high = !!(wk.target && wk.done / wk.target > 1.25), pace = wk.target ? wk.done / (wk.target * (dow(today) + 0.5) / 7) : null;
  const days = []; let carry = null, highNoted = false;
  for (let i = 0; i < 7; i++) {
    const date = addDays(ws, i), st = date < today ? 'past' : date === today ? 'today' : 'future', d = { date, i, st, notes: [] };
    if (st === 'past') {
      d.acts = m.acts.filter(a => a.date === date);
      const used = new Set((m.rpe ? m.rpe.sessions : []).map(x => x.entry));
      d.extra = ((m.lockin && m.lockin.entries) || []).filter(e => e.date === date && isNum(e.rpe) && !used.has(e));
      days.push(d); continue;
    }
    let s = mk(WEEK[phaseInfo(date).p.id][i]);
    if (carry && (s.kind === 'rest' || s.kind === 'mob' || (s.kind === 'cardio' && !s.hard))) { d.notes.push('Moved here from earlier this week: ' + SES[carry].name + '.'); s = mk(carry); carry = null; }
    if (st === 'today' && tier) {
      if (tier === 'recover' && s.kind !== 'rest' && s.kind !== 'mob') { carry = s.key; d.notes.push('Your verdict says recover, so today becomes an easy day and "' + s.name + '" moves to the next free easy day.'); s = mk('mobility'); }
      else if (tier === 'ease') {
        if (s.kind === 'gym') { s.rpe = [Math.max(5, s.rpe[0] - 1), Math.max(6, s.rpe[1] - 2)]; s.min = Math.round(s.min * 0.75 / 5) * 5; d.notes.push('Ease off: cut about a third of the sets and stop about three reps short.'); }
        else if (s.kind === 'cardio' && s.hard) { s = mk('z2'); d.notes.push('Ease off: the hard session becomes an easy aerobic one.'); }
        else if (s.kind === 'cardio') { s.min = Math.min(s.min, 40); d.notes.push('Ease off: keep it short and truly easy.'); }
      } else if (tier === 'push') d.notes.push('You are primed. The top of the RPE range is available on your main lift.');
      else d.notes.push('Stay in control: no grinding reps today.');
      if (stale) d.notes.push("Based on yesterday's data until last night's sleep arrives.");
      const bbNow = ev.day.date === today ? ev.day.bbNow : null;
      if (isNum(bbNow) && hr >= 15 && bbNow < 25 && s.kind !== 'rest' && s.kind !== 'mob') d.notes.push('Body Battery is low (' + Math.round(bbNow) + '). Keep it short or move it to tomorrow.');
    }
    if (high && st === 'future') {
      if (s.kind === 'gym') { s.rpe = [s.rpe[0], Math.max(s.rpe[0], s.rpe[1] - 1)]; if (!highNoted) { d.notes.push("This week's load is already high, so the RPE ceiling drops by one."); highNoted = true; } }
      else if (s.kind === 'cardio' && s.hard) { s = mk('z2'); d.notes.push("This week's load is already high: the hard session becomes an easy one."); }
    }
    if (i > 0 && s.key.indexOf('lower') === 0 && days[i - 1] && days[i - 1].s && days[i - 1].s.hard) d.notes.push('Hard cardio yesterday: ease into the first sets.');
    d.s = s; days.push(d);
  }
  const planned = days.filter(d => d.s && d.s.kind !== 'rest').reduce((t, d) => t + Math.round((d.s.rpe[0] + d.s.rpe[1]) / 2 * d.s.min), 0);
  const prev = []; for (let w = 1; w <= 4; w++) { const a = addDays(ws, -7 * w), v = weeklySrpe(m, a); if (v > 0) prev.push(v); }
  return { days, wk, pace, high, stale, tier, planned, doneS: weeklySrpe(m, ws), typS: prev.length >= 2 ? medOf(prev) : null, ws };
}
const CAP = { push: ['High', 'You can train hard. Use it on your key session.'], normal: ['Good', 'Train as planned and stay in control.'], ease: ['Limited', 'Keep intensity down and trim volume.'], recover: ['Low', 'Rest and protect sleep.'] };
function phaseCheck(m, ph) {
  const rows = (m.body || []).filter(r => isNum(r.weight_kg));
  if (rows.length < 2) return '<div class="card why" style="--i:5"><h3>Phase check</h3>Add weight and tape measurements in Settings, under Body metrics, and the plan will check your progress against this phase.</div>';
  const since = addDays(todayISO(), -42), first = rows.find(r => r.day >= since) || rows[0], last = rows[rows.length - 1], days = dayDiff(last.day, first.day);
  if (days < 10) return '<div class="card why" style="--i:5"><h3>Phase check</h3>You need two weight entries at least 10 days apart for a trend. Your weekly average beats any single morning weight.</div>';
  const perWeek = (last.weight_kg - first.weight_kg) / days * 7, pct = perWeek / last.weight_kg * 100, band = ph.p.goal === 'gain' ? [0.15, 0.5] : [-0.8, -0.2];
  const st = pct >= band[0] && pct <= band[1] ? ['On track', 'up'] : (ph.p.goal === 'gain' ? (pct < band[0] ? ['Slow', 'warn'] : ['Fast', 'warn']) : (pct > band[1] ? ['Not losing yet', 'warn'] : ['Fast', 'warn']));
  const chg = b => { const a = b[2](first), z = b[2](last); return isNum(a) && isNum(z) && z !== a ? b[0] + ' ' + (z > a ? '+' : '−') + f1(Math.abs(z - a)) + ' ' + b[1] : null; };
  const items = [BODY_ROWS[2], BODY_ROWS[3], BODY_ROWS[5], BODY_ROWS[7]].map(chg).filter(Boolean);
  return '<div class="card act tap" style="--i:5" data-open="body" role="button"><div class="row"><h3 style="margin:0">Phase check · ' + days + ' days</h3><span class="dim">Trends ›</span></div><div style="height:10px"></div><div class="row" style="align-items:baseline"><div class="big num">' + (perWeek >= 0 ? '+' : '−') + f1(Math.abs(perWeek)) + '<span class="muted" style="font-size:15px"> kg/week</span></div><span class="delta ' + st[1] + '" style="margin:0">' + st[0] + '</span></div><div class="muted" style="margin-top:8px">' + (ph.p.goal === 'gain' ? 'Lean gaining usually runs about 0.15 to 0.5% of body weight per week.' : 'A steady cut usually runs about 0.2 to 0.8% of body weight per week while keeping strength.') + '</div>' + (items.length ? '<div class="ins"><span>📏</span><div>' + items.join(' · ') + '</div></div>' : '') + '</div>';
}
function viewPlan() {
  const m = S.model, ev = S.ev, pw = planWeek(m, ev), ph = phaseInfo(todayISO()), cap = ev.tier ? CAP[ev.tier] : ['Unknown', 'Your verdict is still calibrating.'], bb = ev.day;
  const blk = blockAt(todayISO());
  let h = header('Plan', seasonName(seasonOf(todayISO())) + ' · ' + (blk ? blk.name + ' · ' + dayDiff(blk.end, todayISO()) + ' days left' : ph.p.name)) + '<div class="stack">';
  h += '<div class="card" style="--i:1"><div class="row"><div class="eyebrow">Capacity today</div><span class="chip" style="padding:4px 10px">' + (ev.tier ? TIERS[ev.tier].name : 'Learning') + '</span></div><div class="big" style="margin:8px 0 4px">' + cap[0] + '</div><div class="muted">' + cap[1] + '</div><div class="stats3"><div><b>' + (isNum(bb.bbNow) && bb.date === todayISO() ? Math.round(bb.bbNow) : '–') + '</b><span>Battery now</span></div><div><b>' + (isNum(bb.bbMax) ? Math.round(bb.bbMax) : '–') + '</b><span>Peak</span></div><div><b>' + pw.wk.done + '</b><span>Load this week</span></div></div>' +
    '<div class="muted" style="margin-top:10px">' + (pw.wk.target ? 'Typical week ' + pw.wk.target + '. ' + (pw.pace == null ? '' : pw.pace > 1.3 ? 'You are ahead of your usual pace.' : pw.pace < 0.6 ? 'You are behind your usual pace, so there is room for a quality session.' : 'You are on your usual pace.') : 'Your typical week appears after about two full weeks of training.') + '</div></div>';
  h += '<div class="card" style="--i:2"><h3>This week</h3>' + pw.days.map(d => dayRow(d)).join('') + '</div>';
  h += seasonCard(2.3);
  h += forecastCard(2.4);
  h += eventsCard(2.5);
  const tot = Math.max(pw.doneS + pw.planned, pw.typS || 0, 1);
  h += '<div class="card" style="--i:3"><h3>RPE load budget</h3><div class="row" style="align-items:baseline"><div class="big num">' + (pw.doneS + pw.planned) + '</div><div class="muted">' + (pw.typS ? 'typical ' + Math.round(pw.typS) : 'typical week unlocks later') + '</div></div><div class="bar"><i style="width:' + clamp((pw.doneS + pw.planned) / tot * 100, 3, 100) + '%"></i></div><div class="muted">Done ' + pw.doneS + ' (RPE times minutes, from sessions you logged) plus ' + pw.planned + ' planned. This is a rough guide: lifting load counts only when your logged RPE matches a watch session.</div></div>';
  h += phaseCheck(m, ph);
  h += '<div class="card why" style="--i:6"><h3>How to use RPE</h3><b>RPE 10</b> nothing left. <b>9</b> one rep left. <b>8</b> two reps left. <b>7</b> three reps left. <b>6</b> four or more left.<br>For cardio: <b>3 to 4</b> you can chat easily, <b>6 to 7</b> comfortably hard, <b>8 to 9</b> hard enough that you count the seconds.<br><br>The plan lowers the ceiling when your verdict, battery or weekly load say so, and raises nothing above the template. It is a starting template: tell me your real split and I will make it yours.</div></div>';
  return h;
}
function dayRow(d) {
  const dn = DN[dow(d.date)], num = parseInt(d.date.slice(8), 10), left = '<div class="dt"><small>' + dn + '</small><b>' + num + '</b></div>';
  if (d.st === 'past') {
    const parts = d.acts.map(a => { const rs = rpeOf(S.model, a.id); return (ACT_EMOJI[a.type] || '⚡') + ' ' + esc(actLabel(a)) + ' ' + fmtDur(a.dur) + (rs ? ' · RPE ' + rs.entry.rpe : ''); }).concat(d.extra.map(e => '📝 ' + esc(e.cat) + ' · RPE ' + e.rpe));
    return '<div class="day past" data-open="day:' + d.date + '" role="button">' + left + '<div><div class="nm">' + (parts.length ? parts.join('<br>') : '<span class="dim">Nothing recorded</span>') + '</div></div><span class="dim">✓</span></div>';
  }
  const s = d.s, pill = s.kind === 'rest' ? '<span class="dim">Rest</span>' : '<span class="rpe" style="color:' + rpeCol(s.rpe) + ';background:' + rpeCol(s.rpe) + '22">' + rpeText(s.rpe) + '</span>';
  return '<div class="day tap' + (d.st === 'today' ? ' today' : '') + '" data-open="day:' + d.date + '" role="button">' + left + '<div><div class="nm">' + s.icon + ' ' + esc(s.name) + '</div><div class="dim">' + (s.min ? s.min + ' min' : 'Recovery') + (d.st === 'today' ? ' · today' : '') + '</div></div>' + pill + '</div>';
}
function sheetDay(date) {
  const pw = planWeek(S.model, S.ev), d = pw.days.find(x => x.date === date); if (!d) return null;
  if (d.st === 'past') {
    const rows = d.acts.map(a => { const rs = rpeOf(S.model, a.id); return '<div class="ins"><span>' + (ACT_EMOJI[a.type] || '⚡') + '</span><div><b style="color:#fff">' + esc(actLabel(a)) + '</b> · ' + fmtDur(a.dur) + (a.avgHr ? ' · avg ' + Math.round(a.avgHr) + ' bpm' : '') + ' · load ' + a.load + (rs ? ' · RPE ' + rs.entry.rpe : '') + '</div></div>'; }).join('') + d.extra.map(e => '<div class="ins"><span>📝</span><div>Lock-in: ' + esc(e.cat) + ' · RPE ' + e.rpe + ' (no matching watch recording)</div></div>').join('');
    return { title: fmtDate(date), html: '<div class="stack"><div class="card">' + (rows || '<div class="muted">Nothing was recorded on this day.</div>') + '</div></div>' };
  }
  const s = d.s, B = curBounds();
  let zl = '';
  if (s.kind === 'cardio') zl = s.hard ? (B ? 'Hard efforts at ' + B[2] + '+ bpm (Z4 to Z5), easy recovery below ' + B[1] + ' bpm.' : 'Hard efforts in Z4 to Z5.') : (B ? 'Keep heart rate below ' + B[1] + ' bpm (Z1 to Z2).' : 'Stay in Z1 to Z2.');
  else if (s.kind === 'gym') zl = 'Heart rate understates lifting, so use RPE or reps in reserve as your guide.';
  return { title: fmtDate(date), html: '<div class="stack"><div class="card" style="--i:0"><div class="pl"><div class="ico" style="font-size:24px">' + s.icon + '</div><div><b style="font-size:20px">' + esc(s.name) + '</b><div class="muted">' + (s.min ? s.min + ' min' : 'Recovery') + (s.kind !== 'rest' ? ' · ' + rpeText(s.rpe) : '') + '</div></div></div><div class="hr"></div><div class="why">' + esc(s.tip) + '</div>' + (zl ? '<div class="ins"><span>❤️</span><div>' + esc(zl) + '</div></div>' : '') + '</div>' +
    (d.notes.length ? '<div class="card" style="--i:1"><h3>Adjustments</h3>' + d.notes.map(n => '<div class="ins"><span>→</span><div>' + esc(n) + '</div></div>').join('') + '</div>' : '') +
    '<div class="card why" style="--i:2"><h3>Phase</h3>' + esc(phaseInfo(date).p.name) + '. Future days show the template and are re-checked every morning against your recovery verdict, Body Battery and weekly load.</div></div>' };
}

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
})();
