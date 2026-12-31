/* Pulse · training.js: Logging workouts, crew, seasons, strength targets, muscle readiness. Loaded in order by index.html; all files share one scope. */
'use strict';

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
