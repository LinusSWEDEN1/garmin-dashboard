/* Pulse · views.js: Rendering, screens, sheets, body metrics, weekly plan. Loaded in order by index.html; all files share one scope. */
'use strict';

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
  if (title === 'greet' && S.model && S.source !== 'demo') { const p = pipelineHealth(S.model); if (p.known && p.stale) b += '<div class="banner">Garmin data has not updated for ' + agoText(p.okMs).replace(' ago', '') + ' (' + p.missed + ' scheduled pulls missed). Check Settings, Pipeline health.</div>'; }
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
  h += journalCard(7.55);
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
  h += labCard(6) + journalImpactCard(7);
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
  return { title: 'Settings', html: '<div class="stack"><div class="card"><div class="kv"><span class="dim">App version</span><b>' + APP_VERSION + '</b><span class="dim">Account</span><b>' + esc(demo ? 'Demo mode' : (auth.s && auth.s.email) || 'Signed in') + '</b><span class="dim">Data</span><b>' + esc(S.source === 'cache' ? 'Saved copy' : S.source === 'demo' ? 'Synthetic' : 'Live from your Supabase') + '</b>' + (S.model ? '<span class="dim">Updated</span><b>' + syncText().replace('synced ', '') + '</b><span class="dim">Days loaded</span><b>' + S.model.days.length + '</b>' : '') + '</div></div>' + healthCard() + prefsCard() + phaseCard() + bodyCard() + zoneSetCard() + sourcesCard() + lockinCard() +
    (demo ? '<div class="card"><h3>Preview a state</h3><div class="seggrp">' + seg + '</div></div>' : '') +
    '<button class="btn" data-act="refresh">Refresh now</button>' + (demo ? '' : '<button class="btn ghost" data-act="clearcache">Clear saved copy</button>') + '<button class="btn ghost" data-act="signout">' + (demo ? 'Exit demo' : 'Sign out') + '</button>' +
    '<div class="card why"><h3>Rule constants</h3>Baseline window ' + RULES.window + ' days · flag at ' + RULES.zFlag + ' robust SD · preview from day ' + RULES.minPreview + ' · live from day ' + RULES.minLive + '. Edit RULES at the top of app.js to tune.</div></div>' };
}
function buildSheet(key) {
  return key === 'verdict' ? sheetVerdict() : key === 'plan' ? sheetPlan() : key === 'settings' ? sheetSettings() : key === 'zones' ? sheetZones() : key === 'rx' ? sheetRx() : key === 'body' ? sheetBody() : key === 'log' ? sheetLog() : key === 'caps' ? sheetCaps() : key === 'journal' ? sheetJournal() : key === 'lab' ? sheetLab() : key.startsWith('lift:') ? sheetLift(key.slice(5)) : key.startsWith('sess:') ? sheetSession(key.slice(5)) : key === 'crew' ? sheetCrew() : key.startsWith('day:') ? sheetDay(key.slice(4)) : key.startsWith('act:') ? sheetAct(key.slice(4)) : SIGK[key] ? sheetSignal(key) : null;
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
function latestHeight() { return CFG.HEIGHT_CM || 200; } // fixed: 200 cm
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
  const m = S.model, rows = m.body || [], last = rows[rows.length - 1] || {}, lc = last.c || {}, sex = store.get('sex') || 'male';
  const inp = (id, label, ph, val) => '<div><div class="flabel">' + label + '</div><input class="inp" id="bm-' + id + '" inputmode="decimal" autocomplete="off" placeholder="' + (ph == null ? '' : esc(ph)) + '" value="' + (val == null ? '' : esc(val)) + '"></div>';
  let h = '<div class="stack">' + bodyTrendCard(0) + '<div class="card" style="--i:1"><h3>New measurement</h3><div class="fgrid"><div><div class="flabel">Date</div><input class="inp" type="date" id="bm-day" value="' + todayISO() + '"></div>' + inp('weight', 'Weight kg', last.weight_kg) + inp('bf', 'Body fat %', last.bodyfat_pct) + '</div>' +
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
  const row = { day, weight_kg: val('weight') != null ? val('weight') : (prev.weight_kg != null ? prev.weight_kg : null), bodyfat_pct: val('bf') != null ? val('bf') : (prev.bodyfat_pct != null ? prev.bodyfat_pct : null), height_cm: latestHeight(), c, source: 'manual' };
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
  const bf = navyBF(sex, latestHeight(), val('neck') || lc.neck, val('waist') || lc.waist, val('hips') || lc.hips);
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
