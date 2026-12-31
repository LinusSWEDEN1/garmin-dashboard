/* Pulse · charts.js: Charts, heart rate zone insights, icons. Loaded in order by index.html; all files share one scope. */
'use strict';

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
