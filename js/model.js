/* Pulse · model.js: Export, layout, session pairing, data model, verdict, demo data. Loaded in order by index.html; all files share one scope. */
'use strict';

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
  if ((m.journal || []).length) L.push('', '## Journal (tags per day)', ...m.journal.slice(-60).map(j => '- ' + j.day + ': ' + ((j.tags || []).map(jTag).join(', ') || 'no tags') + (isNum(j.energy) ? ', energy ' + j.energy : '') + (isNum(j.soreness) ? ', soreness ' + j.soreness : '') + (j.note ? ' (' + j.note + ')' : '')));
  if ((m.experiments || []).length) L.push('', '## Lab experiments', ...m.experiments.map(x => '- ' + x.name + ' (' + labStatus(x) + ', ' + x.start_day + ', ' + x.days + ' days, measures ' + ((METRICS[x.metric] || {}).name || x.metric) + '): ' + labVerdict(labResult(m, x))));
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
  mm.pulls = [{ run_at: new Date(Date.now() - 40 * 60e3).toISOString(), ok: true }, { run_at: new Date(Date.now() - 160 * 60e3).toISOString(), ok: true }];
  mm.journal = []; for (let k = 30; k >= 1; k--) { const dd = addDays(today, -k), tg = []; if (rnd() < .25) tg.push('alcohol'); if (rnd() < .3) tg.push('sauna'); if (rnd() < .2) tg.push('stress'); if (rnd() < .15) tg.push('latemeal'); mm.journal.push({ day: dd, tags: tg, energy: 2 + Math.round(rnd() * 3), soreness: 1 + Math.round(rnd() * 3), note: null }); }
  mm.journal.forEach(j => { if (j.tags.includes('alcohol')) { const nx = mm.days.find(x => x.date === addDays(j.day, 1)); if (nx && isNum(nx.rhr)) nx.rhr += 4; } });
  const xs = addDays(today, -8); mm.experiments = [{ id: 1, name: 'No caffeine after 13:00', habit: 'No coffee, tea or energy drinks after 13:00.', metric: 'sleep', start_day: xs, days: 14, schedule: makeSchedule(xs, 14), log: {}, status: 'running' }];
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
