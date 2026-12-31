/* Pulse · progress.js: Lift progress, capabilities, exercise library, races, records. Loaded in order by index.html; all files share one scope. */
'use strict';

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
  legs: ['Back squat', 'Deadlift', 'Front squat', 'Pause squat', 'Box squat', 'Safety bar squat', 'Hack squat', 'Leg press', 'Bulgarian split squat', 'Walking lunge', 'Reverse lunge', 'Step-up', 'Romanian deadlift', 'Stiff-leg deadlift', 'Hip thrust', 'Glute bridge', 'Leg extension', 'Leg curl', 'Nordic curl', 'Hip adduction', 'Hip abduction', 'Standing calf raise', 'Seated calf raise', 'Box jump'],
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
