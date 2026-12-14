// The kid's flash and light-shot (fx_kid.js, FXK): arm / upper-body motion laid over the walk, and the light at the hand.
//  - flash (Q): the right arm reaches out (Mixamo "Reaching Out", sped up) and comes back. story.js calls FXK.flash().
//  - light shot (G / right click): the light gathers in the right hand first (motes drawn in, a growing glow), then the
//    arm throws it (Mixamo "Casting Spell", the wind-up and the throw only) and the orb flies off trailing golden wisps,
//    as on the design page's light-orb picture. story.js calls FXK.charge(), FXK.aimAt(aim) while gathering, and
//    FXK.fire(aim) when it hands the shot to the sim (the sim's rule and numbers are unchanged; the input comes later).
//  - view3d.js calls FXK.step(rig, dt) right after the kid's mixer update, before the matrices are read.
// Clips: gen/art/child_fx (retargeted onto the kid's rig with Tools/blender/retarget_mixamo.py) -> models/child_*_anim.json
(function () {
const T = THREE, V = () => new T.Vector3();
const CHARGE = 2.04;          // seconds of gathering before the throw (story.js reads FXK.CHARGE); 12-10: was 0.45, now the chained clip's release
// clip time windows (s): where each motion is taken from its Mixamo clip
const CFG = {
  reach: { a: 0.4, b: 3.2, out: 0.14, hold: 0.42, back: 0.4 },          // arm up and out, held, eased back
  cast: { a: 4.75, b: 5.2, c: 5.5, throwT: 0.14, hold: 0.22, back: 0.4 },  // a->b wind-up while gathering, b->c the throw
  col: 0xffc979, spineW: 0.3, orbD: 0.26,   // orbD: flying orb diameter (m), about the bulb head as in the picture
};
const ARM_R = ["clavicle_r", "upperarm_r", "upperarm_twist_01_r", "lowerarm_r", "lowerarm_twist_01_r", "hand_r"]
  .concat(["thumb", "index", "middle", "ring", "pinky"].flatMap(f => [1, 2, 3].map(i => `${f}_0${i}_r`)));
const ARM_L = ARM_R.map(n => n.replace(/_r$/, "_l"));
const UPPER = ["spine_01", "spine_02", "spine_03"].concat(ARM_R, ARM_L);

// --- clips: quaternion tracks as interpolants, sampled at any clip time ---
const CL = {};
function load(name, url) {
  fetch(url).then(r => r.json()).then(a => {
    const tr = {};
    for (const t of a.tracks) if (t.n.endsWith(".quaternion")) tr[t.n.slice(0, -11)] = new T.QuaternionKeyframeTrack(t.n, t.t, t.v).createInterpolant();
    const pp = a.tracks.find(t => t.n === "pelvis.position");   // the stance's height and sway
    CL[name] = { dur: a.duration, tr, pelvis: pp ? new T.VectorKeyframeTrack(pp.n, pp.t, pp.v).createInterpolant() : null };
  });
}
load("reach", "models/child_reach_anim.json?v=1210a");
load("cast", "models/child_cast_anim.json?v=1210a");

const ease = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const Q = new T.Quaternion();
function pose(rig, clip, ct, w, bones) {
  const c = CL[clip]; if (!c || w <= 0 || CFG.noPose) return;   // noPose: the page plays a whole clip itself, only the light is drawn here
  for (const n of bones) {
    const b = boneOf(rig, n), I = c.tr[n]; if (!b || !I) continue;
    const v = I.evaluate(ct); Q.set(v[0], v[1], v[2], v[3]).normalize();
    b.quaternion.slerp(Q, w * (n.startsWith("spine") ? CFG.spineW : 1));   // the clip's spine bends for a crouch the legs don't do
  }
}
function boneOf(rig, n) { const m = rig.fxkBones || (rig.fxkBones = {}); if (!(n in m)) m[n] = rig.obj.getObjectByName(n) || null; return m[n]; }

// --- light: soft round sprites, a glassy shell and crackling filaments (the design page's light-orb picture), all additive ---
let S = null;
function canvasTex(n, draw) { const c = document.createElement("canvas"); c.width = c.height = n; draw(c.getContext("2d"), n); return new T.CanvasTexture(c); }
function tex() {
  return canvasTex(64, (x, n) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,240,200,0.85)"); g.addColorStop(0.6, "rgba(255,190,90,0.25)"); g.addColorStop(1, "rgba(255,160,60,0)");
    x.fillStyle = g; x.fillRect(0, 0, n, n); });
}
// the orb's glass: faint inside, a bright rim, a small highlight up and to the left
function shellTex() {
  return canvasTex(128, (x, n) => { const h = n / 2, g = x.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, "rgba(255,230,180,0.10)"); g.addColorStop(0.62, "rgba(255,220,160,0.16)"); g.addColorStop(0.8, "rgba(255,236,200,0.75)");
    g.addColorStop(0.88, "rgba(255,200,120,0.35)"); g.addColorStop(1, "rgba(255,170,80,0)"); x.fillStyle = g; x.fillRect(0, 0, n, n);
    const s = x.createRadialGradient(h * 0.72, h * 0.62, 0, h * 0.72, h * 0.62, h * 0.22); s.addColorStop(0, "rgba(255,255,255,0.8)"); s.addColorStop(1, "rgba(255,255,255,0)");
    x.fillStyle = s; x.fillRect(0, 0, n, n); });
}
// filaments inside the orb: forked jagged lines from the middle out to the glass; a few variants swapped to crackle
function crackTex(seed) {
  let r = seed * 9301 + 49297; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  return canvasTex(128, (x, n) => { const h = n / 2; x.lineCap = "round"; x.shadowColor = "rgba(255,200,110,1)"; x.shadowBlur = 6;
    const bolt = (px, py, a, len, w) => { x.lineWidth = w; x.beginPath(); x.moveTo(px, py);
      for (let i = 0; i < 6; i++) { a += (rnd() - 0.5) * 1.1; px += Math.cos(a) * len / 6; py += Math.sin(a) * len / 6; x.lineTo(px, py);
        if (w > 1 && rnd() < 0.3) { x.stroke(); bolt(px, py, a + (rnd() - 0.5) * 1.6, len * 0.45, w * 0.6); x.beginPath(); x.moveTo(px, py); x.lineWidth = w; } }
      x.stroke(); };
    x.strokeStyle = "rgba(255,246,220,0.95)";
    for (let i = 0, m = 5 + Math.floor(rnd() * 3); i < m; i++) bolt(h, h, rnd() * 6.283, h * (0.55 + rnd() * 0.25), 2.2); });
}
function init() {
  // 12-14: every chapter builds a new scene (view3d build): start over in it, or everything here is drawn into the old, dropped one
  if (S && window.V3 && V3.scene && S.scene !== V3.scene) { S = null; st.reach = st.cast = st.fl = st.sh = st.fp = null; }
  if (S || !window.V3 || !V3.scene) return !!S;
  const scene = V3.scene, map = tex();
  const mk = (m = map) => { const s = new T.Sprite(new T.SpriteMaterial({ map: m, color: CFG.col, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false })); s.visible = false; s.renderOrder = 100; scene.add(s); return s; };   // after the kid's see-through coat pass, which would paint over it
  const shell = shellTex(), cracks = [1, 2, 3, 4].map(crackTex);
  // ash: dark, normal-blended flakes for where an orb lands
  const ashMat = new T.SpriteMaterial({ map, color: 0x15110d, transparent: true, depthWrite: false });
  S = { scene, map, mk, shell, cracks, ashMat, glow: mk(), ring: mk(), flare: mk(), light: new T.PointLight(CFG.col, 0, 3.5, 1.6), motes: [], free: [], ash: [], trails: new Map() };
  S.hand = orbParts();   // the orb as it forms in the hand
  scene.add(S.light);
  makeLines(); makeLoops(); S.warm = 2;
  return true;
}
function makeLines() {
  if (S.lines) return;
  S.lines = [];
  for (let i = 0; i < 3 * STR; i++) {
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(NL * 3), 3)); g.setAttribute("color", new T.BufferAttribute(new Float32Array(NL * 3), 3));
    const l = new T.Line(g, new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    l.frustumCulled = false; l.renderOrder = 100; l.visible = false; S.scene.add(l); S.lines.push(l);
  }
}
function makeLoops() {
  if (S.loops) return;
  const pts = []; for (let i = 0; i <= 48; i++) { const t = i / 48 * 6.283; pts.push(new T.Vector3(Math.cos(t), Math.sin(t) * 0.55, 0)); }
  const geo = new T.BufferGeometry().setFromPoints(pts);
  S.loops = [0, 1].map(i => { const l = new T.Line(geo, new T.LineBasicMaterial({ color: 0xffd28a, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    l.renderOrder = 100; l.visible = false; l.rotation.set(0.6 + i * 1.3, i * 0.9, 0); S.scene.add(l); return l; });
}
// 12-10: build the shaders the first throw needs on the first frames instead (that throw hitched 40-80 ms x3).
// They are drawn once, invisible, by the real render: renderer.compile() keys them for the canvas, but the game draws into
// the bloom target, so the throw still built new ones. Next frame's step hides them again.
function warmFrame() {
  S.warm--;
  if (!S.ashW) { S.ashW = new T.Sprite(S.ashMat.clone()); S.ashW.material.opacity = 0; S.scene.add(S.ashW); }   // same shader as ashMat
  S.ashW.position.copy(HP);
  S.lines.forEach(l => (l.visible = true));   // colours are still all zero: additive black
  S.loops.forEach(l => { l.visible = true; l.position.copy(HP); l.material.opacity = 0; });
  if (!S.warm) S.scene.remove(S.ashW);   // no dispose(): that would free the shared program before the real ash uses it
}
// one orb = core + glass + filaments + halo, drawn at p with diameter d (m); a = how far the glass has closed (0..1)
function orbParts() { return { core: S.mk(), shell: S.mk(S.shell), crack: S.mk(S.cracks[0]), halo: S.mk(), ct: 0 }; }
function orbShow(o, on) { for (const k of ["core", "shell", "crack", "halo"]) o[k].visible = on; }
function orbDraw(o, p, d, a, dt, now, ph = 0) {
  orbShow(o, true); const fl = 0.88 + 0.12 * Math.sin(now * 37 + ph) * Math.sin(now * 21 + ph * 2);
  for (const k of ["core", "shell", "crack", "halo"]) o[k].position.copy(p);
  o.halo.scale.setScalar(d * 2.4 * fl); o.halo.material.opacity = 0.16 + 0.12 * a;   // kept low: a wide saturated patch makes the bloom pass show blocks
  o.core.scale.setScalar(d * (0.36 + 0.08 * fl)); o.core.material.opacity = 0.9; o.core.material.color.setHex(0xfff0d0);
  o.shell.scale.setScalar(d * 1.15); o.shell.material.opacity = 0.8 * a;
  o.ct -= dt; if (o.ct <= 0) { o.ct = 0.05 + Math.random() * 0.05; o.crack.material.map = S.cracks[Math.floor(Math.random() * S.cracks.length)]; o.crack.material.rotation = Math.random() * 6.283; }
  o.crack.scale.setScalar(d * 1.05); o.crack.material.opacity = (0.3 + 0.55 * a) * fl; o.crack.material.color.setHex(0xffe2a8);
}
function mote(p, v, life, size, opt = {}) {
  const s = S.free.pop() || S.mk(); s.visible = true; s.position.copy(p); s.material.opacity = 0;
  S.motes.push(Object.assign({ s, v: v.clone(), t: 0, life, size }, opt));
}

// --- state ---
const st = { reach: null, cast: null, aim: null };
const FXK = { CHARGE, CFG, st };
// --- flash in the game (12-10, from the test page fx_kid.html): Standing Block Idle laid over whatever the mixer plays.
// The body leans a little forward; hands and feet move along IK paths on the way in and out; while standing, the root
// moves back (so the clip's front foot lands where the front foot already stands) and only the back foot steps.
// The light bursts in front of the hands (FXK.burstPoint, read by fx_flash.js's lamp()) and the bulb on the head lights up.
// The sim's flash is instant, so the burst is placed where the hands will be at the clip's peak.
load("block", "models/flash/kid_block_arms_out_anim.json?v=1210a");
const FLG = { pk: 0.167, len: 0.97, fin: 0.2, fout: 0.35, lean: 0.15, fb: 0.18, fu: 0.15 };
const BODY = ["pelvis", "spine_01", "spine_02", "spine_03"].concat(ARM_R, ARM_L), LEGB = ["thigh_l", "calf_l", "foot_l", "ball_l", "thigh_r", "calf_r", "foot_r", "ball_r"];
const SIDES = [["upperarm_r", "lowerarm_r", "hand_r"], ["upperarm_l", "lowerarm_l", "hand_l"]], LEGS = [["thigh_r", "calf_r", "foot_r"], ["thigh_l", "calf_l", "foot_l"]];
const UPV = new T.Vector3(0, 1, 0), QA = new T.Quaternion(), QB = new T.Quaternion(), VA = V(), VB = V(), VC = V(), VT = V();
function poseFull(rig, clip, ct, w, bones, pel) {   // like pose(), but the spine at full weight; pel: the pelvis height too
  const c = CL[clip]; if (!c || w <= 0) return;
  for (const n of bones) { const b = boneOf(rig, n), I = c.tr[n]; if (!b || !I) continue; const v = I.evaluate(ct); Q.set(v[0], v[1], v[2], v[3]).normalize(); b.quaternion.slerp(Q, w); }
  if (pel && c.pelvis) { const b = boneOf(rig, "pelvis"), v = c.pelvis.evaluate(ct); if (b) b.position.lerp(VT.set(v[0], v[1], v[2]), w); }
}
function rotWorld(b, q) { b.getWorldQuaternion(QA); b.parent.getWorldQuaternion(QB); QA.premultiply(q); b.quaternion.copy(QB.invert().multiply(QA)); b.updateMatrixWorld(true); }
function ik2(up, lo, hd, t) {   // bend the middle joint to the right reach, then swing the upper bone onto the target
  up.getWorldPosition(VA); lo.getWorldPosition(VB); hd.getWorldPosition(VC);
  const l1 = VA.distanceTo(VB), l2 = VB.distanceTo(VC), d = Math.min(Math.max(VA.distanceTo(t), 0.02), (l1 + l2) * 0.999);
  const ba = VA.clone().sub(VB), bc = VC.clone().sub(VB), n = ba.clone().cross(bc);
  if (n.lengthSq() > 1e-10) { n.normalize(); const cur = ba.angleTo(bc), want = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
    rotWorld(lo, new T.Quaternion().setFromAxisAngle(n, want - cur)); hd.getWorldPosition(VC); }
  rotWorld(up, new T.Quaternion().setFromUnitVectors(VC.sub(VA).normalize(), VT.copy(t).sub(VA).normalize()));
}
const handsNow = rig => { const ch = boneOf(rig, "spine_03"); return SIDES.map(sd => ch.worldToLocal(boneOf(rig, sd[2]).getWorldPosition(V()))); };
const feetNow = rig => LEGS.map(lg => rig.wrap.worldToLocal(boneOf(rig, lg[2]).getWorldPosition(V())));
function sampleAt(rig, ct) {   // hands (chest space), feet and hands' midpoint (wrap space) in the clip's pose at ct; the rig is left as it was
  const all = BODY.concat(LEGB).map(n => boneOf(rig, n)).filter(Boolean), keep = all.map(b => b.quaternion.clone()), pel = boneOf(rig, "pelvis"), pp = pel && pel.position.clone();
  poseFull(rig, "block", ct, 1, BODY.concat(LEGB), true); rig.obj.updateMatrixWorld(true);
  const h = handsNow(rig), f = feetNow(rig), mid = rig.wrap.worldToLocal(boneOf(rig, "hand_r").getWorldPosition(V()).add(boneOf(rig, "hand_l").getWorldPosition(V())).multiplyScalar(0.5));
  const ch = rig.wrap.worldToLocal(boneOf(rig, "spine_03").getWorldPosition(V()));
  all.forEach((b, i) => b.quaternion.copy(keep[i])); if (pel) pel.position.copy(pp); rig.obj.updateMatrixWorld(true);
  return { h, f, mid, fw: mid.clone().sub(ch).setY(0).normalize() };
}
function flPrep(rig) {   // the flash's plan, made once per press (fx_flash.js asks for the burst point just before FXK.flash)
  if (st.fp && performance.now() - st.fp.at < 150) return st.fp;
  rig.obj.position.set(0, 0, 0); rig.obj.updateMatrixWorld(true);
  const standing = !(rig.sp > 0.15), s = handsNow(rig), fs = feetNow(rig), A = sampleAt(rig, 0), P = sampleAt(rig, FLG.pk);
  // front foot: the clip's front foot. The root only ever moves back (never forward), whatever the stance was
  const fr = A.f[0].dot(P.fw) > A.f[1].dot(P.fw) ? 0 : 1, off = fs[fr].clone().sub(A.f[fr]).setY(0), fwd = off.dot(P.fw);
  if (fwd > 0) off.addScaledVector(P.fw, -fwd);
  const BL = P.mid.clone().addScaledVector(P.fw, FLG.fb).add(off); BL.y += FLG.fu;
  return (st.fp = { at: performance.now(), standing, s, e: A.h, fs, fe: A.f.map(f => f.clone().add(off)), fr, off, fw: P.fw, BL });
}
function bulbOf(rig) {   // the glass globe on the head: its centre is about 11 cm above the head bone
  if (!rig.fxBulb) { const hd = boneOf(rig, "head"); rig.obj.updateMatrixWorld(true); const c = hd.getWorldPosition(V()).add(new T.Vector3(0.009, 0.112, 0.008).multiplyScalar(rig.obj.scale.x / 1.25));
    rig.fxBulb = new T.Object3D(); rig.fxBulb.position.copy(hd.worldToLocal(c)); hd.add(rig.fxBulb); }
  return rig.fxBulb.getWorldPosition(V());
}
FXK.burstPoint = () => (CFG.noPose || !S || !S.rig ? null : S.rig.wrap.localToWorld(flPrep(S.rig).BL.clone()));
FXK.flash = () => {
  if (CFG.noPose || !S || !S.rig) { st.reach = { t: 0 }; return; }
  const rig = S.rig, fp = flPrep(rig), B = rig.wrap.localToWorld(fp.BL.clone());
  st.fl = { t: 0, fp, lw: fp.standing ? 1 : 0, so: null }; st.fp = null;
  FXK.headFlash(() => bulbOf(rig), () => B);
};
function flStep(rig, dt) {
  const f = st.fl, fp = f.fp; f.t += FXK.freeze ? 0 : dt; const t = f.t;
  if (t >= FLG.len) { rig.obj.position.set(0, 0, 0); st.fl = null; return; }
  const win = ease(t / FLG.fin), out = t > FLG.len - FLG.fout, wout = out ? 1 - ease((t - FLG.len + FLG.fout) / FLG.fout) : 1, w = Math.min(win, wout);
  // legs and root only while standing; walking off fades them out
  f.lw = fp.standing && !(rig.sp > 0.15) ? Math.min(1, f.lw + dt * 5) : Math.max(0, f.lw - dt * 5);
  poseFull(rig, "block", t, w, BODY); if (f.lw > 0) poseFull(rig, "block", t, w * f.lw, LEGB, true);
  const fw = fp.fw.clone().transformDirection(rig.wrap.matrixWorld), ax = new T.Vector3().crossVectors(UPV, fw.setY(0).normalize()).normalize();
  rig.obj.position.copy(fp.off).multiplyScalar(w * f.lw); rig.obj.updateMatrixWorld(true);
  rotWorld(boneOf(rig, "spine_01"), new T.Quaternion().setFromAxisAngle(ax, FLG.lean * 0.4 * w));
  rotWorld(boneOf(rig, "spine_02"), new T.Quaternion().setFromAxisAngle(ax, FLG.lean * 0.6 * w));
  rig.obj.updateMatrixWorld(true);
  if (f.lw > 0) LEGS.forEach((lg, i) => {   // front foot stays put; the back foot is lifted and set down (back on the way in, home on the way out)
    let P;
    if (i === fp.fr) P = fp.fs[i].clone();
    else { const a = out ? fp.fe[i] : fp.fs[i], b = out ? fp.fs[i] : fp.fe[i], e = out ? 1 - wout : win; P = a.clone();
      if (a.distanceTo(b) > 0.03) { const g0 = Math.min(1, Math.max(0, (e - 0.05) / 0.75)); P.lerp(b, g0 * g0 * (3 - 2 * g0)); P.y += 0.08 * Math.pow(Math.sin(Math.PI * g0), 0.5); } }
    const W = rig.wrap.localToWorld(P), cur = boneOf(rig, lg[2]).getWorldPosition(V());
    ik2(boneOf(rig, lg[0]), boneOf(rig, lg[1]), boneOf(rig, lg[2]), cur.lerp(W, f.lw));
  });
  if (t >= FLG.fin && !out) return;   // hands: on the clip's own pose while it holds
  const ch = boneOf(rig, "spine_03"), M = handsNow(rig);
  if (out && !f.so) f.so = M.map(m => m.clone());
  const S0 = out ? f.so : fp.s, E = out ? M : fp.e, e = out ? 1 - wout : win;
  SIDES.forEach((sd, i) => {
    const P = S0[i].clone().lerp(E[i], e), bow = S0[i].clone().add(E[i]).multiplyScalar(0.5).normalize().multiplyScalar(0.07 * Math.sin(Math.PI * e));
    P.add(bow).lerp(M[i], e * e * e); ik2(boneOf(rig, sd[0]), boneOf(rig, sd[1]), boneOf(rig, sd[2]), ch.localToWorld(P));
  });
}
// head flash (test page only, the game still uses FXF alone): the lamp on the head goes off. getP() gives the bulb's
// world position each frame, so the burst stays on the head as the body moves. A small white core that swells and
// dies in a third of a second, a thin shock ring, light rays shooting out and fading from the inside, and the bulb
// itself staying lit a little longer. Everything wide is kept dim: big bright sprites make the bloom pass show blocks
FXK.headFlash = (getP, getB) => { if (!init()) return;
  if (!S.hf) { const ring = canvasTex(128, (g, n) => { const r = g.createRadialGradient(n / 2, n / 2, n * 0.43, n / 2, n / 2, n / 2);
      r.addColorStop(0, "rgba(255,255,255,0)"); r.addColorStop(0.6, "rgba(255,255,255,1)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, n, n); });
    const N = 22, geo = new T.BufferGeometry(); geo.setAttribute("position", new T.BufferAttribute(new Float32Array(N * 6), 3)); geo.setAttribute("color", new T.BufferAttribute(new Float32Array(N * 6), 3));
    const rays = new T.LineSegments(geo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false }));
    rays.frustumCulled = false; rays.renderOrder = 100; rays.visible = false; S.scene.add(rays);
    S.hf = { core: S.mk(), glow: S.mk(), burst: S.mk(), ring: S.mk(ring), ring2: S.mk(ring), rays, N, dirs: [], t: -1 }; }
  S.hf.core.material.depthTest = S.hf.glow.material.depthTest = false;   // the bulb lights up from inside: drawn over its own glass
  const h = S.hf; h.t = 0; h.getP = getP; h.getB = getB || getP; h.dirs = [];
  for (let i = 0; i < h.N; i++) { const az = Math.random() * 6.283, el = (Math.random() * 2 - 1) * 0.9 + 0.25;   // a little more up than down
    h.dirs.push({ d: new T.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)), len: 0.35 + Math.pow(Math.random(), 2) * 0.9, sp: 0.8 + Math.random() * 0.6, b: 0.5 + Math.random() * 0.5 }); }
  };
function headFlash(dt) {
  const h = S.hf; if (!h || h.t < 0) return; h.t += dt; const t = h.t, H = h.getP().clone(), P = h.getB();
  const parts = [h.core, h.glow, h.burst, h.ring, h.ring2]; parts.forEach(o => { o.visible = true; o.position.copy(P); }); h.core.position.copy(H); h.glow.position.copy(H);
  // core: swells in 40 ms, then shrinks and goes out by 0.3 s
  const up = Math.min(1, t / 0.04), co = up * Math.exp(-Math.max(0, t - 0.04) / 0.09);
  // head: the bulb blazes (the light comes from here) but does not burst: a bright fill the size of the bulb, then it dims
  h.core.scale.setScalar(0.2); h.core.material.opacity = up * (0.55 * Math.exp(-t / 0.25) + 0.35); h.core.material.color.setHex(0xfffaf0);
  if (t > 1.0) h.core.material.opacity *= Math.max(0, 1 - (t - 1.0) / 0.5);
  // burst in front of the hands
  h.burst.scale.setScalar(0.1 + 0.3 * up * (1 - 0.4 * Math.min(1, t / 0.3))); h.burst.material.opacity = Math.min(1, co * 1.1); h.burst.material.color.setHex(0xfffaf0);
  // the bulb stays lit for a while after, warm and dim
  const gl = up * (0.2 * Math.exp(-t / 0.6) + 0.1 * Math.exp(-t / 1.2)); h.glow.scale.setScalar(0.36); h.glow.material.opacity = gl; h.glow.material.color.setHex(0xffd99a);
  // shock rings: a fast thin one, and a slower wider one just behind it
  const u1 = Math.min(1, t / 0.28), u2 = Math.min(1, Math.max(0, t - 0.05) / 0.5);
  h.ring.scale.setScalar(0.15 + 2.2 * (1 - Math.pow(1 - u1, 2.2))); h.ring.material.opacity = 0.32 * Math.pow(1 - u1, 1.8); h.ring.material.color.setHex(0xfff4dc);
  h.ring2.scale.setScalar(0.2 + 3.4 * (1 - Math.pow(1 - u2, 2))); h.ring2.material.opacity = 0.07 * Math.pow(1 - u2, 1.3) * (t > 0.05 ? 1 : 0); h.ring2.material.color.setHex(0xffcf80);
  // rays: each shoots out from the bulb; the inner end chases the outer one, so the ray thins out and leaves
  const pos = h.rays.geometry.attributes.position.array, col = h.rays.geometry.attributes.color.array; h.rays.visible = true;
  h.dirs.forEach((r, i) => { const u = Math.min(1, t * r.sp / 0.3), o = 0.08 + r.len * (1 - Math.pow(1 - u, 3)), n = 0.08 + r.len * Math.pow(u, 1.6) * 0.95, f = r.b * Math.pow(1 - u, 1.2) * up;
    for (let j = 0; j < 3; j++) { pos[i * 6 + j] = P.getComponent(j) + r.d.getComponent(j) * n; pos[i * 6 + 3 + j] = P.getComponent(j) + r.d.getComponent(j) * o; }
    col[i * 6] = f; col[i * 6 + 1] = f * 0.95; col[i * 6 + 2] = f * 0.85; col[i * 6 + 3] = f * 0.5; col[i * 6 + 4] = f * 0.35; col[i * 6 + 5] = f * 0.15; });
  h.rays.geometry.attributes.position.needsUpdate = h.rays.geometry.attributes.color.needsUpdate = true;
  if (t > 1.6) { parts.forEach(o => (o.visible = false)); h.rays.visible = false; h.t = -1; }
}
// --- light shot in the game (12-10, from the test page): 1H Cast Spell 01 up to 1.5 s, then 1H Magic Attack 01 from 0.1 s
// at 1.4x speed, overlapping 0.2 s where the pose slerps from one to the other. The throw lets go at 2.04 s (CHARGE):
// the clip holds there until the sim fires. Whole body while standing, the body above the legs while walking.
load("spellA", "models/spell/kid_1h_cast_spell_01_anim.json?v=1210a");
load("spellB", "models/spell/kid_1h_magic_attack_01_anim.json?v=1210a");
const CH = { aEnd: 1.5, bStart: 0.1, w: 0.2, bSpeed: 1.4, fin: 0.25, fout: 0.35 };
const QC = new T.Quaternion(), PC = V();
function chainDur() { const B = CL.spellB; return B ? CH.aEnd + (B.dur - CH.bStart) / CH.bSpeed : 0; }
function poseChain(rig, t, w, bones, pel) {
  const A = CL.spellA, B = CL.spellB; if (!A || !B || w <= 0) return;
  const tA = Math.min(t, A.dur), tB = Math.max(0, Math.min(B.dur, CH.bStart + (t - CH.aEnd) * CH.bSpeed));
  const u = t <= CH.aEnd ? 0 : t >= CH.aEnd + CH.w ? 1 : (t - CH.aEnd) / CH.w, e = u * u * (3 - 2 * u);
  for (const n of bones) { const b = boneOf(rig, n), IA = A.tr[n], IB = B.tr[n]; if (!b || !IA || !IB) continue;
    let v = IA.evaluate(tA); Q.set(v[0], v[1], v[2], v[3]).normalize(); v = IB.evaluate(tB); QC.set(v[0], v[1], v[2], v[3]).normalize();
    b.quaternion.slerp(Q.slerp(QC, e), w); }
  if (pel && A.pelvis && B.pelvis) { const b = boneOf(rig, "pelvis"); let v = A.pelvis.evaluate(tA); PC.set(v[0], v[1], v[2]); v = B.pelvis.evaluate(tB); PC.lerp(VT.set(v[0], v[1], v[2]), e); if (b) b.position.lerp(PC, w); }
}
function shotStep(rig, dt) {
  const h = st.sh, D = chainDur(); if (!D) return;
  if (!FXK.freeze) h.t += dt;
  if (!h.fired && !h.cancel && h.t > FXK.CHARGE + 0.6) { h.cancel = h.t; h.hold = FXK.CHARGE; }
  const t = h.fired ? h.t : h.cancel ? h.hold : Math.min(h.t, FXK.CHARGE);   // waits at the release until the sim fires; a dropped shot holds where it was and fades
  const end = h.cancel ? h.cancel + CH.fout : D;
  if (h.t >= end) { st.sh = null; return; }
  const w = Math.min(ease(h.t / CH.fin), h.t > end - CH.fout ? 1 - ease((h.t - end + CH.fout) / CH.fout) : 1);
  h.lw = !(rig.sp > 0.15) ? Math.min(1, (h.lw == null ? 1 : h.lw) + dt * 5) : Math.max(0, (h.lw == null ? 0 : h.lw) - dt * 5);
  poseChain(rig, Math.min(t, D), w, BODY.concat(["neck_01", "head"]));
  if (h.lw > 0) poseChain(rig, Math.min(t, D), w * h.lw, LEGB, true);
}
FXK.charge = () => { st.cast = { t: 0, phase: "charge" }; if (!CFG.noPose) st.sh = { t: 0, fired: false }; };
FXK.aimAt = aim => { st.aim = aim ? [aim[0], aim[1]] : null; };
FXK.fire = aim => { if (st.sh) { st.sh.fired = true; st.sh.t = Math.max(st.sh.t, FXK.CHARGE); } if (aim) FXK.aimAt(aim); if (!st.cast) st.cast = { t: FXK.CHARGE, phase: "charge" }; st.cast.phase = "throw"; st.cast.ft = 0; st.cast.burst = true; };
FXK.cancel = () => { const h = st.sh; if (h && !h.fired && !h.cancel) { h.hold = Math.min(h.t, FXK.CHARGE); h.cancel = h.t; } st.cast = null; };   // the game dropped the shot (no light left)
FXK.busy = () => !!st.cast;

const HP = V(), FW = V(), TMP = V();
FXK.step = function (rig, dt) {
  if (!rig || !init()) return;
  dt = Math.min(dt, 0.05);   // 12-11: story.js caps the sim step at 0.05 s; below 20 fps a 0.1 s cap ran the gathering ahead of the sim and dropped it before the throw
  const grp = rig.wrap.parent;   // O.pl
  // flash: the right arm reaches out
  if (st.reach) {
    const r = st.reach, c = CFG.reach; r.t += FXK.freeze ? 0 : dt;
    const out = ease(r.t / c.out), w = r.t < c.out + c.hold ? ease(r.t / 0.1) : 1 - ease((r.t - c.out - c.hold) / c.back);
    pose(rig, "reach", c.a + (c.b - c.a) * out, w, ARM_R);
    if (r.t > c.out + c.hold + c.back) st.reach = null;
  }
  S.rig = rig; if (st.sh) shotStep(rig, dt); if (st.fl) flStep(rig, dt);
  headFlash(dt);
  // light shot: wind up while gathering, then throw
  let charge = 0, w = 0;
  if (st.cast) {
    const k = st.cast, c = CFG.cast; k.t += FXK.freeze ? 0 : dt;
    if (k.phase === "charge") {
      charge = Math.min(1, k.t / FXK.CHARGE); w = ease(k.t / 0.15);
      if (!CFG.noPose && k.t > FXK.CHARGE + 0.6) { st.cast = null; w = 0; }   // the game dropped the shot without firing
    } else {
      k.ft += FXK.freeze ? 0 : dt; const th = ease(k.ft / c.throwT);
      w = k.ft < c.throwT + c.hold ? 1 : 1 - ease((k.ft - c.throwT - c.hold) / c.back);
      if (k.ft > c.throwT + c.hold + c.back) st.cast = null;
    }
    // turn the body toward the aim while it lasts
    if (st.aim && grp) {
      const want = -Math.atan2(st.aim[1] - grp.position.z * 100, st.aim[0] - grp.position.x * 100);
      let d = want - grp.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      grp.rotation.y += d * w;
    }
  }
  rig.obj.updateMatrixWorld(true);
  if (S.lines) S.lines.forEach(l => (l.visible = false));   // threads() turns them on while gathering
  // the light at the hand
  const hand = boneOf(rig, "hand_r");
  if (hand) {
    hand.getWorldPosition(HP);
    const mid = boneOf(rig, "middle_01_r"); if (mid) { mid.getWorldPosition(TMP); HP.lerp(TMP, 0.6); }
  }
  const k = st.cast, now = performance.now() / 1000;
  if (k && k.phase === "charge" && hand) {
    // gathering (design page "light_gather"): golden threads pulled in from the bulb and the air along curves,
    // loose motes swirling in, and in the palm a small orb whose glass closes as it fills, with loops wound round it
    if (!k.threads) k.threads = threadsFor();
    threads(rig, k.threads, charge, dt, now);
    const n = 30 * dt * (0.5 + charge); k.acc = (k.acc || 0) + n;
    while (k.acc >= 1) {
      k.acc -= 1; const r = 0.3 + Math.random() * 0.4, a = Math.random() * 6.283, e = (Math.random() - 0.3) * 1.2;
      const p = HP.clone().add(new T.Vector3(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r));
      mote(p, V(), 0.32 + Math.random() * 0.15, 0.02 + Math.random() * 0.025, { to: true, from: p.clone(), sw: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2) });
    }
    const fl = 0.85 + 0.15 * Math.sin(now * 40) * Math.sin(now * 23);
    S.glow.visible = true; S.glow.position.copy(HP); S.glow.scale.setScalar((0.1 + 0.25 * charge) * fl); S.glow.material.opacity = 0.25 + 0.3 * charge;
    orbDraw(S.hand, HP, 0.05 + 0.13 * ease(charge), ease((charge - 0.35) / 0.65), dt, now);
    loops(HP, 0.07 + 0.12 * ease(charge), Math.min(1, charge * 2), dt);
    S.light.position.copy(HP); S.light.intensity = 0.3 + 1.6 * charge * fl;
  } else if (k && k.phase === "throw" && hand) {
    if (k.burst) {   // release: a flare, a ring of light and sparks thrown along the aim; the orb itself is now the sim's
      k.burst = false; S.ring.visible = true; S.ring.position.copy(HP); S.ringT = 0; S.flare.visible = true; S.flare.position.copy(HP); S.flareT = 0;
      FW.set(0, 0, 0); if (st.aim && grp) FW.set(st.aim[0] / 100 - grp.position.x, 0, st.aim[1] / 100 - grp.position.z).normalize();
      for (let i = 0; i < 30; i++) {
        const v = FW.clone().multiplyScalar(1.5 + Math.random() * 3).add(new T.Vector3((Math.random() - 0.5) * 1.6, Math.random() * 1.2 - 0.3, (Math.random() - 0.5) * 1.6));
        mote(HP.clone(), v, 0.25 + Math.random() * 0.35, 0.02 + Math.random() * 0.025, { drag: 3 });
      }
    }
    orbShow(S.hand, false); loops(HP, 0, 0, dt);
    const f = Math.max(0, 1 - k.ft / 0.18);
    S.glow.visible = f > 0; S.glow.position.copy(HP); S.glow.scale.setScalar(0.42 * f + 0.05); S.glow.material.opacity = 0.75 * f; S.light.position.copy(HP); S.light.intensity = 2.4 * f;
  } else { S.glow.visible = false; orbShow(S.hand, false); loops(HP, 0, 0, dt); S.light.intensity = 0; }
  if (S.ringT !== undefined) { S.ringT += dt; const u = S.ringT / 0.22; S.ring.scale.setScalar(0.1 + 0.9 * u); S.ring.material.opacity = 0.8 * (1 - u); if (u >= 1) { S.ring.visible = false; S.ringT = undefined; } }
  if (S.flareT !== undefined) { S.flareT += dt; const u = S.flareT / 0.12; S.flare.scale.setScalar(0.25 + 0.6 * u); S.flare.material.opacity = 1 - u; S.flare.material.color.setHex(0xfff6e2); if (u >= 1) { S.flare.visible = false; S.flareT = undefined; } }
  trails(dt, now);
  motes(dt, now);
  ashes(dt);
  if (S.warm) warmFrame();
};

// threads for one gathering: one from the bulb, two from the air behind and above on either side. Everything is set in
// the kid's own frame (+x forward) so the sources turn and move with the kid; each gathering draws new ones
function threadsFor() {
  const r = Math.random, out = [];
  out.push({ head: true, c1L: new T.Vector3(0.1, 0.35 + r() * 0.25, (r() - 0.5) * 0.5), c2L: new T.Vector3(0.2, -0.05, (r() < 0.5 ? -1 : 1) * (0.18 + r() * 0.12)), ph: r() * 6 });
  for (const sd of [1, -1]) out.push({ srcL: new T.Vector3(-0.4 - r() * 0.7, 1.1 + r() * 0.7, sd * (0.4 + r() * 0.6)),
    c1L: new T.Vector3(0.35 + r() * 0.35, 0.25 + r() * 0.45, -sd * (0.1 + r() * 0.35)), c2L: new T.Vector3(-0.12, 0.2 * r(), sd * (0.22 + r() * 0.2)), ph: r() * 6 });
  for (const th of out) { th.P = [V(), V(), V(), V()]; th.acc = 0; }
  return out;
}
function bez(P, u, o) { const v = 1 - u; return o.copy(P[0]).multiplyScalar(v * v * v).addScaledVector(P[1], 3 * v * v * u).addScaledVector(P[2], 3 * v * u * u).addScaledVector(P[3], u * u * u); }
// each thread is a few thin strands twisted round a curve that sways a little; bright streaks run along it into the hand
const NL = 48, STR = 3;
function threads(rig, ths, charge, dt, now) {
  makeLines();
  const WQ = rig.wrap.getWorldQuaternion(new T.Quaternion()), head = boneOf(rig, "head"), sway = t => Math.sin(now * 1.7 + t) * 0.06;
  const ramp = Math.min(1, charge * 3), spd = 1.3 + 1.2 * charge, A = V(), B = V(), Q = V();
  ths.forEach((th, ti) => {
    const P = th.P;
    if (th.head && head) { head.getWorldPosition(P[0]); P[0].y += 0.1; } else P[0].copy(th.srcL).add(new T.Vector3(sway(th.ph), sway(th.ph + 2), sway(th.ph + 4))).applyQuaternion(WQ).add(rig.wrap.getWorldPosition(A));
    P[3].copy(HP);
    P[1].copy(th.c1L).add(new T.Vector3(sway(th.ph + 1) * 2, sway(th.ph + 3) * 2, 0)).applyQuaternion(WQ).add(P[0]);
    P[2].copy(th.c2L).multiplyScalar(0.55 + 0.45 * (1 - charge)).applyQuaternion(WQ).add(P[3]);   // curls in tighter as the orb fills
    bez(P, 0.5, A); B.copy(P[2]).sub(P[1]); const s1 = B.clone().cross(new T.Vector3(0, 1, 0)).normalize(), s2 = B.cross(s1).normalize();
    for (let j = 0; j < STR; j++) {
      const l = S.lines[ti * STR + j]; l.visible = true; const pos = l.geometry.attributes.position.array, col = l.geometry.attributes.color.array;
      for (let i = 0; i < NL; i++) {
        const u = i / (NL - 1), a = j * 2.09 + u * 5 + now * 1.6 + th.ph, amp = 0.022 * Math.pow(Math.sin(Math.PI * u), 0.7) * (1 + 0.5 * j);
        bez(P, u, Q).addScaledVector(s1, Math.cos(a) * amp).addScaledVector(s2, Math.sin(a) * amp); Q.toArray(pos, i * 3);
        let b = 0;   // streaks: a sharp bright head with a long tail behind it, three per strand, running toward the hand
        for (let q = 0; q < 3; q++) { const c = ((th.ph * 0.37 + j * 0.21 + q / 3 + now * spd * 0.5) % 1); const d = u - c; b += d > 0 ? Math.exp(-d / 0.02) : Math.exp(d / (0.1 + 0.05 * j)); }
        const bb = Math.min(1, b), f = Math.min(1, u / 0.25) * ramp * (0.07 + 0.85 * bb * bb) * (j ? 0.6 : 1), w = bb * bb * 0.7;   // dim gold line, bright streak heads
        col[i * 3] = f; col[i * 3 + 1] = f * (0.72 + 0.25 * w); col[i * 3 + 2] = f * (0.4 + 0.45 * w);
      }
      l.geometry.attributes.position.needsUpdate = l.geometry.attributes.color.needsUpdate = true;
    }
    // a few loose sparks ride the threads, of uneven size
    th.acc += dt * 22 * (0.4 + charge);
    while (th.acc >= 1) { th.acc -= 1; const r = Math.random(); mote(P[0], V(), 0.25 + Math.random() * 0.25, r < 0.7 ? 0.006 + r * 0.01 : 0.02 + Math.random() * 0.02, { path: th, off: new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.12) }); }
  });
}
// thin loops round the forming orb, tilted and turning (the rings round the orb in the gather picture)
function loops(p, r, a, dt) {
  makeLoops();
  S.loops.forEach((l, i) => { l.visible = a > 0.01; if (!l.visible) return; l.position.copy(p); l.scale.setScalar(r * (1 + 0.25 * i));
    l.rotation.y += dt * (2.2 + i); l.rotation.z += dt * (1.3 - i * 2.4); l.material.opacity = 0.7 * a; });
}

// flying orbs: the same orb look, a long tail of golden strands wound round the path, loose sparks and slow motes
function trails(dt, now) {
  const O = V3.dbgO && V3.dbgO(); if (!O || !O.bolts) return;
  for (const m of O.bolts) {
    let tr = S.trails.get(m);
    if (!tr) { tr = { o: orbParts(), last: null, ph: Math.random() * 6 }; S.trails.set(m, tr); }
    if (!m.visible) { if (tr.last) FXK.impact(tr.last); orbShow(tr.o, false); tr.last = null; continue; }
    const p = m.getWorldPosition(V());
    orbDraw(tr.o, p, CFG.orbD, 1, dt, now, tr.ph);
    if (tr.last) {
      const d = p.clone().sub(tr.last), L = d.length(); if (L > 1e-4) {
        d.divideScalar(L); const s1 = new T.Vector3(-d.z, 0, d.x).normalize(), s2 = new T.Vector3().crossVectors(d, s1);
        const n = Math.max(2, Math.round(L / 0.03));
        for (let i = 0; i < n; i++) {
          const q = tr.last.clone().lerp(p, i / n); tr.ph += L / n * 4;
          for (let j = 0; j < 3; j++) {   // three loose strands round the path: their reach and twist wander, they spread and rise as they fade
            if (Math.random() < 0.3) continue;
            const a = tr.ph * (1 + 0.3 * j) + j * 2.094 + Math.sin(tr.ph * 0.7 + j) * 1.2, rr = CFG.orbD * (0.25 + 0.35 * (0.5 + 0.5 * Math.sin(tr.ph * 0.43 + j * 1.7)));
            const off = s1.clone().multiplyScalar(Math.cos(a) * rr).addScaledVector(s2, Math.sin(a) * rr);
            mote(q.clone().add(off), off.clone().multiplyScalar(1.6 + Math.random()).add(new T.Vector3(0, 0.1 + Math.random() * 0.1, 0)), 0.45 + Math.random() * 0.35, 0.014 + Math.random() * 0.014, { drag: 1.5 });
          }
          if (Math.random() < 0.25) mote(q.clone(), new T.Vector3((Math.random() - 0.5) * 0.8, Math.random() * 0.5, (Math.random() - 0.5) * 0.8), 0.6 + Math.random() * 0.4, 0.012 + Math.random() * 0.01, { drag: 0.8 });
          if (Math.random() < 0.04) mote(q.clone(), new T.Vector3((Math.random() - 0.5) * 0.2, 0.15, (Math.random() - 0.5) * 0.2), 1.1, 0.05, { drag: 0.5, dim: 0.35 });
        }
      }
    }
    tr.last = p;
  }
}
// where an orb lands: a flash of light, sparks thrown back, and dark ash flakes that drift and fall
FXK.impact = function (p) {
  if (!S) return; const f = S.free.pop() || S.mk(); f.visible = true; f.position.copy(p);
  S.motes.push({ s: f, v: V(), t: 0, life: 0.18, size: 0.5, grow: true });
  for (let i = 0; i < 34; i++) { const v = new T.Vector3(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize().multiplyScalar(1 + Math.random() * 2.5);
    mote(p.clone(), v, 0.3 + Math.random() * 0.4, 0.02 + Math.random() * 0.02, { drag: 2.5 }); }
  for (let i = 0; i < 40; i++) { const s = new T.Sprite(S.ashMat); s.renderOrder = 99; s.position.copy(p).add(new T.Vector3((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3)); S.scene.add(s);
    S.ash.push({ s, v: new T.Vector3((Math.random() - 0.5) * 1.6, Math.random() * 1.2, (Math.random() - 0.5) * 1.6), t: 0, life: 0.9 + Math.random() * 0.7, size: 0.02 + Math.random() * 0.04 }); }
};
function ashes(dt) {
  for (let i = S.ash.length - 1; i >= 0; i--) { const m = S.ash[i]; m.t += dt; const u = m.t / m.life;
    if (u >= 1) { S.scene.remove(m.s); S.ash.splice(i, 1); continue; }
    m.v.multiplyScalar(Math.exp(-1.5 * dt)); m.v.y -= 0.9 * dt; m.s.position.addScaledVector(m.v, dt); m.s.scale.setScalar(m.size * (1 - 0.4 * u)); }
}
function motes(dt) {
  for (let i = S.motes.length - 1; i >= 0; i--) {
    const m = S.motes[i]; m.t += dt; const u = m.t / m.life;
    if (u >= 1) { m.s.visible = false; m.s.material.color.setHex(CFG.col); S.free.push(m.s); S.motes.splice(i, 1); continue; }
    if (m.path) {   // riding a thread toward the hand, speeding up as it goes
      const e = u * u; bez(m.path.P, e, m.s.position).addScaledVector(m.off, Math.sin(Math.PI * e));
      m.s.material.opacity = Math.min(1, u * 5) * 0.8;
    } else if (m.to) {   // drawn in to the hand on a swirl, faster as it nears
      const e = u * u, hp = S.glow.visible ? S.glow.position : m.from;
      const off = m.from.clone().sub(hp), a = m.sw * u; const c = Math.cos(a), s = Math.sin(a);
      off.set(off.x * c - off.z * s, off.y, off.x * s + off.z * c).multiplyScalar(1 - e);
      m.s.position.copy(hp).add(off); m.s.material.opacity = Math.min(1, u * 4) * 0.9;
    } else if (m.grow) { m.s.material.color.setHex(0xfff6e2); m.s.material.opacity = 0.7 * (1 - u); m.s.scale.setScalar(m.size * (0.3 + u)); continue; }
    else {
      if (m.drag) m.v.multiplyScalar(Math.exp(-m.drag * dt));
      m.s.position.addScaledVector(m.v, dt); m.s.material.opacity = (1 - u) * 0.85 * (m.dim || 1);
    }
    m.s.scale.setScalar(m.size * (m.to || m.path ? 1 : 1 - 0.5 * u));
  }
}
FXK.dbg = () => S;   // debug: the sprites
window.FXK = FXK;
})();
