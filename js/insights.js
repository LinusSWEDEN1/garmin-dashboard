/* Pulse · insights.js: Season plan, forecast, journal, lab, pipeline health. Loaded in order by index.html; all files share one scope. */
'use strict';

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


/* ================= journal: tag your days, see what moves your mornings ================= */
const JTAGS = [['alcohol', 'Alcohol'], ['caffeine', 'Late caffeine'], ['latemeal', 'Late meal'], ['sauna', 'Sauna'], ['travel', 'Travel'], ['stress', 'Stressful day'], ['sick', 'Feeling sick'], ['screens', 'Screens late'], ['nap', 'Nap'], ['cold', 'Cold exposure']];
const jTag = k => (JTAGS.find(t => t[0] === k) || [k, k])[1];
const jEntry = (m, d) => (m.journal || []).find(j => j.day === d) || null;
const dayRec = (m, d) => m.days.find(x => x.date === d) || null;
const METRICS = {
  rhr: { name: 'Resting HR next morning', unit: ' bpm', better: -1, dp: 1, get: (m, d) => { const n = dayRec(m, addDays(d, 1)); return n && isNum(n.rhr) ? n.rhr : null; } },
  sleep: { name: 'Sleep that night', unit: ' min', better: 1, dp: 0, get: (m, d) => { const n = dayRec(m, addDays(d, 1)); return n && n.sleep && n.sleep.total ? n.sleep.total / 60 : null; } },
  bb: { name: 'Body Battery next morning', unit: '', better: 1, dp: 0, get: (m, d) => { const n = dayRec(m, addDays(d, 1)); return n && isNum(n.bbMax) ? n.bbMax : null; } },
  stress: { name: 'Stress that day', unit: '', better: -1, dp: 0, get: (m, d) => { const n = dayRec(m, d); return n && isNum(n.stress) ? n.stress : null; } },
  soreness: { name: 'Soreness next day (journal)', unit: '', better: -1, dp: 1, get: (m, d) => { const j = jEntry(m, addDays(d, 1)); return j && isNum(j.soreness) ? j.soreness : null; } },
  energy: { name: 'Energy next day (journal)', unit: '', better: 1, dp: 1, get: (m, d) => { const j = jEntry(m, addDays(d, 1)); return j && isNum(j.energy) ? j.energy : null; } },
};
// Honest comparison: difference in averages and how big it is against the day-to-day noise.
function compareGroups(a, b) {
  if (a.length < 3 || b.length < 3) return null;
  const ma = avg(a), mb = avg(b), va = a.reduce((t, x) => t + (x - ma) * (x - ma), 0) / (a.length - 1), vb = b.reduce((t, x) => t + (x - mb) * (x - mb), 0) / (b.length - 1);
  const se = Math.sqrt(va / a.length + vb / b.length) || 1e-9, diff = ma - mb, z = Math.abs(diff) / se;
  return { diff, se, z, na: a.length, nb: b.length, word: z >= 2 ? 'clear' : z >= 1 ? 'possible' : 'no clear' };
}
function tagImpact(m, tag, key) {
  const met = METRICS[key], since = addDays(todayISO(), -120), A = [], B = [];
  (m.journal || []).filter(j => j.day >= since && j.day < todayISO()).forEach(j => { const v = met.get(m, j.day); if (v == null) return; ((j.tags || []).includes(tag) ? A : B).push(v); });
  return compareGroups(A, B);
}
const fmtDiff = (v, met) => (v > 0 ? '+' : '−') + Math.abs(v).toFixed(met.dp) + met.unit;
function journalCard(i) {
  const m = S.model, e = jEntry(m, todayISO()), y = jEntry(m, addDays(todayISO(), -1));
  let hint = '';
  if (y && (y.tags || []).length) { const hits = y.tags.map(t => ({ t, c: tagImpact(m, t, 'rhr') })).filter(x => x.c && x.c.word !== 'no clear' && x.c.diff > 0); if (hits.length) hint = '<div class="ins" style="margin-top:10px"><span>📓</span><div>You tagged ' + hits.map(x => jTag(x.t).toLowerCase()).join(' and ') + ' yesterday. After those days your resting HR has run ' + hits.map(x => fmtDiff(x.c.diff, METRICS.rhr)).join(' and ') + ' the next morning.</div></div>'; }
  return '<div class="card act tap" style="--i:' + i + '" data-open="journal" role="button"><div class="row"><div class="eyebrow">Journal</div><span class="dim">' + (e ? 'Edit ›' : 'Tag today ›') + '</span></div>' + (e && ((e.tags || []).length || e.note) ? '<div class="chips" style="justify-content:flex-start;margin-top:10px">' + (e.tags || []).map(t => '<span class="chip" style="padding:5px 10px">' + esc(jTag(t)) + '</span>').join('') + '</div>' + (e.note ? '<div class="muted" style="margin-top:6px">' + esc(e.note) + '</div>' : '') : '<div class="muted" style="margin-top:6px">Tag what happened today (alcohol, sauna, travel, stress). Over a few weeks Pulse shows what each tag does to your next morning.</div>') + hint + '</div>';
}
function journalImpactCard(i) {
  const m = S.model, n = (m.journal || []).length;
  let rows = JTAGS.map(t => ({ t, c: tagImpact(m, t[0], 'rhr'), s: tagImpact(m, t[0], 'sleep') })).filter(x => x.c);
  let h = '<div class="card" style="--i:' + i + '"><div class="row"><h3 style="margin:0">What moves your mornings</h3><span class="dim">' + n + ' journal days</span></div>';
  if (!rows.length) return h + '<div class="muted" style="margin-top:8px">Needs at least 3 journal days with a tag and 3 without. Tag your days from the Journal card on Today; the results appear here.</div></div>';
  const max = Math.max(3, ...rows.map(x => Math.abs(x.c.diff)));
  h += rows.sort((a, b) => b.c.z - a.c.z).map(x => { const w = Math.round(Math.abs(x.c.diff) / max * 46), bad = x.c.diff > 0, col = x.c.word === 'no clear' ? 'rgba(255,255,255,.25)' : bad ? '#ff7a7a' : '#3ee6b8';
    return '<div style="display:grid;grid-template-columns:104px 1fr;gap:10px;align-items:center;min-height:44px;border-bottom:1px solid rgba(255,255,255,.06)"><span style="font-size:13.5px">' + esc(x.t[1]) + '</span><div><div style="position:relative;height:10px;background:rgba(255,255,255,.05);border-radius:5px"><i style="position:absolute;top:0;bottom:0;left:50%;width:1px;background:rgba(255,255,255,.3)"></i><i style="position:absolute;top:0;bottom:0;border-radius:5px;background:' + col + ';' + (bad ? 'left:50%' : 'right:50%') + ';width:' + w + '%"></i></div><div class="dim" style="margin-top:3px">RHR ' + fmtDiff(x.c.diff, METRICS.rhr) + (x.s ? ' · sleep ' + fmtDiff(x.s.diff, METRICS.sleep) : '') + ' · ' + x.c.word + ' effect · ' + x.c.na + ' days</div></div></div>'; }).join('');
  return h + '<div class="dim" style="margin-top:8px">Next-morning resting HR after tagged days, against journal days without the tag. "Clear" means the gap is at least twice the usual day-to-day noise. Once Whoop is connected, HRV joins here.</div></div>';
}
function sheetJournal() {
  const m = S.model; if (!S.jd) S.jd = { day: todayISO() };
  const D = S.jd; if (D.loadedDay !== D.day) { const e = jEntry(m, D.day) || {}; D.tags = (e.tags || []).slice(); D.energy = isNum(e.energy) ? e.energy : null; D.soreness = isNum(e.soreness) ? e.soreness : null; D.note = e.note || ''; D.loadedDay = D.day; }
  const yd = addDays(todayISO(), -1), seg = (act, val) => [1, 2, 3, 4, 5].map(v => '<button data-act="' + act + '" data-v="' + v + '" class="' + (val === v ? 'on' : '') + '">' + v + '</button>').join('');
  return { title: 'Journal', html: '<div class="stack"><div class="card"><div class="seggrp"><button data-act="jday" data-v="' + todayISO() + '" class="' + (D.day === todayISO() ? 'on' : '') + '">Today</button><button data-act="jday" data-v="' + yd + '" class="' + (D.day === yd ? 'on' : '') + '">Yesterday</button></div>' +
    '<div class="flabel" style="margin-top:14px">What happened</div><div style="display:flex;flex-wrap:wrap;gap:6px">' + JTAGS.map(t => '<button class="chip' + (D.tags.includes(t[0]) ? ' on' : '') + '" data-act="jtag" data-v="' + t[0] + '">' + (D.tags.includes(t[0]) ? '✓ ' : '') + t[1] + '</button>').join('') + '</div>' +
    '<div class="flabel" style="margin-top:14px">Energy (1 low, 5 high)</div><div class="seggrp">' + seg('jenergy', D.energy) + '</div><div class="flabel" style="margin-top:12px">Soreness (1 none, 5 very sore)</div><div class="seggrp">' + seg('jsore', D.soreness) + '</div>' +
    '<div class="flabel" style="margin-top:12px">Note</div><input class="inp" id="j-note" value="' + esc(D.note) + '" placeholder="Anything worth remembering"></div><button class="btn" data-act="jsave">Save</button><div class="dim" style="text-align:center">Everything here is optional and private to you.</div></div>' };
}
async function saveJournal() {
  const D = S.jd, m = S.model, n = $('#j-note'); if (n) D.note = n.value;
  const row = { day: D.day, tags: D.tags, note: D.note || null, energy: D.energy, soreness: D.soreness, updated_at: new Date().toISOString() };
  try { if (S.source !== 'demo') await restWrite('journal?on_conflict=day', 'POST', [row], 'resolution=merge-duplicates,return=minimal'); } catch (e) { toast(e.message); return; }
  m.journal = (m.journal || []).filter(j => j.day !== D.day).concat([row]).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (S.source !== 'demo') store.set('model', m);
  S.jd = null; closeSheet(); renderView(); toast('Journal saved');
}

/* ================= lab: small experiments on yourself ================= */
const LAB_TEMPLATES = [
  { name: 'No caffeine after 13:00', habit: 'No coffee, tea or energy drinks after 13:00.', metric: 'sleep' },
  { name: 'In bed before 23:00', habit: 'Lights out before 23:00.', metric: 'bb' },
  { name: 'Sauna after training', habit: '15 to 20 minutes of sauna after training.', metric: 'rhr' },
  { name: 'Evening stretching', habit: '10 minutes of stretching in the evening.', metric: 'soreness' },
  { name: 'No screens before bed', habit: 'Phone and screens away 30 minutes before bed.', metric: 'sleep' },
];
function makeSchedule(start, days) { const s = {}; for (let i = 0; i < days; i += 2) { const f = Math.random() < 0.5 ? 'A' : 'B'; s[addDays(start, i)] = f; if (i + 1 < days) s[addDays(start, i + 1)] = f === 'A' ? 'B' : 'A'; } return s; }
const labEnd = x => addDays(x.start_day, x.days - 1);
const labStatus = x => (x.status === 'stopped' ? 'stopped' : todayISO() > labEnd(x) ? 'done' : todayISO() < x.start_day ? 'planned' : 'running');
function labResult(m, x) {
  const met = METRICS[x.metric] || METRICS.sleep, A = [], B = [], today = todayISO();
  Object.keys(x.schedule || {}).forEach(d => { if (d >= today) return; const lg = (x.log || {})[d]; if (lg && lg.done === false) return; const v = met.get(m, d); if (v == null) return; (x.schedule[d] === 'A' ? A : B).push(v); });
  return { met, A, B, c: compareGroups(A, B) };
}
function labVerdict(r) {
  if (!r.c) return 'Too early: ' + r.A.length + ' do-it days and ' + r.B.length + ' normal days with data so far. Needs at least 3 of each.';
  const better = r.c.diff * r.met.better > 0, size = fmtDiff(r.c.diff, r.met);
  if (r.c.word === 'no clear') return 'No clear effect yet: ' + size + ' on do-it days, which is within your normal day-to-day noise (' + r.c.na + ' vs ' + r.c.nb + ' days).';
  return (r.c.word === 'clear' ? 'Clear effect: ' : 'Possible effect: ') + size + ' on do-it days, ' + (better ? 'better' : 'worse') + ' for ' + r.met.name.toLowerCase() + ' (' + r.c.na + ' vs ' + r.c.nb + ' days).';
}
function labCard(i) {
  const m = S.model, xs = m.experiments || [], run = xs.find(x => ['running', 'planned'].includes(labStatus(x))), done = xs.filter(x => ['done', 'stopped'].includes(labStatus(x))).slice(-3).reverse(), today = todayISO();
  let h = '<div class="card" style="--i:' + i + '"><div class="row"><h3 style="margin:0">Lab</h3><span class="dim">Experiments on yourself</span></div>';
  if (run) {
    const r = labResult(m, run), arm = (run.schedule || {})[today], lg = (run.log || {})[today], k = dayDiff(today, run.start_day) + 1;
    const dots = Object.keys(run.schedule).sort().map(d => '<i title="' + d + '" style="height:14px;border-radius:4px;' + (run.schedule[d] === 'A' ? 'background:' + (d < today ? '#7a9bff' : 'transparent') + ';border:1.5px solid #7a9bff' : 'background:' + (d < today ? 'rgba(255,255,255,.35)' : 'transparent') + ';border:1.5px solid rgba(255,255,255,.35)') + ';' + (d === today ? 'outline:2px solid #fff;outline-offset:1px' : '') + '"></i>').join('');
    h += '<div style="margin-top:8px;font-family:var(--fd);font-size:18px;font-weight:700">' + esc(run.name) + '</div><div class="dim">' + (labStatus(run) === 'planned' ? 'Starts ' + fmtDate(run.start_day) : 'Day ' + k + ' of ' + run.days) + ' · measures ' + esc((METRICS[run.metric] || {}).name || '') + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;margin-top:10px">' + dots + '</div>' +
      (arm ? '<div class="ins" style="margin-top:10px"><span>' + (arm === 'A' ? '🧪' : '😌') + '</span><div>' + (arm === 'A' ? '<b style="color:var(--txt)">Do it today:</b> ' + esc(run.habit) : '<b style="color:var(--txt)">Normal day today.</b> Live as usual, without the change.') + '</div></div><div style="display:flex;gap:8px;margin-top:8px"><button class="btn' + (lg && lg.done === true ? '' : ' ghost') + '" style="padding:10px" data-act="labdone" data-v="1">' + (lg && lg.done === true ? '✓ ' : '') + 'Followed the plan</button><button class="btn' + (lg && lg.done === false ? '' : ' ghost') + '" style="padding:10px" data-act="labdone" data-v="0">Missed it</button></div>' : '') +
      '<div class="muted" style="margin-top:10px">' + labVerdict(r) + '</div><button class="btn ghost" style="margin-top:10px;padding:10px" data-act="labstop">Stop this experiment</button>';
  } else h += '<div class="muted" style="margin-top:8px">Switch one habit on and off on random days and let your own data judge it. Missed days are left out, and the result says plainly when the difference is just noise.</div><button class="btn" style="margin-top:12px" data-open="lab">Start an experiment</button>';
  if (done.length) h += '<div class="flabel" style="margin-top:14px">Finished</div>' + done.map(x => '<div style="margin-top:8px"><b>' + esc(x.name) + '</b><div class="dim">' + labVerdict(labResult(m, x)) + '</div></div>').join('');
  return h + '</div>';
}
function sheetLab() {
  if (!S.lab) S.lab = { t: 0, days: 14, start: todayISO(), name: LAB_TEMPLATES[0].name, habit: LAB_TEMPLATES[0].habit, metric: LAB_TEMPLATES[0].metric };
  const L = S.lab, tm = addDays(todayISO(), 1);
  return { title: 'New experiment', html: '<div class="stack"><div class="card"><div class="flabel">Pick one or write your own</div><div style="display:flex;flex-wrap:wrap;gap:6px">' + LAB_TEMPLATES.map((t, k) => '<button class="chip' + (L.t === k ? ' on' : '') + '" data-act="labtpl" data-v="' + k + '">' + esc(t.name) + '</button>').join('') + '<button class="chip' + (L.t === -1 ? ' on' : '') + '" data-act="labtpl" data-v="-1">Your own</button></div>' +
    '<div class="flabel" style="margin-top:14px">Name</div><input class="inp" id="lab-name" value="' + esc(L.name) + '"><div class="flabel" style="margin-top:12px">What you do on do-it days</div><input class="inp" id="lab-habit" value="' + esc(L.habit) + '">' +
    '<div class="flabel" style="margin-top:12px">What it should change</div><select class="inp" id="lab-metric">' + Object.keys(METRICS).map(k => '<option value="' + k + '"' + (L.metric === k ? ' selected' : '') + '>' + METRICS[k].name + '</option>').join('') + '</select>' +
    '<div class="flabel" style="margin-top:12px">Length</div><div class="seggrp">' + [14, 21, 28].map(d => '<button data-act="labdays" data-v="' + d + '" class="' + (L.days === d ? 'on' : '') + '">' + d + ' days</button>').join('') + '</div>' +
    '<div class="flabel" style="margin-top:12px">Start</div><div class="seggrp"><button data-act="labstart" data-v="' + todayISO() + '" class="' + (L.start === todayISO() ? 'on' : '') + '">Today</button><button data-act="labstart" data-v="' + tm + '" class="' + (L.start === tm ? 'on' : '') + '">Tomorrow</button></div></div>' +
    '<button class="btn" data-act="labgo">Start experiment</button><div class="dim" style="text-align:center">Pulse picks do-it days and normal days at random in pairs, so both get the same number of days and weekdays even out. One experiment at a time keeps the result clean.</div></div>' };
}
function labSync() { const L = S.lab; if (!L) return; const n = $('#lab-name'), hb = $('#lab-habit'), mt = $('#lab-metric'); if (n) L.name = n.value; if (hb) L.habit = hb.value; if (mt) L.metric = mt.value; }
async function labAct(a, t) {
  const m = S.model, xs = (m.experiments = m.experiments || []);
  if (a === 'labtpl') { labSync(); const k = +t.dataset.v; S.lab.t = k; if (k >= 0) Object.assign(S.lab, { name: LAB_TEMPLATES[k].name, habit: LAB_TEMPLATES[k].habit, metric: LAB_TEMPLATES[k].metric }); else Object.assign(S.lab, { name: '', habit: '' }); refreshSheet(); return; }
  if (a === 'labdays') { labSync(); S.lab.days = +t.dataset.v; refreshSheet(); return; }
  if (a === 'labstart') { labSync(); S.lab.start = t.dataset.v; refreshSheet(); return; }
  if (a === 'labgo') {
    labSync(); const L = S.lab; if (!L.name.trim()) { toast('Give it a name'); return; }
    if (xs.some(x => ['running', 'planned'].includes(labStatus(x)))) { toast('Stop the current experiment first'); return; }
    const row = { name: L.name.trim(), habit: L.habit.trim(), metric: L.metric, start_day: L.start, days: L.days, schedule: makeSchedule(L.start, L.days), log: {}, status: 'running' };
    try { if (S.source !== 'demo') { const res = await restWrite('experiments', 'POST', [row], 'return=representation'); if (res && res[0]) row.id = res[0].id; } else row.id = Date.now(); } catch (e) { toast(e.message); return; }
    xs.push(row); S.lab = null; if (S.source !== 'demo') store.set('model', m); closeSheet(); renderView(); toast('Experiment started'); return;
  }
  const run = xs.find(x => ['running', 'planned'].includes(labStatus(x))); if (!run) return;
  let patch = null;
  if (a === 'labdone') { run.log = Object.assign({}, run.log || {}); run.log[todayISO()] = { done: t.dataset.v === '1' }; patch = { log: run.log }; }
  if (a === 'labstop') { run.status = 'stopped'; patch = { status: 'stopped' }; }
  try { if (S.source !== 'demo' && run.id) await restWrite('experiments?id=eq.' + run.id, 'PATCH', patch); } catch (e) { toast(e.message); return; }
  if (S.source !== 'demo') store.set('model', m); renderView(); toast(a === 'labstop' ? 'Experiment stopped' : 'Noted');
}

/* ================= pipeline health ================= */
// The pull runs at :15 past every second hour from 05 to 21 UTC. A warning shows after 3 missed runs in a row,
// so the planned night pause never triggers it.
function pipelineHealth(m) {
  const rows = (m.pulls || []).slice(), ok = rows.find(r => r.ok), last = rows[0] || null, now = Date.now();
  if (!rows.length) return { known: false };
  const okMs = ok ? Date.parse(ok.run_at) : 0; let missed = 0;
  for (let t = Math.floor(okMs / 36e5) * 36e5; t <= now - 20 * 60e3; t += 36e5) { const d = new Date(t + 15 * 60e3), h = d.getUTCHours(); if (h >= 5 && h <= 21 && (h - 5) % 2 === 0 && d.getTime() > okMs + 5 * 60e3 && d.getTime() <= now - 20 * 60e3) missed++; }
  return { known: true, okMs, last, missed, stale: missed >= 3, fails: rows.filter(r => !r.ok).length, n: rows.length };
}
const agoText = ms => { const mins = Math.round((Date.now() - ms) / 60e3); return mins < 60 ? mins + ' min ago' : mins < 48 * 60 ? Math.round(mins / 60) + ' h ago' : Math.round(mins / 1440) + ' days ago'; };
function healthCard() {
  const p = pipelineHealth(S.model);
  if (!p.known) return '<div class="card"><h3>Pipeline health</h3><div class="muted">No pull runs found yet.</div></div>';
  return '<div class="card"><h3>Pipeline health</h3><div class="kv"><span class="dim">Last good pull</span><b style="color:' + (p.stale ? 'var(--warn)' : 'var(--good)') + '">' + (p.okMs ? new Date(p.okMs).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) + ' (' + agoText(p.okMs) + ')' : 'never') + '</b><span class="dim">Latest run</span><b>' + (p.last.ok ? 'OK' : 'Failed') + ', ' + agoText(Date.parse(p.last.run_at)) + '</b><span class="dim">Failed runs</span><b>' + p.fails + ' of the last ' + p.n + '</b></div>' + (p.stale ? '<div class="ins" style="margin-top:10px"><span>⚠️</span><div>' + p.missed + ' scheduled pulls have been missed. Open the garmin-health repo on GitHub, then Actions, to see what failed.</div></div>' : '<div class="dim" style="margin-top:8px">Pulls run every 2 hours from 07:15 to 23:15 Swedish winter time. You get a warning here and on Today after 3 missed runs in a row.</div>') + '</div>';
}
