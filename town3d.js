// Town dressing for the story 3D view: the lab walls are plain blocks, so each "wall" block is drawn as what it stands for
// in the map plans ("애쉬라이트 맵 평면도", common props): big blocks -> houses / villas with a yard wall, thin long
// blocks -> cement or red-brick walls with green gates, small long blocks -> parked cars, small squares -> pillars.
// Utility poles with wires, red rubber basins, planters and wall fittings go along the house fronts.
// Looks only: the collision boxes are the lab walls, unchanged. Units are the game's (cm); V() maps to three.js metres.
//
// Art pass (12-02, ashlight-art): textures from the region concept tiles (tex/*.jpg: T01 asphalt, T03 brick, T04 stucco,
// T05 brick with a lime base) and Tripo props (models/props/*.glb, made from the region concept sheets).
// Props load once; a prop asked for before its file is in
// is placed when it arrives (same chapter only). Anything missing falls back to the old block shapes.
(function () {
const T = window.THREE;
const BODY = [0xb8ad98, 0xa89c86, 0x9c9e9a, 0xb09a8e, 0x989f92, 0xaca490];
const CARS = [0xd8d8d8, 0x2a2d33, 0x8a9098, 0x7a1f22, 0x26406a, 0xb8b8b0];
const TEX = {};
// image tiles from the concept sheets; procedural fallbacks for anything else
const IMG = { brick: "tex/brick.jpg", stucco: "tex/stucco.jpg", bricklime: "tex/bricklime.jpg", asphalt: "tex/asphalt.jpg", cement: "tex/cement.jpg" };
const tl = new T.TextureLoader();
// derived maps from tools/make_pbr.py: <kind>_n.jpg normal, <kind>_r.jpg roughness (linear data, same tiling as the colour map)
function texD(kind, suf) {
  const k = kind + suf; if (TEX[k]) return TEX[k];
  const t = tl.load("tex/" + k + ".jpg?v=1203a"); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return TEX[k] = t;
}
function tex(kind) {
  if (TEX[kind]) return TEX[kind];
  if (IMG[kind]) { const t = tl.load(IMG[kind] + "?v=1202a"); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; return TEX[kind] = t; }
  const cv = document.createElement("canvas"); cv.width = cv.height = 256; const x = cv.getContext("2d");
  let s = kind.length * 7919 + 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  x.fillStyle = "#dcdcdc"; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) { const v = 170 + r() * 85 | 0; x.fillStyle = `rgba(${v},${v},${v},0.5)`; x.fillRect(r() * 256, r() * 256, 2, 2); }
  const t = new T.CanvasTexture(cv); t.wrapS = t.wrapT = T.RepeatWrapping; return TEX[kind] = t;
}
// grime: a vertical gradient laid over walls (dark, damp base fading up), as a second texture through the AO slot
let GRIME = null;
function grimeTex() {
  if (GRIME) return GRIME;
  const N = 512, cv = document.createElement("canvas"); cv.width = N; cv.height = N; const x = cv.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, N); g.addColorStop(0, "#d8d8d8"); g.addColorStop(0.5, "#e8e8e8"); g.addColorStop(0.82, "#a0a0a0"); g.addColorStop(1, "#585858");
  x.fillStyle = g; x.fillRect(0, 0, N, N);
  let sd = 7; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  // damp blotches and peeled patches, wrapped across the left/right edge so the strip tiles along the wall
  for (let i = 0; i < 70; i++) {
    const cx = rnd() * N, cy = N * (0.25 + 0.75 * rnd()), r = 10 + rnd() * 60, a = 0.05 + rnd() * 0.12;
    for (const o of [-N, 0, N]) { const rg = x.createRadialGradient(cx + o, cy, 0, cx + o, cy, r); rg.addColorStop(0, `rgba(30,28,24,${a})`); rg.addColorStop(1, "rgba(30,28,24,0)"); x.fillStyle = rg; x.fillRect(cx + o - r, cy - r, r * 2, r * 2); }
  }
  // rain streaks running down from the top and under sills
  for (let i = 0; i < 90; i++) { const w = 1 + rnd() * 4, sx = rnd() * N, y0 = rnd() < 0.4 ? 0 : rnd() * N * 0.6, ln = 40 + rnd() * 220; const lg = x.createLinearGradient(0, y0, 0, y0 + ln); lg.addColorStop(0, "rgba(35,33,30,0.16)"); lg.addColorStop(1, "rgba(35,33,30,0)"); x.fillStyle = lg; x.fillRect(sx, y0, w, ln); }
  GRIME = new T.CanvasTexture(cv); GRIME.wrapS = T.RepeatWrapping; return GRIME;
}
// world-space UVs so the pattern keeps its size on any box; uv2 runs 0..1 up each wall for the grime
function uvWorld(m, tile, z0, zh) {
  const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, p = m.position;
  const uv2 = new T.BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; i++) {
    const X = pos.getX(i) + p.x, Y = pos.getY(i) + p.y, Z = pos.getZ(i) + p.z;
    if (Math.abs(nor.getY(i)) > 0.5) uv.setXY(i, X / tile, Z / tile); else if (Math.abs(nor.getX(i)) > 0.5) uv.setXY(i, Z / tile, Y / tile); else uv.setXY(i, X / tile, Y / tile);
    const hz = Math.abs(nor.getX(i)) > 0.5 ? Z : X; uv2.setXY(i, hz / 7, 1 - Math.min(1, Math.max(0, (Y - (z0 || 0)) / (zh || 3))));
  }
  uv.needsUpdate = true; g.setAttribute("uv2", uv2);
}
// brick wall with the lime base: u repeats along the wall, v spans the wall's height once (T05 has the lime in its lower third)
function uvBand(m, tile, h) {
  const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, p = m.position;
  for (let i = 0; i < pos.count; i++) {
    const X = pos.getX(i) + p.x, Y = pos.getY(i) + p.y, Z = pos.getZ(i) + p.z;
    if (Math.abs(nor.getY(i)) > 0.5) uv.setXY(i, X / tile, 0.9); else if (Math.abs(nor.getX(i)) > 0.5) uv.setXY(i, Z / tile, Y / h); else uv.setXY(i, X / tile, Y / h);
  }
  uv.needsUpdate = true;
}
// a lit window seen from the alley: a warm bulb low inside, a half-drawn curtain, darker toward the frame
let WINT = null;
function winTex() {
  if (WINT) return WINT;
  const cv = document.createElement("canvas"); cv.width = cv.height = 64; const x = cv.getContext("2d");
  x.fillStyle = "#3a2410"; x.fillRect(0, 0, 64, 64);
  const g = x.createRadialGradient(30, 40, 2, 30, 40, 40); g.addColorStop(0, "#d89a54"); g.addColorStop(0.5, "#9a6630"); g.addColorStop(1, "#3a2410"); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  x.fillStyle = "rgba(60,30,14,0.55)"; x.fillRect(40, 0, 24, 64);
  for (let i = 0; i < 6; i++) { x.fillStyle = "rgba(30,14,6,0.25)"; x.fillRect(42 + i * 4, 0, 1.5, 64); }
  WINT = new T.CanvasTexture(cv); return WINT;
}
const lam = (c, e) => new T.MeshLambertMaterial({ color: c, emissive: e || 0x101218 });
// material pass (12-03): walls and ground are rough Standard materials with the tile as a bump map, so lamp light grazing
// them shows mortar lines and plaster relief, and they (and the Tripo props) get a dim night environment to reflect.
// The environment is set on these materials only, not scene.environment, so the characters look as before.
let ENV = null;
const ENVMATS = [];
function useEnv(m, k) { m.envMapIntensity = k; if (ENV) { m.envMap = ENV; m.needsUpdate = true; } else ENVMATS.push(m); return m; }
function initEnv(renderer) {
  if (ENV) return ENV;
  // a sphere seen from inside: night-blue sky, a warm band of distant town light at the horizon, near-black ground
  const cv = document.createElement("canvas"); cv.width = 16; cv.height = 256; const x = cv.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "#0c1424"); g.addColorStop(0.42, "#1c2436"); g.addColorStop(0.49, "#6a4a2a"); g.addColorStop(0.52, "#3a2c20"); g.addColorStop(0.6, "#121010"); g.addColorStop(1, "#070606");
  x.fillStyle = g; x.fillRect(0, 0, 16, 256);
  const sc = new T.Scene(), sph = new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), side: T.BackSide }));
  sc.add(sph);
  const pm = new T.PMREMGenerator(renderer); ENV = pm.fromScene(sc, 0.04).texture; pm.dispose();
  for (const m of ENVMATS.splice(0)) { m.envMap = ENV; m.needsUpdate = true; }
  return ENV;
}
// per-pixel lamp light reaches whole wall faces now (Lambert lit only their corners), so the albedo is darker to keep the night
const WALLK = 0.5;
const NORM = { brick: 1.1, bricklime: 1.1, stucco: 0.9, cement: 0.7 };
const wallMat = (col, kind, emi) => useEnv(new T.MeshStandardMaterial({ color: new T.Color(col).multiplyScalar(WALLK), map: tex(kind), metalness: 0, roughness: 1, roughnessMap: texD(kind, "_r"), normalMap: texD(kind, "_n"), normalScale: new T.Vector2(NORM[kind] || 0.8, NORM[kind] || 0.8), emissive: emi || 0x16140f, emissiveMap: tex(kind), aoMap: grimeTex(), aoMapIntensity: 1 }), 0.06);
// wet patches for the asphalt: low roughness where water lies (cracks and dips), dry elsewhere
let WET = null;
function wetTex() {
  if (WET) return WET;
  const N = 512, cv = document.createElement("canvas"); cv.width = cv.height = N; const x = cv.getContext("2d");
  x.fillStyle = "#e6e6e6"; x.fillRect(0, 0, N, N);
  let sd = 23; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) {
    const cx = rnd() * N, cy = rnd() * N, r = 20 + rnd() * 70, v = 60 + rnd() * 70 | 0;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { const rg = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r); rg.addColorStop(0, `rgb(${v},${v},${v})`); rg.addColorStop(0.6, `rgba(${v},${v},${v},0.6)`); rg.addColorStop(1, "rgba(230,230,230,0)"); x.fillStyle = rg; x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2); }
  }
  WET = new T.CanvasTexture(cv); WET.wrapS = WET.wrapT = T.RepeatWrapping; return WET;
}
function groundMat(gt, col, emi, W, H) {
  const wt = wetTex().clone(); wt.needsUpdate = true; wt.repeat.set(W / 900, H / 900);
  const gn = tl.load("tex/asphalt_n.jpg?v=1203a"); gn.wrapS = gn.wrapT = T.RepeatWrapping; gn.anisotropy = 8; gn.repeat.copy(gt.repeat);   // own load: a clone made before the image arrives stays empty
  return useEnv(new T.MeshStandardMaterial({ color: col, map: gt, roughness: 1, roughnessMap: wt, metalness: 0, normalMap: gn, normalScale: new T.Vector2(0.7, 0.7), emissive: emi, emissiveMap: gt }), 0.2);
}

// ---------- Tripo props ----------
// h: real height (m) the model is scaled to; or len: length of its longest side
const PROP = {
  curb: { f: "G01", len: 1.0 }, drain: { f: "G03", len: 0.55 }, manhole: { f: "G04", len: 0.75 }, patch: { f: "G05", len: 1.8 },
  villa: { f: "M01", h: 3.0 }, cwall: { f: "M03" }, meter: { f: "P03", h: 0.55 }, truck: { f: "P04c" }, suv: { f: "P04e" },
  basin: { f: "P05", len: 0.62 }, aircon: { f: "P06", len: 0.82 }, gas: { f: "W02", h: 2.4 }, elbow: { f: "W03b_elbow", h: 0.5 },
  pipeEnd: { f: "W03c_end", h: 0.9 }, bracket: { f: "W05", len: 0.9 }, cable: { f: "W06", h: 1.4 },
  // made 12-02 night (may not exist yet): street lamp, wall/pole arm lamp, planter trio, utility pole
  lampPost: { f: "P01s2", h: 4.6 }, armLamp: { f: "P01p", h: 1.5 }, pots: { f: "P07c", len: 1.0 }, pole: { f: "P02e", h: 9.0 },
  // the planter trio split into its three pots (12-03, P07c_1..3.glb cut from P07c.glb), each at the trio's own scale
  pot1: { f: "P07c_1", sc: 1 }, pot2: { f: "P07c_2", sc: 1 }, pot3: { f: "P07c_3", sc: 1 },
};
const GL = {};           // file -> { s: scene, b: Box3 } once loaded; false if it failed
const WAIT = [];         // placements waiting for their file: { f, fn, gen }
let GEN = 0;
const STATS = {};
// darker multipliers for files that read too light at night next to the asphalt tile
const TINT = { W02: 0x8c8478, G05: 0x4a4846, G04: 0x6a6866, G01: 0x8a8884, G03: 0x8a8a8a };
if (T.GLTFLoader) {
  const ld = new T.GLTFLoader(), files = [...new Set(Object.values(PROP).map(p => p.f))];
  for (const f of files) ld.load("models/props/" + f + ".glb?v=1203c", gl => {
    const s = gl.scene;
    s.traverse(o => { if (o.isMesh) { o.castShadow = false; const m = o.material; if (m.map) m.map.encoding = T.LinearEncoding; m.roughness = m.roughnessMap ? 1 : Math.max(m.roughness === undefined ? 1 : m.roughness, 0.6); m.metalness = Math.min(m.metalness || 0, 0.3); if (m.isMeshStandardMaterial) useEnv(m, 0.25); } });
    const tint = TINT[f]; if (tint) s.traverse(o => { if (o.isMesh) o.material.color.setHex(tint); });
    // 12-03: the Tripo asphalt patch (G05) sags up to 4 cm in its middle; lift the top faces there to the plateau
    if (f === "G05") s.traverse(o => {
      if (!o.isMesh) return; const p = o.geometry.attributes.position, n = o.geometry.attributes.normal; if (!n) return;
      o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, rx = (b.max.x - b.min.x) / 2, rz = (b.max.z - b.min.z) / 2;
      const ys = []; for (let i = 0; i < p.count; i++) if (n.getY(i) > 0.5) ys.push(p.getY(i)); ys.sort((a, c) => a - c); const top = ys[ys.length >> 1];
      for (let i = 0; i < p.count; i++) if (n.getY(i) > 0.3 && p.getY(i) < top && Math.hypot((p.getX(i) - cx) / rx, (p.getZ(i) - cz) / rz) < 0.6) { p.setY(i, top); n.setXYZ(i, 0, 1, 0); }
      p.needsUpdate = n.needsUpdate = true; o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
    });
    s.updateMatrixWorld(true); GL[f] = { s, b: new T.Box3().setFromObject(s) };
    for (let i = WAIT.length - 1; i >= 0; i--) if (WAIT[i].f === f) { const w = WAIT.splice(i, 1)[0]; if (w.gen === GEN) w.fn(); }
  }, undefined, () => { GL[f] = false; for (let i = WAIT.length - 1; i >= 0; i--) if (WAIT[i].f === f) { const w = WAIT.splice(i, 1)[0]; if (w.gen === GEN && w.fb) w.fb(); } });
}
const has = k => !!GL[PROP[k].f];
// ---------- level edit layer (12-03, leveledit.js drives it) ----------
// placement parameters: the numbers dress() and lamp() lay the town out with; edits.param overrides them
const PARAM_DEF = {
  seed: 0, poleGap: 1050, poleMin: 700, poleH: 9.0, wireReach: 1700, fitEvery: 450, fitMax: 3, winStep: 300,
  curbStep: 100, drainEvery: 9, manholeEvery: 23, patchEvery: 17, propChance: 0.7, clothes: -1,
  lampPoleH: 12.0, lampArmS: 2.1, lampPoleRot: 1.3,
};
// edits: { param: {...}, chap: { <chapter id>: { set: { <prop id>: { pos, rot, scl, hide } }, add: [{ k, pos, rot, scl }] } } }
// the editor's working copy lives in localStorage; without one, the baked file town_edits.js (window.TOWN_EDITS)
const EDKEY = "ashlight_town_edits";
let ED = (() => { try { const s = localStorage.getItem(EDKEY); if (s) return JSON.parse(s); } catch (e) {} return window.TOWN_EDITS ? JSON.parse(JSON.stringify(window.TOWN_EDITS)) : {}; })();
let PR = Object.assign({}, PARAM_DEF, ED.param || {}), CHAP = "", CNT = {};
const REG = [];          // placed props of the current build: { id, k, grp, added }
const chapEd = () => { ED.chap = ED.chap || {}; return (ED.chap[CHAP] = ED.chap[CHAP] || { set: {}, add: [] }); };
// put an edit's transform (three.js metres / radians) on a placed group; a lamp's glowing glass follows it
function applyEdit(grp, e) {
  if (e.pos) grp.position.fromArray(e.pos);
  if (e.rot) grp.rotation.set(e.rot[0], e.rot[1], e.rot[2]);
  if (e.scl) grp.scale.fromArray(e.scl);
  grp.visible = !e.hide;
  syncGlass(grp);
}
function syncGlass(grp) {
  const u = grp.userData; if (!u.glassU) return;
  grp.updateMatrixWorld(true); u.glassU.uGC.value.copy(grp.localToWorld(u.gLocal.clone()));
}
// 12-08: ground props must not sit in a wall, a car, a curb or another ground prop. dress() fills OB (game cm); prop()
// tests the scaled footprint and slides the prop out along its facing up to 80 cm, else hides it. Flat road pieces are
// only hidden. Wall fittings, edited and editor-added props are left alone.
let OB = null;
const GROUND = new Set(["basin", "pot1", "pot2", "pot3", "aircon", "pole"]), FLAT = new Set(["manhole", "patch"]);
function clearSpot(k, x, y, z, fx, fy, ex, ey) {
  if (!OB || OB.gen !== GEN || !(GROUND.has(k) || FLAT.has(k)) || (z || 0) > 5) return [x, y];
  const hit = (px, py) => OB.rects.some(r => px + ex > r[0] && px - ex < r[2] && py + ey > r[1] && py - ey < r[3]) ||
    (OB.curbs || []).some(([cx, cy, nx]) => { const hx = nx ? 9.5 : 50, hy = nx ? 50 : 9.5; return Math.abs(px - cx) < ex + hx && Math.abs(py - cy) < ey + hy; }) ||
    OB.put.some(([qx, qy, qex, qey]) => Math.abs(px - qx) < ex + qex && Math.abs(py - qy) < ey + qey);
  const n = Math.hypot(fx, fy) || 1, dx = fx / n, dy = fy / n;
  for (let d = 0; d <= (FLAT.has(k) ? 0 : 80); d += 4) { const px = x + dx * d, py = y + dy * d; if (!hit(px, py)) { if (GROUND.has(k)) OB.put.push([px, py, ex, ey]); return [px, py]; } }
  return null;
}
// a scaled copy of prop k standing on the ground, its front (+z in the file) turned to face (fx, fy) in game axes.
// o: { h | len | fit: [sx, sy, sz] metres }, cb(group) after it is placed; fb() if the file never loads
function prop(add, V, k, x, y, z, fx, fy, o, cb, fb) {
  const P = PROP[k]; o = o || {};
  // a stable id: kind + where the layout put it (cm, 5 cm grid), so an edit stays on its prop when the params move others; #n for repeats
  let id = o.id; if (!id) { const b = k + "@" + Math.round(x / 5) * 5 + "," + Math.round(y / 5) * 5, n = (CNT[b] = (CNT[b] || 0) + 1); id = n > 1 ? b + "#" + n : b; }
  const make = () => {
    const G = GL[P.f]; if (!G) { if (fb) fb(); return; }
    const sz = G.b.getSize(new T.Vector3()), c = G.b.getCenter(new T.Vector3());
    const inner = G.s.clone(true); inner.position.set(-c.x, -G.b.min.y, -c.z);
    const grp = new T.Group(); grp.add(inner);
    if (o.fit) grp.scale.set(o.fit[0] / sz.x, o.fit[1] / sz.y, o.fit[2] / sz.z);
    else { const h = o.h || P.h, len = o.len || P.len, k2 = o.sc || (h ? h / sz.y : len ? len / Math.max(sz.x, sz.z) : P.sc || 1); grp.scale.setScalar(k2 * (o.s || 1)); }
    grp.rotation.y = Math.atan2(fx, fy) + (o.rot || 0);
    let px = x, py = y, off = false;
    if (!o.added && !o.edit && !o.id && !(chapEd().set || {})[id]) {
      const a = grp.rotation.y, hx = sz.x * grp.scale.x * 50, hz = sz.z * grp.scale.z * 50, s = Math.abs(Math.sin(a)), c2 = Math.abs(Math.cos(a));
      const spot = clearSpot(k, x, y, z, fx, fy, s * hz + c2 * hx, c2 * hz + s * hx);
      if (spot) [px, py] = spot; else off = true;
    }
    grp.position.copy(V(px, py, z || 0)); grp.visible = !off; add(grp); STATS[k] = (STATS[k] || 0) + 1; if (cb) cb(grp);
    grp.userData.base = { pos: grp.position.toArray(), rot: [grp.rotation.x, grp.rotation.y, grp.rotation.z], scl: grp.scale.toArray() };
    REG.push({ id, k, grp, added: !!o.added, ai: o.ai });
    const e = o.edit || (chapEd().set || {})[id]; if (e) applyEdit(grp, e);
    if (o.after) o.after(grp, !!e);   // runs once the saved edit is on
  };
  if (GL[P.f] !== undefined) make(); else WAIT.push({ f: P.f, fn: make, fb, gen: GEN });
}

function dress(o) {
  GEN++; CHAP = o.chap || ""; CNT = {}; REG.length = 0; PR = Object.assign({}, PARAM_DEF, ED.param || {});
  const SEED = (PR.seed | 0) * 2654435761;
  const { add, V, walls, winLit } = o;
  OB = { gen: GEN, rects: walls.filter(w => w.kind === "wall").map(w => [w.x0, w.y0, w.x1, w.y1]), curbs: null, put: [] };
  const box = (x0, y0, x1, y1, z0, z1, mat) => { const m = new T.Mesh(new T.BoxGeometry(Math.max(1, x1 - x0) / 100, Math.max(1, z1 - z0) / 100, Math.max(1, y1 - y0) / 100), mat); m.position.copy(V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); return add(m); };
  const P = (k, x, y, z, fx, fy, op, cb, fb) => prop(add, V, k, x, y, z, fx, fy, op, cb, fb);
  const solid = (x, y) => walls.some(w => x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1);
  const cars = new Set();   // wall blocks drawn as parked cars: the curb runs on behind them
  const solidNC = (x, y) => walls.some(w => !cars.has(w) && x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1);
  const inb = (x, y) => !o.size || (x > 40 && y > 40 && x < o.size[0] - 40 && y < o.size[1] - 40);   // on the map's ground
  const done = new Set(), winL = [], winD = [], poles = [], props = [], fronts = [];
  const v0 = V(0, 0, 0), vx = V(100, 0, 0).sub(v0), vy = V(0, 100, 0).sub(v0), vdet = vx.x * vy.z - vy.x * vx.z;
  const toGame = p => { const dx = p.x - v0.x, dz = p.z - v0.z; return [(dx * vy.z - vy.x * dz) / vdet * 100, (vx.x * dz - dx * vx.z) / vdet * 100]; };   // three -> game cm
  let nCar = 0, nTruck = 0;   // 12-08: mostly SUVs (all in the model's own white), one or two trucks per map
  for (const w of walls) {
    if (w.kind !== "wall") continue;
    const dx = w.x1 - w.x0, dy = w.y1 - w.y0, t = Math.min(dx, dy), L = Math.max(dx, dy);
    let s = ((w.x0 * 73856093) ^ (w.y0 * 19349663) ^ (w.x1 * 83492791) ^ (w.y1 * 2654435) ^ SEED) >>> 0 || 1; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    done.add(w);
    if (w.car) car(w, r);
    else if (t >= 240 && L >= 240) house(w, r);
    else if (L >= 240) yardWall(w.x0, w.y0, w.x1, w.y1, w.h || 210, r, true);
    // (12-08) a lone long small block is no car (wall ends, underpass posts were drawn as toy-sized cars); parking slots
    // become real car blocks before the level is built (parkSlots below).
    else uvWorld(box(w.x0, w.y0, w.x1, w.y1, 0, 300, wallMat(0x8d8d86, "stucco")), 2.4, 0, 3);
  }
  function yardWall(x0, y0, x1, y1, h, r, gate, brickAs) {
    const brick = brickAs === undefined ? r() < 0.45 : brickAs;
    let m;
    if (brick) { m = box(x0, y0, x1, y1, 0, h, new T.MeshLambertMaterial({ color: 0xb8a294, map: tex("bricklime"), emissive: 0x1a120c, emissiveMap: tex("bricklime") })); uvBand(m, 2.2, h / 100); }
    else { m = box(x0, y0, x1, y1, 0, h, wallMat(0x9a958a, "stucco")); uvWorld(m, 2.6, 0, h / 100); }
    box(x0 - 4, y0 - 4, x1 + 4, y1 + 4, h, h + 9, lam(brick ? 0x5e4a40 : 0x6e6a62, 0x0c0b0a));   // coping
    const along = x1 - x0 >= y1 - y0, L = along ? x1 - x0 : y1 - y0;
    if (gate && L >= 400 && r() < 0.45) {   // a green iron gate in the wall, on both faces
      const c = (along ? x0 : y0) + L * (0.25 + r() * 0.5), gw = 130, gm = lam(0x2a5a3c, 0x0a140c);
      if (along) box(c - gw / 2, y0 - 3, c + gw / 2, y1 + 3, 0, 205, gm); else box(x0 - 3, c - gw / 2, x1 + 3, c + gw / 2, 0, 205, gm);
    }
    // wall faces (both sides) for fittings: meters, pipes, cable boxes
    if (L >= 300) for (const sgn of [-1, 1]) fronts.push(along ? [x0, sgn < 0 ? y0 : y1, x1, sgn < 0 ? y0 : y1, 0, sgn, h] : [sgn < 0 ? x0 : x1, y0, sgn < 0 ? x0 : x1, y1, sgn, 0, h]);
  }
  // soft contact shadow: a blurred rounded rect in the alpha, so the plane has no hard edge
  function softShadowTex() {
    if (softShadowTex.t) return softShadowTex.t;
    const c = document.createElement("canvas"); c.width = 256; c.height = 128;
    const x = c.getContext("2d"); x.filter = "blur(14px)"; x.fillStyle = "#fff";
    x.beginPath(); if (x.roundRect) x.roundRect(36, 30, 184, 68, 26); else x.rect(36, 30, 184, 68); x.fill();
    return (softShadowTex.t = new T.CanvasTexture(c));
  }
  // parked car: a Tripo truck / SUV fitted to the block's footprint; the old extruded car until it loads or if it fails
  function car(w, r) {
    cars.add(w);
    const along = w.x1 - w.x0 >= w.y1 - w.y0, cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
    const L = along ? w.x1 - w.x0 : w.y1 - w.y0, W = along ? w.y1 - w.y0 : w.x1 - w.x0;
    const i = nCar++, truck = nTruck < 2 && (i === 1 || r() < 0.12), k = truck ? "truck" : "suv", flip = r() < 0.5 ? 1 : -1;
    if (truck) nTruck++;
    // model length is along its z; face it along the block's long axis
    // 12-08: once a saved edit has moved / turned the car, the shadow and the game's wall block (w is the sim's own wall,
    // so collision follows) go where the car now stands
    P(k, cx, cy, 0, along ? flip : 0, along ? 0 : flip, { len: L / 100 * 0.98, after: (g, edited) => {
      let x = cx, y = cy, ax = along, sc = 1;
      if (edited && g.visible) {
        [x, y] = toGame(g.position); ax = Math.abs(Math.sin(g.rotation.y - Math.atan2(along ? flip : 0, along ? 0 : flip))) < 0.707 ? along : !along;
        sc = g.scale.x / g.userData.base.scl[0];
        const hx = (ax ? L : W) * sc / 2, hy = (ax ? W : L) * sc / 2; w.x0 = x - hx; w.x1 = x + hx; w.y0 = y - hy; w.y1 = y + hy;
      }
      if (!g.visible) return;
      const sh = new T.Mesh(new T.PlaneGeometry(L * sc / 100 * 1.15, W * sc / 100 * 1.3), new T.MeshBasicMaterial({ color: 0x000000, map: softShadowTex(), transparent: true, opacity: 0.55, depthWrite: false }));
      sh.rotation.x = -Math.PI / 2; sh.rotation.z = ax ? 0 : Math.PI / 2; sh.position.copy(V(x, y, 1)); add(sh);
    } }, null, () => oldCar(w, r));
  }
  function oldCar(w, r) {
    const col = w.carCol || CARS[r() * CARS.length | 0], along = w.x1 - w.x0 >= w.y1 - w.y0;
    const L = (along ? w.x1 - w.x0 : w.y1 - w.y0) / 100, W = (along ? w.y1 - w.y0 : w.x1 - w.x0) / 100, k = Math.min(1, L / 4.1), H = 1.45 * k;
    const g = new T.Group(), body = new T.MeshLambertMaterial({ color: col, emissive: 0x15171c }), glass = lam(0x18222e, 0x05080c), dark = lam(0x121214);
    const prof = (pts, depth, mat) => { const sh = new T.Shape(); pts.forEach(([u, z], i) => i ? sh.lineTo(u * L - L / 2, z * H) : sh.moveTo(u * L - L / 2, z * H)); const ge = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: false }); ge.translate(0, 0, -depth / 2); const m = new T.Mesh(ge, mat); g.add(m); return m; };
    prof([[0, 0.2], [0, 0.5], [0.03, 0.6], [0.26, 0.63], [0.88, 0.64], [0.98, 0.6], [1, 0.52], [1, 0.2]], W, body);
    prof([[0.27, 0.62], [0.39, 0.95], [0.72, 0.96], [0.87, 0.63]], W - 0.12, glass);
    for (const u of [0.18, 0.8]) for (const s of [-1, 1]) { const wh = new T.Mesh(new T.CylinderGeometry(0.22 * H, 0.22 * H, 0.2 * k, 14), dark); wh.rotation.x = Math.PI / 2; wh.position.set((u - 0.5) * L, 0.22 * H, s * (W / 2 - 0.08 * k)); g.add(wh); }
    if (!along) g.rotation.y = Math.PI / 2;
    g.position.copy(V((w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, 0)); add(g);
  }
  function house(w, r) {
    const floors = 2 + (r() < 0.45 ? 1 : 0), H = floors * 280 + 40, yard = Math.min(w.x1 - w.x0, w.y1 - w.y0) >= 500;
    const ins = yard ? 70 : 0, x0 = w.x0 + ins, y0 = w.y0 + ins, x1 = w.x1 - ins, y1 = w.y1 - ins;
    const brick = r() < 0.45, col = brick ? 0xa08070 : BODY[r() * BODY.length | 0];
    const body = box(x0, y0, x1, y1, 0, H, wallMat(col, brick ? "brick" : "stucco", brick ? 0x1a100c : 0x18160f)); uvWorld(body, brick ? 1.8 : 3.2, 0, H / 100);
    { const pl = box(x0 - 4, y0 - 4, x1 + 4, y1 + 4, 0, 45, wallMat(0x6a665e, "cement", 0x0c0b09)); uvWorld(pl, 1.6, 0, 0.45); }
    if (yard) {   // the yard wall on the lot line (what the player actually walks along)
      const wh = 200, yb = r() < 0.5;
      yardWall(w.x0, w.y0, w.x1, w.y0 + 18, wh, r, true, yb); yardWall(w.x0, w.y1 - 18, w.x1, w.y1, wh, r, true, yb);
      yardWall(w.x0, w.y0 + 18, w.x0 + 18, w.y1 - 18, wh, r, true, yb); yardWall(w.x1 - 18, w.y0 + 18, w.x1, w.y1 - 18, wh, r, true, yb);
    }
    // floor bands: a thin concrete ledge between floors, like the villas in the concepts
    const bm = lam(0x7c776c, 0x0e0d0b);
    for (let f = 1; f < floors; f++) box(x0 - 6, y0 - 6, x1 + 6, y1 + 6, f * 280 - 6, f * 280 + 6, bm);
    // roof: small houses get a gable, the rest a flat roof with a parapet and often a blue water tank
    const dx = x1 - x0, dy = y1 - y0;
    if (dx * dy < 900 * 900 && r() < 0.4) {
      const along = dx >= dy, span = along ? dy : dx, len = along ? dx : dy, sh = new T.Shape();
      sh.moveTo(-span / 200 - 0.15, 0); sh.lineTo(span / 200 + 0.15, 0); sh.lineTo(0, Math.min(2.4, span / 260)); sh.lineTo(-span / 200 - 0.15, 0);
      const gm = new T.ExtrudeGeometry(sh, { depth: len / 100 + 0.3, bevelEnabled: false }), roof = new T.Mesh(gm, lam(r() < 0.5 ? 0x34484a : 0x5e342c));
      gm.translate(0, 0, -(len / 100 + 0.3) / 2); if (along) roof.rotation.y = Math.PI / 2;
      roof.position.copy(V((x0 + x1) / 2, (y0 + y1) / 2, H)); add(roof);
    } else {
      const pm = lam(0x7a766c);
      box(x0, y0, x1, y0 + 10, H, H + 45, pm); box(x0, y1 - 10, x1, y1, H, H + 45, pm); box(x0, y0, x0 + 10, y1, H, H + 45, pm); box(x1 - 10, y0, x1, y1, H, H + 45, pm);
      if (r() < 0.55) { const tk = new T.Mesh(new T.CylinderGeometry(0.42, 0.42, 0.75, 14), lam(0x2b5aa4, 0x08142a)); tk.position.copy(V(x0 + 60 + r() * Math.max(1, dx - 120), y0 + 60 + r() * Math.max(1, dy - 120), H + 38)); add(tk); }
    }
    // faces: windows on every floor, wall fittings on the street side, poles and small props along the lot line
    const faces = [[x0, y0, x1, y0, 0, -1], [x0, y1, x1, y1, 0, 1], [x0, y0, x0, y1, -1, 0], [x1, y0, x1, y1, 1, 0]];
    const lot = [[w.x0, w.y0, w.x1, w.y0], [w.x0, w.y1, w.x1, w.y1], [w.x0, w.y0, w.x0, w.y1], [w.x1, w.y0, w.x1, w.y1]];
    faces.forEach(([ax, ay, bx, by, nx, ny], fi) => {
      const len = Math.hypot(bx - ax, by - ay), n = Math.floor((len - 60) / PR.winStep);
      for (let i = 0; i < n; i++) {
        const u = (len - (n - 1) * PR.winStep) / 2 + i * PR.winStep, px = ax + (bx - ax) * u / len + nx * 3, py = ay + (by - ay) * u / len + ny * 3;
        for (let f = 0; f < floors; f++) if (!(f === 0 && yard)) (r() < winLit ? winL : winD).push([px, py, f * 280 + 150, nx !== 0, f === 0]);
      }
      if (!yard) fronts.push([ax, ay, bx, by, nx, ny, H]);
      const [lx, ly, mx, my] = lot[fi], ll = Math.hypot(mx - lx, my - ly);
      for (let u = 300; u < ll - 150; u += PR.poleGap) { const px = lx + (mx - lx) * u / ll + nx * 22, py = ly + (my - ly) * u / ll + ny * 22; if (inb(px, py) && !solid(px, py) && !poles.some(q => Math.hypot(q[0] - px, q[1] - py) < PR.poleMin)) poles.push([px, py, nx, ny]); }
      if (r() < PR.propChance) { const u = ll * (0.2 + r() * 0.6), px = lx + (mx - lx) * u / ll + nx * 32, py = ly + (my - ly) * u / ll + ny * 32; if (inb(px, py) && !solid(px, py)) props.push([px, py, r() * 3 | 0, nx, ny]); }
    });
  }
  // wall fittings along street faces: gas pipe, electric meter, cable box, drain pipe, air conditioner on a bracket
  const fitted = [];
  for (const [ax, ay, bx, by, nx, ny, H] of fronts) {
    const len = Math.hypot(bx - ax, by - ay); if (len < 250) continue;
    let s = ((ax * 92821) ^ (ay * 68917) ^ (bx * 1237) ^ SEED) >>> 0 || 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const at = (u, off) => [ax + (bx - ax) * u / len + nx * (off || 4), ay + (by - ay) * u / len + ny * (off || 4)];
    const free = (x, y) => !solid(x + nx * 20, y + ny * 20) && !fitted.some(q => Math.hypot(q[0] - x, q[1] - y) < 120);
    const n = Math.min(PR.fitMax, Math.floor(len / PR.fitEvery));
    for (let i = 0; i < n; i++) {
      const u = 80 + r() * (len - 160), [x, y] = at(u); if (!free(x, y)) continue; fitted.push([x, y]);
      const pick = r();
      if (pick < 0.22) P("meter", x, y, 120, nx, ny);
      else if (pick < 0.4 && H >= 250) P("gas", x, y, 0, nx, ny, { h: Math.min(2.6, H / 100 - 0.2) });
      else if (pick < 0.55) P("cable", x, y, 90, nx, ny);
      else if (pick < 0.78 && H >= 300) {   // drain pipe down the wall to a cement block
        const ph = Math.min(H, 600) - 60, [px, py] = at(u, 9);
        const pipe = new T.Mesh(new T.CylinderGeometry(0.05, 0.05, ph / 100, 10), lam(0x5e605e, 0x080808)); pipe.position.copy(V(px, py, 90 + ph / 2)); add(pipe);
        P("pipeEnd", px, py, 0, nx, ny, { h: 0.95 });
        P("elbow", px, py, 90 + ph - 30, nx, ny, { h: 0.45 });
      } else if (H >= 300) { P("bracket", x, y, 230, nx, ny, { len: 0.9 }); P("aircon", ...at(u, 32), 236, nx, ny, { len: 0.8 }); }
    }
  }
  // curbs along street faces (instanced from the Tripo curb), drain grates in them, manholes and asphalt patches out on the road
  // (12-03) Runs along all four faces of every wall block except cars, end to end, so a lane's curb no longer stops where one
  // block meets the next (short yard walls, small blocks and yard-house lot walls used to get none). Spots against another
  // block or off the map are skipped.
  // The drains, manholes and patches still step along the old front-based list, so their spots (and edits keyed by them) stay.
  const curbs = [], roadCurbs = [], cstep = Math.max(20, PR.curbStep);
  for (const [ax, ay, bx, by, nx, ny] of fronts) {
    const len = Math.hypot(bx - ax, by - ay);
    for (let u = 50; u < len - 40; u += cstep) { const x = ax + (bx - ax) * u / len + nx * 14, y = ay + (by - ay) * u / len + ny * 14; if (!solidNC(x + nx * 12, y + ny * 12)) roadCurbs.push([x, y, nx, ny]); }
  }
  // faces on the same line with the same facing are joined first, so blocks that meet leave no half-piece hole at the seam
  const runs = new Map();
  for (const w of walls) {
    if (w.kind !== "wall" || cars.has(w)) continue;
    for (const [nx, ny, c, a, b] of [[0, -1, w.y0, w.x0, w.x1], [0, 1, w.y1, w.x0, w.x1], [-1, 0, w.x0, w.y0, w.y1], [1, 0, w.x1, w.y0, w.y1]]) {
      const key = nx + "," + ny + "," + c; if (!runs.has(key)) runs.set(key, { nx, ny, c, iv: [] }); runs.get(key).iv.push([a, b]);
    }
  }
  for (const { nx, ny, c, iv } of runs.values()) {
    iv.sort((p, q) => p[0] - q[0]);
    const merged = []; for (const [a, b] of iv) { const l = merged[merged.length - 1]; if (l && a <= l[1] + 1) l[1] = Math.max(l[1], b); else merged.push([a, b]); }
    for (const [a, b] of merged) {
      const len = b - a, n = Math.floor(len / cstep); if (n < 1) continue;
      for (let i = 0; i < n; i++) {
        const t = a + (len - (n - 1) * cstep) / 2 + i * cstep, x = nx ? c + nx * 14 : t, y = nx ? t : c + ny * 14;
        if (inb(x, y) && !solidNC(x + nx * 12, y + ny * 12) && !solidNC(x, y)) curbs.push([x, y, nx, ny]);
      }
    }
  }
  const inst = (k, list, scl, put) => {
    const go = () => { const G = GL[PROP[k].f]; if (!G || !list.length) return; let mesh = null; G.s.traverse(o => { if (o.isMesh && !mesh) mesh = o; }); if (!mesh) return;
      const c = G.b.getCenter(new T.Vector3()), geo = mesh.geometry.clone(); geo.applyMatrix4(mesh.matrixWorld); geo.translate(-c.x, -G.b.min.y, -c.z);
      const im = new T.InstancedMesh(geo, mesh.material, list.length), m4 = new T.Matrix4(), qq = new T.Quaternion(), ss = new T.Vector3();
      list.forEach((it, i) => { const [x, y, z, ry, sk] = put(it); qq.setFromAxisAngle(new T.Vector3(0, 1, 0), ry); ss.setScalar(scl * (sk || 1)); m4.compose(V(x, y, z), qq, ss); im.setMatrixAt(i, m4); });
      add(im); STATS[k] = (STATS[k] || 0) + list.length; };
    if (GL[PROP[k].f] !== undefined) go(); else WAIT.push({ f: PROP[k].f, fn: go, gen: GEN });
  };
  OB.curbs = curbs;
  // the curb file is 1 m long along x, its face toward +z: turn it to run along the wall, face out to the street
  inst("curb", curbs, 1.0, ([x, y, nx, ny]) => [x, y, 0, Math.atan2(nx, ny)]);
  const road = [];
  { let s2 = ((walls.length * 7919 + 13) ^ SEED) >>> 0 || 13; const r2 = () => (s2 = (s2 * 16807) % 2147483647) / 2147483647;
    roadCurbs.forEach((c, i) => { if (i % PR.drainEvery === (PR.drainEvery >> 1) && r2() < 0.7) road.push(["drain", c[0] + c[2] * 40, c[1] + c[3] * 40, Math.atan2(c[2], c[3])]); });
    roadCurbs.forEach((c, i) => { if (i % PR.manholeEvery === (PR.manholeEvery >> 1)) road.push(["manhole", c[0] + c[2] * (160 + r2() * 120), c[1] + c[3] * (160 + r2() * 120), r2() * 6]); });
    roadCurbs.forEach((c, i) => { if (i % PR.patchEvery === (PR.patchEvery >> 1) && r2() < 0.8) road.push(["patch", c[0] + c[2] * (110 + r2() * 200), c[1] + c[3] * (110 + r2() * 200), r2() * 6]); }); }
  for (const [k, x, y, ry] of road) if (!solid(x, y)) P(k, x, y, 0.3, Math.sin(ry), Math.cos(ry), k === "patch" ? { len: 1.4 + (x % 7) / 7 } : null);
  // windows: a frame, a pane (lit or dark) and, on the ground floor, iron bars
  const wgeo = new T.BoxGeometry(1, 1, 1), mtx = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3();
  const frames = winL.concat(winD);
  if (frames.length) {
    const im = new T.InstancedMesh(wgeo, lam(0x3c3a36, 0x0a0a0a), frames.length);
    frames.forEach(([x, y, z, onX], i) => { sc.set(onX ? 0.07 : 0.98, 1.22, onX ? 0.98 : 0.07); mtx.compose(V(x, y, z), q, sc); im.setMatrixAt(i, mtx); });
    // mullions: a cross in each window, in front of the pane
    const mu = new T.InstancedMesh(wgeo, lam(0x34322e, 0x080808), frames.length * 2);
    frames.forEach(([x, y, z, onX], i) => {
      sc.set(onX ? 0.1 : 0.05, 1.05, onX ? 0.05 : 0.1); mtx.compose(V(x, y, z), q, sc); mu.setMatrixAt(i * 2, mtx);
      sc.set(onX ? 0.1 : 0.84, 0.05, onX ? 0.84 : 0.1); mtx.compose(V(x, y, z + 12), q, sc); mu.setMatrixAt(i * 2 + 1, mtx);
    });
    add(mu);
    // sills
    const si = new T.InstancedMesh(wgeo, lam(0x6c685e, 0x0a0a08), frames.length);
    frames.forEach(([x, y, z, onX], i) => { sc.set(onX ? 0.16 : 1.1, 0.06, onX ? 1.1 : 0.16); mtx.compose(V(x, y, z - 64), q, sc); si.setMatrixAt(i, mtx); });
    add(si);
    add(im);
    const bars = frames.filter(f => f[4]);
    if (bars.length) {
      const bm = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), lam(0x2a2826, 0x050505), bars.length * 6);
      let k = 0;
      for (const [x, y, z, onX] of bars) for (let j = 0; j < 6; j++) {
        const o2 = (j - 2.5) * 0.16; sc.set(onX ? 0.03 : 0.025, 1.1, onX ? 0.025 : 0.03);
        mtx.compose(new T.Vector3(x / 100 + (onX ? 0 : o2) + (onX ? (Math.sign(1) * 0) : 0), z / 100, y / 100 + (onX ? o2 : 0)), q, sc); bm.setMatrixAt(k++, mtx);
      }
      add(bm);
    }
  }
  // every window has a dark pane; a lit one sits just around it, so a light going out (o.litWins.set) shows the dark pane
  for (const [list, mat, lit] of [[winL, new T.MeshBasicMaterial({ color: 0xffffff, map: winTex() }), 1], [winD.concat(winL), lam(0x10141a, 0x06080c), 0]]) {
    if (!list.length) continue;
    const im = new T.InstancedMesh(wgeo, mat, list.length), put = (i, [x, y, z, onX], off) => { const a = lit ? 0.09 : 0.085, b = lit ? 0.8 : 0.82; if (off) sc.set(0, 0, 0); else sc.set(onX ? a : b, lit ? 1.04 : 1.06, onX ? b : a); mtx.compose(V(x, y, z), q, sc); im.setMatrixAt(i, mtx); };
    list.forEach((w, i) => put(i, w, false));
    add(im);
    if (lit) { const rank = list.map(() => Math.random()); o.litWins = { n: list.length, set(k) { list.forEach((w, i) => put(i, w, rank[i] < k)); im.instanceMatrix.needsUpdate = true; } }; }
  }
  // utility poles (Tripo pole when it is in, else a concrete cylinder with the yellow-black band) and the wires between near ones
  const pm = new T.MeshLambertMaterial({ color: 0x8a867c, map: tex("cement"), emissive: 0x0c0b0a }), wm = new T.LineBasicMaterial({ color: 0x08080a });
  for (const [x, y, nx, ny] of poles) {
    const oldPole = () => {
      const p = new T.Mesh(new T.CylinderGeometry(0.11, 0.15, 7.6, 10), pm); p.position.copy(V(x, y, 380)); add(p);
      const band = new T.Mesh(new T.CylinderGeometry(0.155, 0.155, 0.6, 10), lam(0xb89a20, 0x141004)); band.position.copy(V(x, y, 120)); add(band);
      const arm = new T.Mesh(new T.BoxGeometry(1.1, 0.08, 0.1), lam(0x4a4844)); arm.position.copy(V(x, y, 690)); add(arm);
    };
    P("pole", x, y, 0, nx, ny, { h: PR.poleH }, null, oldPole);
  }
  const linked = new Set();
  poles.forEach((a, i) => {
    poles.map((b, j) => [j, Math.hypot(b[0] - a[0], b[1] - a[1])]).filter(([j, d]) => j !== i && d < PR.wireReach).sort((u, v) => u[1] - v[1]).slice(0, 2).forEach(([j]) => {
      const key = Math.min(i, j) + "," + Math.max(i, j); if (linked.has(key)) return; linked.add(key);
      const b = poles[j];
      for (const [off, zz] of [[-35, 760], [35, 760], [0, 700], [0, 640]]) {
        const pts = []; for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(V(a[0] + (b[0] - a[0]) * t + off * 0.3, a[1] + (b[1] - a[1]) * t, zz - Math.sin(Math.PI * t) * 55)); }
        add(new T.Line(new T.BufferGeometry().setFromPoints(pts), wm));
      }
    });
  });
  // clotheslines (12-03): across a narrow gap between two facing fronts, a sagging line with a few muted cloths on it
  {
    const want = PR.clothes >= 0 ? PR.clothes : o.chap === "m8" ? 3 : 1, lines = [], cm = [0x5a564e, 0x464c54, 0x5c463c, 0x66625a, 0x3c4450, 0x523e3e];
    for (const A of fronts) for (const B of fronts) {
      if (lines.length >= want * 3) break;
      if (A[4] + B[4] !== 0 || A[5] + B[5] !== 0) continue;
      const alongX = A[5] !== 0, ga = alongX ? A[1] : A[0], gb = alongX ? B[1] : B[0], gap = (gb - ga) * (alongX ? A[5] : A[4]);
      if (gap < 150 || gap > 650) continue;
      const lo = Math.max(alongX ? Math.min(A[0], A[2]) : Math.min(A[1], A[3]), alongX ? Math.min(B[0], B[2]) : Math.min(B[1], B[3])) + 80;
      const hi = Math.min(alongX ? Math.max(A[0], A[2]) : Math.max(A[1], A[3]), alongX ? Math.max(B[0], B[2]) : Math.max(B[1], B[3])) - 80;
      for (let u = lo; u < hi; u += 420) lines.push([alongX, u, ga, gb]);
    }
    let sd = (5 ^ SEED) >>> 0 || 5; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const pick = lines.sort(() => rnd() - 0.5).slice(0, want), lm = new T.LineBasicMaterial({ color: 0x2a2826 });
    for (const [alongX, u, ga, gb] of pick) {
      const z = 300 + rnd() * 50, at = t => { const g = ga + (gb - ga) * t; return alongX ? [u, g] : [g, u]; }, zz = t => z - Math.sin(Math.PI * t) * 30;
      const pts = []; for (let k = 0; k <= 12; k++) { const [x, y] = at(k / 12); pts.push(V(x, y, zz(k / 12))); }
      add(new T.Line(new T.BufferGeometry().setFromPoints(pts), lm));
      const n = 2 + (rnd() * 3 | 0);
      for (let i = 0; i < n; i++) {
        const t = 0.2 + 0.6 * (i + rnd() * 0.5) / n, [x, y] = at(t), w = 0.25 + rnd() * 0.25, h = 0.3 + rnd() * 0.35;
        const c = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshLambertMaterial({ color: cm[rnd() * cm.length | 0], emissive: 0x050404, side: T.DoubleSide }));
        c.position.copy(V(x, y, zz(t) - h * 50 - 2)); c.rotation.y = alongX ? Math.PI / 2 : 0; c.rotation.y += (rnd() - 0.5) * 0.2; add(c);
      }
    }
  }
  // small props by the house fronts: red basin, planter trio (or a styrofoam box), meter-box on a post
  for (const [x, y, k, nx, ny] of props) {
    if (k === 0) P("basin", x, y, 0, nx, ny, null, null, () => { const b = new T.Mesh(new T.CylinderGeometry(0.3, 0.24, 0.2, 14), lam(0xc4302a, 0x200806)); b.position.copy(V(x, y, 10)); add(b); });
    else if (k === 1) {   // one to three single pots in a loose row along the wall, each turned a little
      let s3 = ((x * 7919) ^ (y * 104729) ^ SEED) >>> 0 || 3; const r3 = () => (s3 = (s3 * 16807) % 2147483647) / 2147483647;
      const n = 1 + (r3() * 3 | 0), tx = -ny, ty = nx, ks = ["pot1", "pot2", "pot3"].sort(() => r3() - 0.5);
      for (let i = 0; i < n; i++) {
        const u = (i - (n - 1) / 2) * (32 + r3() * 14), a = (r3() - 0.5) * 1.2;
        P(ks[i], x + tx * u + nx * (r3() * 8), y + ty * u + ny * (r3() * 8), 0, nx * Math.cos(a) - ny * Math.sin(a), nx * Math.sin(a) + ny * Math.cos(a), null, null, i ? null : () => P("basin", x, y, 0, nx, ny, { len: 0.5 }));
      }
    }
    else P("aircon", x, y, 0, nx, ny, { len: 0.8 });
  }
  // props added in the level editor: placed with their default size, then their saved transform
  (chapEd().add || []).forEach((e, i) => { if (PROP[e.k]) P(e.k, 0, 0, 0, 0, 1, { id: "+" + e.k + "#" + (i + 1), added: true, ai: i, edit: e }); });
  return done;
}
// 12-03: the Tripo lamp's own glass glows instead of a sphere laid over it. Each placed lamp gets its own copies of the
// file's materials; inside a world-space sphere round the globe (c, r in m) the albedo is pressed toward dark glass while
// off, and emits albedo x warm colour while on (the dark iron cage in the texture stays dark). view3d sets uOn per frame.
// 12-03: the cage bars are only painted in the Tripo texture, with ragged edges along the UV islands, and the glass
// between them is ~35% dark seams. So measure, once per file, where the texture is dark on the globe: the meridian bars
// (angle round the vertical axis, in the lamp's own frame), the ring band (height / r) and the iron cap (height / r above
// which it is all dark). The shader then draws clean bars and ring and one flat glass tone; the cap keeps the texture.
const CAGE = {};
function measureCage(mesh, c, r, th) {
  const key = mesh.geometry.uuid + (mesh.material.map ? mesh.material.map.uuid : "");
  if (CAGE[key] !== undefined) return CAGE[key];
  let res = null;
  try {
    const img = mesh.material.map && mesh.material.map.image; if (!img || !img.width) throw 0;
    const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
    const cx = cv.getContext("2d"); cx.drawImage(img, 0, 0); const D = cx.getImageData(0, 0, cv.width, cv.height).data, W = cv.width, H = cv.height;
    const g = mesh.geometry, p = g.attributes.position, uv = g.attributes.uv, ix = g.index; mesh.updateMatrixWorld(true); const M = mesh.matrixWorld;
    const A = Array.from({ length: 180 }, () => [0, 0]), HB = Array.from({ length: 80 }, () => [0, 0]);
    const P = [new T.Vector3(), new T.Vector3(), new T.Vector3()], UV = [new T.Vector2(), new T.Vector2(), new T.Vector2()];
    const BW = [[1 / 3, 1 / 3], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2], [0.45, 0.45], [0.1, 0.45], [0.45, 0.1]], n = (ix ? ix.count : p.count) / 3;
    for (let t = 0; t < n; t++) {
      for (let j = 0; j < 3; j++) { const vi = ix ? ix.getX(t * 3 + j) : t * 3 + j; P[j].fromBufferAttribute(p, vi).applyMatrix4(M); UV[j].fromBufferAttribute(uv, vi); }
      for (const [b1, b2] of BW) {
        const b0 = 1 - b1 - b2, dx = P[0].x * b0 + P[1].x * b1 + P[2].x * b2 - c.x, dy = P[0].y * b0 + P[1].y * b1 + P[2].y * b2 - c.y, dz = P[0].z * b0 + P[1].z * b1 + P[2].z * b2 - c.z;
        if (Math.hypot(dx, dy, dz) / r > 1.08) continue;
        const tu = UV[0].x * b0 + UV[1].x * b1 + UV[2].x * b2, tv = UV[0].y * b0 + UV[1].y * b1 + UV[2].y * b2;
        const k = (Math.min(H - 1, Math.max(0, Math.floor(tv * H))) * W + Math.min(W - 1, Math.max(0, Math.floor(tu * W)))) * 4;
        const dark = (D[k] + D[k + 1] + D[k + 2]) / 765 < 0.4 ? 1 : 0, ry = dy / r;
        let a = Math.atan2(dz, dx) + th; a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        if ((ry > 0 && ry < 0.5) || (ry < -0.35 && ry > -0.8)) { const b = A[Math.floor(a / (2 * Math.PI) * 180) % 180]; b[0] += dark; b[1]++; }
        const hi = Math.floor((ry + 1) * 40); if (hi >= 0 && hi < 80) { HB[hi][0] += dark; HB[hi][1]++; }
      }
    }
    const fr = b => b[1] ? b[0] / b[1] : 0, a = A.map(fr), h = HB.map(fr);
    // meridian bars: runs of dark angle bins (wrapping), weighted centre, half-width from the bins over 25 %
    const bars = []; let start = a.findIndex(v => v < 0.1); if (start < 0) start = 0;
    for (let i = 0, run = null; i <= 180; i++) {
      const j = (start + i) % 180, on = i < 180 && a[j] > 0.15;
      if (on) { run = run || { s: 0, w: 0, n: 0 }; run.s += a[j] * (start + i + 0.5); run.w += a[j]; if (a[j] > 0.25) run.n++; }
      else if (run) { bars.push({ ang: (run.s / run.w) * 2 * Math.PI / 180, hw: Math.max(1, run.n) * Math.PI / 180 }); run = null; }
    }
    // ring: the dark band between the bars' rows; cap: lowest height from which it stays dark to the top
    let r0 = 99, r1 = -99; for (let i = 0; i < 80; i++) { const ry = i / 40 - 1; if (ry > -0.6 && ry < 0.5 && h[i] > 0.7) { r0 = Math.min(r0, ry); r1 = Math.max(r1, ry + 1 / 40); } }
    let cap = 1.2; for (let i = 79; i >= 0 && (h[i] > 0.85 || !HB[i][1]); i--) if (HB[i][1]) cap = i / 40 - 1;
    if (bars.length < 2 || bars.length > 8) throw 0;
    const hw = bars.reduce((s, b) => s + b.hw, 0) / bars.length;
    res = { bars: bars.map(b => b.ang).concat([99, 99, 99, 99, 99, 99, 99, 99]).slice(0, 8), barW: hw * 0.9, ring: r1 > r0 ? new T.Vector2((r0 + r1) / 2, (r1 - r0) / 2) : new T.Vector2(9, 0), cap };
  } catch (e) { res = null; }
  CAGE[key] = res; return res;
}
function glassGlow(grp, c, r, col) {
  const U = { uGC: { value: c.clone() }, uGR: { value: r }, uOn: { value: 0 }, uCol: { value: new T.Color(col) } };
  // 12-03: P01s2 (split by hand in Maya) has the glass as its own mesh, Lamp_Obj; the bars and ring are in Pole_Obj.
  // Then only that mesh changes: one flat glass tone, darkened while off, emitting while on. No sphere mask, no measured cage.
  const split = []; grp.traverse(o => { if (o.isMesh && /Lamp_Obj/.test(o.name) && o.material && o.material.isMeshStandardMaterial) split.push(o); });
  if (split.length) {
    for (const o of split) {
      const m = o.material.clone(); useEnv(m, o.material.envMapIntensity === undefined ? 0.25 : o.material.envMapIntensity);
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U);
        sh.fragmentShader = "uniform float uOn; uniform vec3 uCol;\n" + sh.fragmentShader
          .replace("#include <map_fragment>", "#include <map_fragment>\n diffuseColor.rgb = diffuse * vec3(0.82, 0.8, 0.76);\n vec3 gAlb = diffuseColor.rgb;\n diffuseColor.rgb *= mix(vec3(0.32, 0.36, 0.42), vec3(1.0), uOn);")
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += uCol * gAlb * uOn * 1.6;");
      };
      m.customProgramCacheKey = () => "glassSplit"; o.material = m;
    }
    return U;
  }
  grp.updateMatrixWorld(true); const e = grp.matrixWorld.elements, th = Math.atan2(e[8], e[0]);
  let cage = null; grp.traverse(o => { if (!cage && o.isMesh && o.material && o.material.map) cage = measureCage(o, c, r, th); });
  if (cage) Object.assign(U, { uYaw: { value: th }, uBars: { value: cage.bars }, uBarW: { value: cage.barW }, uRing: { value: cage.ring }, uCap: { value: cage.cap } });
  grp.traverse(o => {
    if (!o.isMesh || !o.material || !o.material.isMeshStandardMaterial) return;
    const m = o.material.clone(); useEnv(m, o.material.envMapIntensity === undefined ? 0.25 : o.material.envMapIntensity);
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = "varying vec3 vGW;\n" + sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = "varying vec3 vGW;\nuniform vec3 uGC; uniform float uGR; uniform float uOn; uniform vec3 uCol;\n" +
        (cage ? "#define GCAGE\nuniform float uYaw; uniform float uBars[8]; uniform float uBarW; uniform vec2 uRing; uniform float uCap;\n" : "") + sh.fragmentShader
        // 12-03: the globe's glass is cut into many UV islands with dark seams and cracks between them, which read as facets.
        // Inside the mask take the brightest texel in a small ring (closes thin seams, keeps the wide cage bars) and paint
        // the glass one flat tone, so only glass vs cage is left of the texture.
        .replace("#include <map_fragment>", "#include <map_fragment>\n float gMask = 1.0 - smoothstep(uGR * 1.08, uGR * 1.14, distance(vGW, uGC));\n" +
          "#ifdef USE_MAP\n { float gL = dot(texture2D(map, vUv).rgb, vec3(0.333)); for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; vec2 d = vec2(cos(a), sin(a)) / 1024.0;\n" +
          "   gL = max(gL, dot(texture2D(map, vUv + d * 1.5).rgb, vec3(0.333))); }\n" +
          "   vec3 gTone = diffuse * mix(vec3(0.05), vec3(0.82, 0.8, 0.76), smoothstep(0.32, 0.55, gL));\n" +
          "#ifdef GCAGE\n   { vec3 gD = vGW - uGC; float gRy = gD.y / uGR, gHr = length(gD.xz) / uGR, gA = atan(gD.z, gD.x) + uYaw, gBar = 0.0;\n" +
          "     for (int k = 0; k < 8; k++) { float arc = abs(mod(gA - uBars[k] + 3.14159265, 6.2831853) - 3.14159265) * max(gHr, 0.05); float fw = fwidth(arc) + 1e-4;\n" +
          "       gBar = max(gBar, 1.0 - smoothstep(uBarW - fw, uBarW + fw, arc)); }\n" +
          "     float rd = abs(gRy - uRing.x), rf = fwidth(rd) + 1e-4; gBar = max(gBar, 1.0 - smoothstep(uRing.y - rf, uRing.y + rf, rd));\n" +
          "     vec3 gProc = diffuse * mix(vec3(0.82, 0.8, 0.76), vec3(0.05), gBar);\n" +
          "     gTone = mix(gProc, gTone, smoothstep(uCap - 0.03, uCap + 0.03, gRy)); }\n#endif\n" +
          "   diffuseColor.rgb = mix(diffuseColor.rgb, gTone, gMask); }\n#endif\n" +
          " vec3 gAlb = diffuseColor.rgb;\n diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.32, 0.36, 0.42), gMask * (1.0 - uOn));")
        // 12-03: the Tripo globe is faceted; inside the mask shade with the analytic sphere normal instead
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n normal = normalize(mix(normal, normalize((viewMatrix * vec4(normalize(vGW - uGC), 0.0)).xyz), gMask));")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += uCol * gAlb * gMask * uOn * 1.6;");
    };
    m.customProgramCacheKey = () => cage ? "glassGlowC" : "glassGlow";
    o.material = m;
  });
  return U;
}
// street lamp for the game's lamp l (head at height h cm over (l.x, l.y)): the pole stands off to the side so the globe hangs
// over the lamp's point. dir: unit (dx, dy) from the pole toward the globe. Tripo P01s when it is in, else the concept P01 v3
// built from parts: concrete pole, curved iron arm, two fuse boxes, short cut wires. Returns the globe radius (m).
function lamp(add, V, l, h, dir, big, room) {
  const POLE_ROT = Math.PI + PR.lampPoleRot;   // P02e hangs three transformers round its shaft; this turn and a 12 m pole keep them above the arm lamp (12-03)
  const [dx, dy] = dir, reach = big ? 95 : 75, px = l.x - dx * reach, py = l.y - dy * reach;
  const glowCol = l.kind === "dead" ? 0x7ab8ff : 0xffb460;   // 12-03: a touch bluer than 0x9fd0ff (0x4a96ff was too blue)
  l._glass = [];   // glassGlow uniforms of this lamp's Tripo globe, filled when the file is placed
  const glass = r => grp => { grp.updateMatrixWorld(true); const c = V(l._gx, l._gy, h), U = glassGlow(grp, c, r, glowCol); l._glass.push(U); grp.userData.glassU = U; grp.userData.gLocal = grp.worldToLocal(c.clone()); };
  const old = () => {
    const pm = new T.MeshLambertMaterial({ color: 0x9a968c, map: tex("cement"), emissive: 0x0e0d0b });
    const top = h + 70, pole = new T.Mesh(new T.CylinderGeometry(0.1, 0.13, top / 100, 12), pm); pole.position.copy(V(px, py, top / 2)); add(pole);
    for (const z of [h * 0.35, h * 0.5, h - 10]) { const b = new T.Mesh(new T.CylinderGeometry(0.115, 0.115, 0.04, 12), lam(0x6a5a48, 0x0a0806)); b.position.copy(V(px, py, z)); add(b); }
    // arm: up from the pole's side, over and down to the globe
    const a0 = V(px + dx * 12, py + dy * 12, h - 40), a1 = V(px + dx * 12, py + dy * 12, h + 45), a2 = V(l.x, l.y, h + 60), a3 = V(l.x, l.y, h + 22);
    const curve = new T.CubicBezierCurve3(a0, a1, V(px + dx * 12 + dx * reach * 0.2, py + dy * 12 + dy * reach * 0.2, h + 70), a2);
    const arm = new T.Mesh(new T.TubeGeometry(curve, 20, 0.025, 8, false), lam(0x7c7e7e, 0x0c0c0c)); add(arm);
    const drop = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, (h + 60 - (h + 22)) / 100, 8), lam(0x7c7e7e, 0x0c0c0c)); drop.position.copy(V(l.x, l.y, h + 41)); add(drop);
    const cap = new T.Mesh(new T.CylinderGeometry(0.05, 0.11, 0.07, 14), lam(0x5c5e5e, 0x0a0a0a)); cap.position.copy(V(l.x, l.y, h + 22)); add(cap);
    const bm = lam(0xb4b0a6, 0x14120e);
    for (const z of [h * 0.42, h * 0.3]) { const fb = new T.Mesh(new T.BoxGeometry(0.2, 0.3, 0.14), bm); fb.position.copy(V(px + dx * 18, py + dy * 18, z)); fb.rotation.y = Math.atan2(dx, dy); add(fb); }
    const wm = new T.LineBasicMaterial({ color: 0x111111 });
    for (const k of [-1, 0, 1]) add(new T.Line(new T.BufferGeometry().setFromPoints([V(px, py, top - 25), V(px - dx * 30 + dy * k * 12, py - dy * 30 - dx * k * 12, top - 5 + k * 6)]), wm));
  };
  // tall lamps (head over 4 m): no stretched street lamp; the arm lamp (P01p) at its own proportions bolted to a utility
  // pole (P02e, 12 m: real utility poles run 10-16 m, and its transformers then sit above the arm). P01p measured 12-03: the plate (bottom 30 %) and the globe (centre 48 % up, 0.27 of the height across)
  // lie on a diagonal of the file, plate -> globe = (-0.394, +0.486) in (x, z), so rot +0.681 turns it onto dir; the globe
  // centre is 0.247 H ahead of the box centre, the plate's back 0.437 H behind. The P02e shaft is off the box centre by
  // (-0.022, -0.023) of its height, about 0.16 m in radius at lamp height.
  if (h > 400 && GL[PROP.armLamp.f] !== false && GL[PROP.pole.f] !== false) {
    // globe over the lamp's point (the light's centre); where the wall is too close the whole lamp moves out a little.
    // The pole's shaft is where a bolt hits the lamp (l._hx, l._hy; sim.js reads them, 12-03)
    const S = PR.lampArmS, PH = PR.lampPoleH, rP = 16, ahead = 0.247 * S * 100, back = 0.437 * S * 100, need = ahead + back + rP;
    const push = Math.max(0, need - (room || 1e9));
    const gx = l.x + dx * push, gy = l.y + dy * push; l._gx = gx; l._gy = gy;
    const ax = gx - dx * ahead, ay = gy - dy * ahead;                       // arm lamp box centre
    prop(add, V, "armLamp", ax, ay, h - 0.48 * S * 100, dx, dy, { h: S, rot: 0.681 }, glass(0.135 * S));
    // the pole turned (POLE_ROT) so its transformers hang clear of the lamp's arm
    const sx = gx - dx * need, sy = gy - dy * need, pr = POLE_ROT, th = Math.atan2(dx, dy) + pr, ox = -0.022 * PH * 100, oz = -0.023 * PH * 100;
    prop(add, V, "pole", sx - (ox * Math.cos(th) + oz * Math.sin(th)), sy - (-ox * Math.sin(th) + oz * Math.cos(th)), 0, dx, dy, { h: PH, rot: pr });
    l._hx = sx; l._hy = sy;
    l._tri = true; l._gz = h; l._sq = [1, 1];
    return 0.135 * S * 1.04;
  }
  if (GL[PROP.lampPost.f] === false) { old(); return 0.2; }
  // the Tripo street lamp (P01s, measured 12-03): the arm reaches along the file's +x (rot -90 deg turns +x toward dir); the globe's centre is 77 % up and
  // 0.087 of the height to +x of the bounding-box centre (the pole is at -0.104). Turn +x toward dir, globe over (l.x, l.y).
  // The pole is 0.191 H behind the globe; where the wall is closer than that, the whole lamp moves out (globe a little off the point).
  // 12-03: at its own proportions (no squeeze), globe over the lamp's point; the pole's shaft is the bolt's hit point (l._hx, l._hy)
  const H = h / 100 / 0.77, arm = 0.191 * H * 100, push = Math.max(0, arm - (room || 1e9));
  l._gx = l.x + dx * push; l._gy = l.y + dy * push;   // where the globe is: view3d puts the bulb and the light there
  l._hx = l._gx - dx * arm; l._hy = l._gy - dy * arm;
  prop(add, V, "lampPost", l._gx - dx * 0.087 * H * 100, l._gy - dy * 0.087 * H * 100, 0, dx, dy, { fit: [0.318 * H, H, 0.144 * H], rot: -Math.PI / 2 }, glass(0.072 * H), old);
  // the globe is opaque in the file, so view3d's bulb wraps it (a touch larger) and glows only while the lamp is on
  l._tri = true; l._gz = h; l._sq = [1, 1];
  return 0.072 * H * 1.04;
}
// ground: the asphalt tile (T01), its pattern ~3 m across
// distant skyline (12-03): rooftops, a hill ridge and a few lit windows on a cylinder that follows the camera,
// so the sky above the alleys has the layered depth of the concepts instead of flat black
function skyline() {
  const Wd = 4096, Hd = 512, cv = document.createElement("canvas"); cv.width = Wd; cv.height = Hd; const x = cv.getContext("2d");
  let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const hz = x.createLinearGradient(0, 0, 0, Hd); hz.addColorStop(0, "rgba(40,52,78,0)"); hz.addColorStop(0.55, "rgba(46,58,86,0.25)"); hz.addColorStop(0.8, "rgba(70,72,86,0.45)"); hz.addColorStop(1, "rgba(70,72,86,0.5)");
  x.fillStyle = hz; x.fillRect(0, 0, Wd, Hd);
  // far hill ridge
  x.fillStyle = "#111522"; x.beginPath(); x.moveTo(0, Hd);
  for (let u = 0; u <= Wd; u += 16) x.lineTo(u, Hd * (0.52 + 0.08 * Math.sin(u / Wd * Math.PI * 6) + 0.04 * Math.sin(u / Wd * Math.PI * 17 + 1)));
  x.lineTo(Wd, Hd); x.fill();
  // rooftops: flat villas with water tanks, gables, a few poles with sagging wires
  const roofs = [];
  for (let u = 0; u < Wd;) { const w = 40 + rnd() * 140, h = Hd * (0.18 + rnd() * 0.22); roofs.push([u, w, h]); u += w + (rnd() < 0.2 ? 10 + rnd() * 30 : 0); }
  x.fillStyle = "#0a0c13";
  for (const [u, w, h] of roofs) {
    const top = Hd - h; x.fillRect(u, top, w, h);
    const k = rnd(); if (k < 0.3) { x.beginPath(); x.moveTo(u - 4, top); x.lineTo(u + w / 2, top - w * 0.25); x.lineTo(u + w + 4, top); x.fill(); }
    else if (k < 0.55) x.fillRect(u + w * (0.2 + rnd() * 0.5), top - 14, 16, 14);
  }
  for (let i = 0; i < 26; i++) { const u = rnd() * Wd, h = Hd * (0.5 + rnd() * 0.12); x.fillRect(u, Hd - h, 3, h); x.fillRect(u - 10, Hd - h + 8, 23, 2); }
  x.strokeStyle = "rgba(7,8,12,0.9)"; x.lineWidth = 1.2;
  for (let i = 0; i < 40; i++) { const u = rnd() * Wd, y = Hd * (0.45 + rnd() * 0.1), L = 80 + rnd() * 200; x.beginPath(); x.moveTo(u, y); x.quadraticCurveTo(u + L / 2, y + 10 + rnd() * 12, u + L, y + (rnd() - 0.5) * 8); x.stroke(); }
  // windows: sparse, warm, a couple of cold ones
  for (const [u, w, h] of roofs) for (let f = 0; f < 3; f++) if (rnd() < 0.22) { const wy = Hd - h + 14 + f * 30; if (wy > Hd - 8) continue; x.fillStyle = rnd() < 0.85 ? `rgba(255,${170 + rnd() * 40 | 0},90,${0.55 + rnd() * 0.4})` : "rgba(170,200,255,0.5)"; x.fillRect(u + 6 + rnd() * Math.max(1, w - 20), wy, 6, 5); }
  // a few far street lamps
  for (let i = 0; i < 14; i++) { const u = rnd() * Wd, y = Hd * (0.78 + rnd() * 0.12), r = 10; const g = x.createRadialGradient(u, y, 0, u, y, r); g.addColorStop(0, "rgba(255,200,120,0.9)"); g.addColorStop(1, "rgba(255,170,80,0)"); x.fillStyle = g; x.fillRect(u - r, y - r, r * 2, r * 2); }
  const t = new T.CanvasTexture(cv); t.wrapS = T.RepeatWrapping; t.repeat.x = 2; t.anisotropy = 4;
  const m = new T.Mesh(new T.CylinderGeometry(120, 120, 44, 64, 1, true), new T.MeshBasicMaterial({ map: t, transparent: true, side: T.BackSide, fog: false, depthWrite: false }));
  m.geometry.translate(0, 44 / 2 - 9, 0); m.renderOrder = -1; return m;
}
function groundTex(W, H) { const t = tl.load(IMG.asphalt + "?v=1202a"); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; t.repeat.set(W / 300, H / 300); return t; }
// 12-08: parking slots = small long wall blocks that come in a set of the same size (map 10's lot: eight 60 x 138 blocks,
// smaller than a car). Each becomes a 410 x 165 car block centred on it ([.., "wall", 145, "car"]), so the game collides
// with the car it draws. story.js calls this on the level copy before the sim is built. Lone small blocks stay walls.
function parkSlots(walls) {
  const key = w => { if ((w[4] || "wall") !== "wall" || w[6] === "car") return null; const dx = w[2] - w[0], dy = w[3] - w[1], t = Math.min(dx, dy), L = Math.max(dx, dy); return L < 240 && L >= 90 && L / t >= 1.7 ? dx + "x" + dy : null; };
  const n = {}; for (const w of walls) { const k = key(w); if (k) n[k] = (n[k] || 0) + 1; }
  return walls.map(w => {
    const k = key(w); if (!k || n[k] < 2) return w;
    const along = w[2] - w[0] >= w[3] - w[1], cx = (w[0] + w[2]) / 2, cy = (w[1] + w[3]) / 2, hx = along ? 205 : 82.5, hy = along ? 82.5 : 205;
    return [cx - hx, cy - hy, cx + hx, cy + hy].map(Math.round).concat(["wall", 145, "car"]);
  });
}
window.TOWN = { dress, parkSlots, skyline, groundTex, groundMat, initEnv, lamp, prop, has, PROP, STATS, GL, WAIT,
  // level edit layer (leveledit.js)
  PARAM_DEF, REG, EDKEY, applyEdit, syncGlass, chapEd, get ED() { return ED; }, set ED(v) { ED = v; }, get PR() { return PR; }, get CHAP() { return CHAP; } };
})();
