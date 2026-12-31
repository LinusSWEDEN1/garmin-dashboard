/* Pulse · body3d.js: The rotatable 3D body (WebGL, with a simpler fallback). Loaded in order by index.html; all files share one scope. */
'use strict';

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
