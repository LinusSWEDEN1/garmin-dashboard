/* Pulse · core.js: Settings, helpers, login and reading Lock-in. Loaded in order by index.html; all files share one scope. */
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
  const [daily, acts, lock, hrRows, bodyRows, crew, tlog, journal, exps, pulls] = await Promise.all([
    rest('raw_daily?select=day,endpoint,seq,payload&day=gte.' + since + '&order=day.asc&limit=1000'),
    rest('raw_activities?select=payload&start_local=gte.' + since + 'T00:00:00&order=start_local.desc&limit=300'),
    loadLockin().catch(e => ({ state: 'err', msg: e.message })),
    rest('hr_sessions?select=activity_id,n_hr,mean_hr,max_hr,max_30s,best,hist&start_local=gte.' + since + 'T00:00:00&limit=500').catch(() => []),
    rest('body_metrics?select=*&order=day.asc&limit=500').catch(() => []),
    loadCrew().catch(e => ({ state: 'err', msg: e.message })),
    rest('training_log?select=*&order=day.asc&limit=1000').catch(() => []),
    rest('journal?select=*&order=day.asc&limit=1000').catch(() => []),
    rest('experiments?select=*&order=id.asc&limit=200').catch(() => []),
    rest('pull_log?select=run_at,ok&order=id.desc&limit=30').catch(() => []),
  ]);
  const m = buildModel(daily, acts.map(a => a.payload));
  m.lockin = lock;
  m.body = bodyRows || [];
  m.crew = crew;
  m.tlog = tlog || [];
  m.journal = journal || [];
  m.experiments = exps || [];
  m.pulls = pulls || [];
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


const APP_VERSION = '8 · lab, journal, split files (31 Dec)';
