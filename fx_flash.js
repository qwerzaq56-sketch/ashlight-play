// Q flash (섬광): make it read as a real burst of light, not a flat overlay.
//  - light: story.js gives the flash fx a boost, so view3d's flash point light (O.flash) briefly goes very bright and
//    wide and actually lights the walls and the ground (no new light, so no shader rebuild)
//  - exposure: the 3D canvas over-exposes (css filter), then dips a little darker while the "eye" adapts, then recovers
//  - glare: a soft bloom around the lamp only
//  - sparks (streaks that cool from white to red and arc down) and dust specks the flash catches in the air
//  - shake and sound
// view3d.js and sfx.js stay untouched; the scene is reached through V3.dbgO().flash.parent.
// story.js calls FXF.flash(x, y) on the sim's "hit" event and FXF.stun(x, y) for each shadow pushed back.
(function () {
const cv = document.createElement("canvas");
cv.id = "fxf"; cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:block";
const ctx = cv.getContext("2d");
const live = [];             // running effects: { kind, x, y (cm), t0 (ms), dur (ms), pts? }
let raf = 0;
const dbg = { slow: 1 };    // FXF.slow = 8 plays the effects eight times slower (for checking frames)

function mount() { const ref = document.getElementById("cv"); if (ref && !cv.parentNode) ref.after(cv); }
if (document.readyState === "loading") addEventListener("DOMContentLoaded", mount); else mount();

const W3 = (x, y, h) => new THREE.Vector3(x / 100, h / 100, y / 100);   // same mapping as view3d's V()
function scr(x, y, h) {
  const W = innerWidth, H = innerHeight;
  if (window.V3 && V3.toScreen && x !== undefined) { const s = V3.toScreen(x, y, h); if (!s.behind) return [s.x * W, s.y * H]; }
  return [W / 2, H * 0.72];
}
function scene() { try { const o = V3.dbgO(); return o && o.flash && o.flash.parent; } catch (e) { return null; } }
// the lamp on the child's head: the highest plain mesh of the player model, read at the moment of the flash
// (the model's height differs from the sim's numbers); returns sim coordinates {x, y, h} in cm, or null
function lamp() {
  try {
    // 12-10: the kid's flash bursts in front of the hands (fx_kid.js) when it can say where; else the head lamp
    const B = window.FXK && FXK.burstPoint && FXK.burstPoint(); if (B) return { x: B.x * 100, y: B.z * 100, h: B.y * 100 };
    const pl = V3.dbgO().pl; if (!pl) return null;
    let best = null, top = -1e9; const b = new THREE.Box3();
    pl.updateMatrixWorld(true);
    pl.traverse(c => { if (c.isMesh && !c.isSkinnedMesh) { b.setFromObject(c); if (b.max.y > top) { top = b.max.y; best = b.getCenter(new THREE.Vector3()); } } });
    return best && { x: best.x * 100, y: best.z * 100, h: best.y * 100 };
  } catch (e) { return null; }
}

// round soft sprite for the smoke puffs
let tex = null;
function dotTex() {
  if (tex) return tex;
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.3, "rgba(255,255,255,0.6)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return (tex = new THREE.CanvasTexture(c));
}
const rnd = (a, b) => a + Math.random() * (b - a);
function dirRand(up) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u); return [Math.cos(a) * s, u + (up || 0), Math.sin(a) * s]; }
function add3(sc, o) { o.frustumCulled = false; o.renderOrder = 5; sc.add(o); return o; }
function drop3(o) { if (!o) return; o.parent && o.parent.remove(o); o.geometry.dispose(); o.material.dispose(); }

// sparks: thin streaks along their motion (longer the faster they fly), white-hot cooling to yellow, orange,
// dull red and out; they arc down under gravity and skip on the ground
function sparks(x, y, h, n) {
  const sc = scene(); if (!sc) return null;
  const c0 = W3(x, y, h), C = [c0.x, c0.y, c0.z], P = new Float32Array(n * 3), Vl = new Float32Array(n * 3), life = new Float32Array(n), age = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // out of the bulb sideways and upwards (elevation -15..70 deg, more of them low), mostly slow, a few fast;
    // they leave over the first ~0.1 s (age starts negative), not all in one ring
    const az = Math.random() * Math.PI * 2, el = (-15 + 85 * Math.pow(Math.random(), 1.4)) * Math.PI / 180;
    const d = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)], v = 1.8 + Math.pow(Math.random(), 1.8) * 6;
    for (let j = 0; j < 3; j++) { Vl[i * 3 + j] = d[j] * v; P[i * 3 + j] = C[j] + d[j] * rnd(0.03, 0.09); }
    life[i] = rnd(0.45, 1.5); age[i] = -Math.pow(Math.random(), 1.5) * 0.1;
  }
  const seg = new Float32Array(n * 6), col = new Float32Array(n * 6), geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(seg, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const L = add3(sc, new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  const HEAT = [[0, 1, 1, 0.95], [0.12, 1, 0.9, 0.55], [0.4, 1, 0.55, 0.15], [0.75, 0.75, 0.18, 0.03], [1, 0, 0, 0]];
  const heat = a => { for (let k = 1; k < HEAT.length; k++) if (a <= HEAT[k][0]) { const A = HEAT[k - 1], B = HEAT[k], t = (a - A[0]) / (B[0] - A[0]); return [A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t, A[3] + (B[3] - A[3]) * t]; } return [0, 0, 0]; };
  return {
    step(dt) {
      for (let i = 0; i < n; i++) {
        const o = i * 3, s = i * 6; age[i] += dt;
        if (age[i] < 0 || age[i] >= life[i]) { for (let j = 0; j < 6; j++) col[s + j] = 0; continue; }
        const f = Math.exp(-0.45 * dt); Vl[o] *= f; Vl[o + 1] = Vl[o + 1] * f - 9.8 * dt; Vl[o + 2] *= f;
        P[o] += Vl[o] * dt; P[o + 1] += Vl[o + 1] * dt; P[o + 2] += Vl[o + 2] * dt;
        if (P[o + 1] < 0.02) { P[o + 1] = 0.02; Vl[o + 1] *= -rnd(0.2, 0.45); const sp = Math.hypot(Vl[o], Vl[o + 2]) * 0.6, a = Math.atan2(Vl[o + 2], Vl[o]) + rnd(-0.6, 0.6); Vl[o] = Math.cos(a) * sp; Vl[o + 2] = Math.sin(a) * sp; }
        // streak = the distance covered in ~1/25 s (camera shutter), at most 35 cm
        let tx = Vl[o] * 0.04, ty = Vl[o + 1] * 0.04, tz = Vl[o + 2] * 0.04; const l = Math.hypot(tx, ty, tz); if (l > 0.35) { tx *= 0.35 / l; ty *= 0.35 / l; tz *= 0.35 / l; }
        seg[s] = P[o]; seg[s + 1] = P[o + 1]; seg[s + 2] = P[o + 2]; seg[s + 3] = P[o] - tx; seg[s + 4] = P[o + 1] - ty; seg[s + 5] = P[o + 2] - tz;
        const c = heat(age[i] / life[i]), fl = 0.7 + 0.3 * Math.random();
        col[s] = c[0] * fl; col[s + 1] = c[1] * fl; col[s + 2] = c[2] * fl; col[s + 3] = c[0] * 0.12; col[s + 4] = c[1] * 0.08; col[s + 5] = c[2] * 0.05;
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
    },
    drop() { drop3(L); },
  };
}

// dust: specks already hanging in the air that the flash catches: tiny and of mixed sizes, most drifting slowly
// around the child, some kicked outwards; bright for an instant, then a faint twinkle as they settle and fade
const DUST_VS = [
  "attribute float aSize; attribute float aPh; uniform float uScale; uniform float uTime; uniform float uGain; varying float vA;",
  "void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); float px = aSize * uScale / -mv.z;",
  "  vA = uGain * (0.55 + 0.45 * sin(uTime * (5.0 + aPh * 9.0) + aPh * 40.0)) * min(1.0, px);",
  "  gl_PointSize = max(1.0, px); gl_Position = projectionMatrix * mv; }"].join("\n");
const DUST_FS = [
  "uniform vec3 uColor; varying float vA;",
  "void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.05, d); gl_FragColor = vec4(uColor, vA * a * a); }"].join("\n");
function dust(x, y, h, n) {
  const sc = scene(); if (!sc) return null;
  const c0 = W3(x, y, h), C = [c0.x, c0.y, c0.z], P = new Float32Array(n * 3), Vl = new Float32Array(n * 3), sz = new Float32Array(n), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = dirRand(), kick = Math.random() < 0.3, r = kick ? rnd(0, 0.2) : Math.cbrt(Math.random()) * 1.8, v = kick ? rnd(1.5, 4) : rnd(0.05, 0.5);
    for (let j = 0; j < 3; j++) { P[i * 3 + j] = C[j] + d[j] * r; Vl[i * 3 + j] = d[j] * v; }
    if (P[i * 3 + 1] < 0.05) P[i * 3 + 1] = rnd(0.05, 0.4);
    sz[i] = 0.002 + Math.pow(Math.random(), 3) * 0.01; ph[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(P, 3)); geo.setAttribute("aSize", new THREE.BufferAttribute(sz, 1)); geo.setAttribute("aPh", new THREE.BufferAttribute(ph, 1));
  const U = { uScale: { value: 300 }, uTime: { value: 0 }, uGain: { value: 0 }, uColor: { value: new THREE.Color(0xfff1d6) } };
  const pts = add3(sc, new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms: U, vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  let t = 0;
  return {
    step(dt, k) {
      t += dt; const f = Math.exp(-1.3 * dt), j = 0.5 * dt;
      for (let i = 0; i < n * 3; i += 3) {
        Vl[i] = Vl[i] * f + (Math.random() - 0.5) * j; Vl[i + 1] = Vl[i + 1] * f - 0.05 * dt + (Math.random() - 0.5) * j; Vl[i + 2] = Vl[i + 2] * f + (Math.random() - 0.5) * j;
        P[i] += Vl[i] * dt; P[i + 1] += Vl[i + 1] * dt; P[i + 2] += Vl[i + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      const gl = document.getElementById("gl"); U.uScale.value = (gl ? gl.height : innerHeight) / 2;
      U.uTime.value = t;
      U.uGain.value = (t < 0.04 ? t / 0.04 : 0.3 + 0.7 * Math.exp(-(t - 0.04) / 0.22)) * (1 - Math.pow(k, 1.5));
    },
    drop() { drop3(pts); },
  };
}

// dark smoke where a shadow is pushed back
function smoke(x, y, h, n) {
  const sc = scene(); if (!sc) return null;
  const c0 = W3(x, y, h), C = [c0.x, c0.y, c0.z], P = new Float32Array(n * 3), Vl = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const d = dirRand(), r = rnd(0, 0.3), v = rnd(0.6, 2.2); for (let j = 0; j < 3; j++) { P[i * 3 + j] = C[j] + d[j] * r; Vl[i * 3 + j] = d[j] * v; } }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
  const pts = add3(sc, new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.12, map: dotTex(), color: 0x10131a, transparent: true, depthWrite: false })));
  return {
    step(dt, k) {
      const f = Math.exp(-2.2 * dt);
      for (let i = 0; i < n * 3; i += 3) { Vl[i] *= f; Vl[i + 1] = Vl[i + 1] * f + 0.3 * dt; Vl[i + 2] *= f; P[i] += Vl[i] * dt; P[i + 1] += Vl[i + 1] * dt; P[i + 2] += Vl[i + 2] * dt; }
      geo.attributes.position.needsUpdate = true; pts.material.opacity = Math.max(0, 1 - Math.pow(k, 1.2));
    },
    drop() { drop3(pts); },
  };
}

function flash(x, y) {
  mount();
  const t0 = performance.now();
  const L = lamp(); let h = 120; if (L) { x = L.x; y = L.y; h = L.h; }
  live.push({ kind: "flash", x, y, h, t0, dur: 1800, parts: [dust(x, y, h, 500), sparks(x, y, h, 110)].filter(Boolean) });
  shake(t0, 7, 420);
  sound();
  if (!raf) { last = t0; raf = requestAnimationFrame(tick); }
}
function stun(x, y) {
  live.push({ kind: "stun", x, y, t0: performance.now(), dur: 900, parts: [smoke(x, y, 110, 40)].filter(Boolean) });
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
}

let sh = null;
function shake(t0, amp, dur) { sh = { t0, amp, dur, ph: Math.random() * 10 }; }
function doShake(now) {
  const els = [document.getElementById("gl"), document.getElementById("cv")];
  if (!sh) return;
  const k = (now - sh.t0) / (sh.dur * dbg.slow);
  if (k >= 1) { for (const e of els) if (e) e.style.transform = ""; sh = null; return; }
  // one hard kick, then a damped wobble (smoother than random jitter)
  const t = (now - sh.t0) / 1000 / dbg.slow, a = sh.amp * Math.exp(-k * 4);
  const dx = a * Math.sin(t * 55 + sh.ph), dy = a * 0.7 * Math.cos(t * 47 + sh.ph * 1.3);
  for (const e of els) if (e) e.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
}

// exposure curve over time t (s): blows out, comes back, dips darker while the eye adapts, recovers
function exposure(t) {
  const up = Math.min(1, t / 0.03), hot = up * Math.exp(-Math.max(0, t - 0.03) / 0.16);
  const dip = t > 0.15 ? 0.3 * Math.sin(Math.min(1, (t - 0.15) / 1.2) * Math.PI) * Math.exp(-(t - 0.15) / 0.9) : 0;
  return { b: 1 + 2.6 * hot - dip, s: 1 - 0.55 * hot, c: 1 - 0.12 * hot, blur: 1.6 * hot };
}

let last = 0;
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000) / dbg.slow; last = now;
  const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
  doShake(now);
  const gl = document.getElementById("gl"); let ex = null;
  for (let i = live.length - 1; i >= 0; i--) {
    const f = live[i], k = (now - f.t0) / (f.dur * dbg.slow);
    if (k >= 1) { for (const b of f.parts) b.drop(); live.splice(i, 1); continue; }
    for (const b of f.parts) b.step(dt, k);
    if (f.kind !== "flash") continue;
    const t = (now - f.t0) / 1000 / dbg.slow, e = exposure(t);
    if (!ex || e.b > ex.b) ex = e;
    // glare: soft bloom on the lamp, gone in about half a second
    const g0 = Math.exp(-t / 0.18); if (g0 > 0.01) {
      const [cx, cy] = scr(f.x, f.y, f.h), r = Math.hypot(W, H) * (0.12 + 0.18 * (1 - g0));
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(255,250,235,${(0.9 * g0).toFixed(3)})`); g.addColorStop(0.2, `rgba(255,228,180,${(0.35 * g0).toFixed(3)})`); g.addColorStop(1, "rgba(255,200,120,0)");
      ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "source-over";
    }
  }
  if (gl) gl.style.filter = ex && Math.abs(ex.b - 1) > 0.005 ? `brightness(${ex.b.toFixed(3)}) saturate(${ex.s.toFixed(3)}) contrast(${ex.c.toFixed(3)})${ex.blur > 0.05 ? ` blur(${ex.blur.toFixed(2)}px)` : ""}` : "";
  if (live.length || sh) raf = requestAnimationFrame(tick); else { raf = 0; ctx.clearRect(0, 0, W, H); if (gl) gl.style.filter = ""; }
}

// ---- sound: crack + boom + bright whoosh + shimmer, through SFX's effect bus so the volume sliders apply ----
let nb = null;
function sound() {
  const d = window.SFX && SFX.dbg; if (!d || !d.ac) return;
  const ac = d.ac, out = (d.bus && d.bus.fx) || d.master, t = ac.currentTime;
  if (!nb) { nb = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const a = nb.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
  const env = (g, a, peak, dec, at) => { g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(peak, t + at + a); g.gain.exponentialRampToValueAtTime(0.0001, t + at + a + dec); };
  const nz = (type, f0, f1, q, peak, a, dec, at = 0) => {
    const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = nb; fl.type = type; fl.frequency.setValueAtTime(f0, t + at); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + at + a + dec); fl.Q.value = q;
    env(g, a, peak, dec, at); s.connect(fl); fl.connect(g); g.connect(out); s.start(t + at); s.stop(t + at + a + dec + 0.05);
  };
  const osc = (type, f0, f1, peak, a, dec, at = 0) => {
    const s = ac.createOscillator(), g = ac.createGain();
    s.type = type; s.frequency.setValueAtTime(f0, t + at); if (f1) s.frequency.exponentialRampToValueAtTime(f1, t + at + a + dec);
    env(g, a, peak, dec, at); s.connect(g); g.connect(out); s.start(t + at); s.stop(t + at + a + dec + 0.05);
  };
  nz("highpass", 2500, 0, 0.7, 0.9, 0.001, 0.07);          // crack: the sharp "팍"
  osc("sine", 150, 36, 0.9, 0.003, 0.55);                  // boom underneath
  osc("triangle", 75, 30, 0.35, 0.004, 0.4);
  nz("bandpass", 1200, 7500, 1.2, 0.45, 0.01, 0.6);        // bright whoosh rising outwards
  osc("sine", 1568, 0, 0.07, 0.01, 0.9, 0.02);             // shimmer of light
  osc("sine", 2349, 0, 0.05, 0.01, 0.7, 0.03);
  nz("lowpass", 700, 200, 0.5, 0.22, 0.02, 1.3, 0.05);     // air settling after
}

window.FXF = { flash, stun, get slow() { return dbg.slow; }, set slow(v) { dbg.slow = v; }, get live() { return live.length; } };
})();
