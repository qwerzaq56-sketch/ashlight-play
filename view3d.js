// 3D over-the-shoulder view for the story player (three.js r128). Same look and camera as the lab play view
// (Proto/lab/view.js: textured blocks, lamp point lights, shoulder camera that pulls in at walls), rebuilt per chapter.
// story.js owns the game; this file only builds meshes from the level and syncs them each frame.
(function () {
"use strict";
const L = window.Lab;
// 12-10: raised ground (level.terrain, set per build): every point drawn inside a rect is lifted by its h (ramp "s":
// h at the north edge down to 0 at the south edge), so buildings, lamps, people and the camera all stand on it
let TER = null;
// hill: flat on top over the rect, easing to 0 over fx / fy outside it (smoothstep of the scaled distance to the rect)
const hillH = (r, x, y) => { const dx = Math.max(r.x0 - x, 0, x - r.x1) / r.fx, dy = Math.max(r.y0 - y, 0, y - r.y1) / r.fy, t = 1 - Math.hypot(dx, dy); return t <= 0 ? 0 : r.h * t * t * (3 - 2 * t); };
const TH = (x, y) => { if (!TER) return 0; let best = 0;
  for (const r of TER) { if (r.hill) { best = Math.max(best, hillH(r, x, y)); continue; }
    if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) best = Math.max(best, r.ramp ? r.h * (r.y1 - y) / (r.y1 - r.y0) : r.h); }
  return best; };
const V = (x, y, z) => new THREE.Vector3(x / 100, ((z || 0) + TH(x, y)) / 100, y / 100);const canvas = document.getElementById("gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
let scene = null, O = null, g = null, ch = null;
// how much of the street you see: field of view, how far behind the child the camera sits, where the fog starts and ends (m)
const VIEWS = { wide: { fov: 55, back: 480, fog: [9, 36] }, near: { fov: 48, back: 340, fog: [5, 20] }, tight: { fov: 42, back: 260, fog: [3, 13] } };
let VIEW = VIEWS[localStorage.getItem("ashlight_view") || "near"] || VIEWS.near;
let yaw = 0, pitch = 0.32, camBack = null, camSh = 45, camT = 0;
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitV = new THREE.Vector3();

const lam = (c, e, ei) => new THREE.MeshLambertMaterial({ color: c, emissive: e || 0, emissiveIntensity: ei === undefined ? 1 : ei });
// soft round glow for lit lamp heads: a sprite that ignores fog, so a lamp that is on reads from far down the street
// light shaft under a lit Tripo lamp (12-03, values the user picked in the main session's test panel): a frustum from the
// globe's centre straight down, top/bottom radius in m, a = strength (times the glow's fog fade), lo = strength at the
// bottom (top = 1), edge = rim falloff power, tf = fade length at the top (fraction of the height). POOLFOG: the ground
// pool fades over this many times the street fog.
const SHAFT = { top: 0.45, bot: 2.7, a: 0.05, lo: 0.65, edge: 2.1, tf: 0.02 }, POOLFOG = 1.5;
const SHAFT_VS = "varying vec3 vN; varying vec3 vV; varying float vY; uniform float uH;\nvoid main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vY = position.y/uH; gl_Position = projectionMatrix*mv; }";
const SHAFT_FS = "varying vec3 vN; varying vec3 vV; varying float vY; uniform vec3 uC; uniform float uA; uniform float uLo; uniform float uE; uniform float uTf;\nvoid main(){ float e = pow(abs(dot(normalize(vN), normalize(vV))), uE); float h = smoothstep(0.0, 0.03, vY) * mix(uLo, 1.0, vY) * smoothstep(1.0, 1.0 - uTf, vY); gl_FragColor = vec4(uC, uA*e*h); }";
function lightShaft(T, col) {
  const H = T.y, geo = new THREE.CylinderGeometry(1, 1, 1, 64, 12, true), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) + 0.5, r = SHAFT.bot + (SHAFT.top - SHAFT.bot) * t; p.setXYZ(i, T.x + p.getX(i) * r, 0.01 + (H - 0.01) * t, T.z + p.getZ(i) * r); }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: SHAFT_VS, fragmentShader: SHAFT_FS,
    uniforms: { uC: { value: new THREE.Color(col) }, uA: { value: 0 }, uH: { value: H }, uLo: { value: SHAFT.lo }, uE: { value: SHAFT.edge }, uTf: { value: SHAFT.tf } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
}
const LAMPFOGS = { 1: "길과 같게", 2: "2배", 3: "3배", 4: "4배" };
let LAMPFOG = LAMPFOGS[localStorage.getItem("ashlight_lampfog")] ? +localStorage.getItem("ashlight_lampfog") : 3;
let GLOW = null;
function glowTex() {
  if (GLOW) return GLOW;
  const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d"), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.18, "rgba(255,255,255,0.55)"); gr.addColorStop(0.5, "rgba(255,255,255,0.12)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128); GLOW = new THREE.CanvasTexture(c); return GLOW;
}
const basic = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: o !== undefined, opacity: o === undefined ? 1 : o, depthWrite: o === undefined });
function add(m) { scene.add(m); return m; }
function boxMesh(x0, y0, x1, y1, z0, z1, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1, x1 - x0) / 100, Math.max(1, z1 - z0) / 100, Math.max(1, y1 - y0) / 100), mat);
  m.position.copy(V((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); return add(m);
}
const TEX = {};
function patTex(kind) {
  if (TEX[kind]) return TEX[kind];
  const cv = document.createElement("canvas"); cv.width = cv.height = 256; const x = cv.getContext("2d");
  let seed = kind.length * 977; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const noise = (n, a) => { for (let i = 0; i < n; i++) { const v = rnd() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},${a * rnd()})`; x.fillRect(rnd() * 256, rnd() * 256, 2, 2); } };
  if (kind === "hedge") { x.fillStyle = "#9a9a9a"; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 700; i++) { const c = 90 + rnd() * 140 | 0; x.fillStyle = `rgb(${c},${c},${c})`; x.beginPath(); x.ellipse(rnd() * 256, rnd() * 256, 3 + rnd() * 6, 2 + rnd() * 4, rnd() * 3, 0, 7); x.fill(); } }
  else if (kind === "ground") { x.fillStyle = "#b8b8b8"; x.fillRect(0, 0, 256, 256); noise(2600, 0.22); x.strokeStyle = "rgba(0,0,0,.55)"; x.lineWidth = 3; x.strokeRect(1, 1, 254, 254); }
  else {
    const bw = kind === "low" ? 64 : 128, bh = kind === "low" ? 32 : 64;
    x.fillStyle = "#6e6e6e"; x.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 256 / bh; r++) for (let c = -1; c < 256 / bw + 1; c++) { const ox = c * bw + (r % 2 ? bw / 2 : 0), v = 168 + rnd() * 40 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(ox + 3, r * bh + 3, bw - 6, bh - 6); }
    noise(2200, 0.18);
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return TEX[kind] = t;
}
function worldUV(mesh, tile) {
  const gm = mesh.geometry, pos = gm.attributes.position, nor = gm.attributes.normal, uv = gm.attributes.uv, p = mesh.position;
  for (let i = 0; i < pos.count; i++) {
    const X = pos.getX(i) + p.x, Y = pos.getY(i) + p.y, Z = pos.getZ(i) + p.z, nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    if (ny > 0.5) uv.setXY(i, X / tile, Z / tile); else if (nx > 0.5) uv.setXY(i, Z / tile, Y / (tile / 2)); else uv.setXY(i, X / tile, Y / (tile / 2));
  }
  uv.needsUpdate = true;
}
function texBox(x0, y0, x1, y1, h, col, kind) {
  const m = boxMesh(x0, y0, x1, y1, 0, h, new THREE.MeshLambertMaterial({ color: col, map: patTex(kind), emissive: 0x15171e, emissiveMap: patTex(kind) }));
  worldUV(m, kind === "low" ? 1.2 : kind === "hedge" ? 1.5 : 2.4);
  if (h > 40) boxMesh(x0 - 1, y0 - 1, x1 + 1, y1 + 1, 0, Math.min(18, h * 0.12), lam(0x0c0d12));
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0xc8d0e0, transparent: true, opacity: 0.25 }));
  e.position.copy(m.position); add(e);
  return m;
}
function flat(geo, mat, x, y, z) { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.copy(V(x, y, z || 1)); return add(m); }
function label(text, x, y, z, opt) {
  opt = opt || {};
  const c = document.createElement("canvas"), k = c.getContext("2d"), fs = 44, font = `600 ${fs}px "Malgun Gothic", "Noto Sans KR", sans-serif`;
  k.font = font; const w = Math.ceil(k.measureText(text).width) + 32; c.width = w; c.height = fs + 24;
  k.font = font; k.fillStyle = opt.bg || "rgba(0,0,0,.55)"; k.fillRect(0, 0, w, c.height);
  k.fillStyle = opt.color || "#e9e6dc"; k.textBaseline = "middle"; k.fillText(text, 16, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false }));
  const h = opt.size || 0.3; s.scale.set(h * w / c.height, h, 1); s.position.copy(V(x, y, z || 200)); s.renderOrder = 10; return add(s);
}
// rigged models (the game's child and the v2 shadow creature, glb with a walk); until they load, or if loading fails,
// the old block figures stay. Both face +x in the file, like the blocks.
// extra: Mixamo idle / run moved onto the same child rig in Blender (Tools/blender/retarget_mixamo.py, --arm-out=10 like the
// walk), kept as motion only. nat: ground speed (m/s) at which a clip plays at 1x.
const MODELS = { kid: { url: "models/child_walk.json", h: 1.25, clip: "ArmatureAction", nat: 1.3, plant: true,
                        extra: { idle: "models/child_idle_anim.json", run: "models/child_run_anim.json",
                                 sad: "models/child_idle_sad_anim.json", scared: "models/child_idle_scared_anim.json",
                                 run_slow: "models/child_run_slow_anim.json", run_medium: "models/child_run_medium_anim.json",
                                 run_look: "models/child_run_look_anim.json" },
                        // ground speed (m/s) at which each run clip plays at 1x: the planted foot's backward speed, measured in the
                        // page (median over the stance). "run" is Mixamo Running = "Running With Intention" (#11 in the 11-27 picks).
                        runNat: { run: 2.41, run_slow: 1.66, run_medium: 2.45, run_look: 1.54 } },
                 // the lit girl (12-04): her Tripo mesh, rigged in Tripo studio (Mixamo names, renamed to UE names by
                 // gen/art/girl/rig/mixamo_to_ue.py), with the same Mixamo walk / idle / run retargeted onto it (make_tripo.ps1).
                 // Her file faces +z (turned in place below).
                 girl: { url: "models/girl_walk.glb?v=1204t1", h: 1.18, meshH: true, plant: true, clip: "ArmatureAction", nat: 1.1, turn: Math.PI / 2,
                         extra: { idle: "models/girl_idle_anim.json?v=1204t1", run: "models/girl_run_anim.json?v=1204t1",
                                  jump: "models/girl_jump_anim.json?v=1208k2", wave: "models/girl_wave_anim.json?v=1208j" },
                         // 12-08 jump = Mixamo "Jumping Forward" (in place, a small two-footed hop): 0.55 s crouching, 0.8 s take-off,
                         // 1.3 s the landing dip. Its own lift is small, so the sim arc (gp.h) still lifts her. wave = "Waving" at half speed.
                         runNat: { run: 2.07 }, jumpWin: [0.55, 1.3], clipRate: { wave: 0.5 } },
                 // layers: clips in the same file that move only their own bones (tongue_*, tentacle_*); they loop on top of the
                 // walk all the time, so the tongue and tentacles keep moving while the shadow stands
                 // skirt: the robe below the waist follows a simulated cloth net instead of the leg bones (see SK below)
                 cr: { url: "models/creature_walk.json", h: 2.3, clip: "walk", nat: 1.1, layers: { tongue: "tongue_", tentacle: "tentacle_" }, skirt: true } };
const GLB = {}, CLIPS = {};
for (const k in MODELS) for (const [name, url] of Object.entries(MODELS[k].extra || {}))
  fetch(url).then(r => r.json()).then(a => {
    const tracks = a.tracks.map(t => t.n.endsWith(".quaternion") ? new THREE.QuaternionKeyframeTrack(t.n, t.t, t.v) : new THREE.VectorKeyframeTrack(t.n, t.t, t.v));
    (CLIPS[k] = CLIPS[k] || {})[name] = new THREE.AnimationClip(name, a.duration, tracks);
  }).catch(e => console.warn("clip", url, e));
if (THREE.GLTFLoader && THREE.SkeletonUtils) {
  const ld = new THREE.GLTFLoader();
  // MODELS[k].meshH: size from the skinned mesh's own vertices (y up, as the bones draw it) instead of the scene box;
  // the girl's Tripo file has its mesh node turned a quarter, which the bones undo but the box does not
  const height = (k, gl) => { if (!MODELS[k].meshH) { const b = new THREE.Box3().setFromObject(gl.scene); return b.max.y - b.min.y; }
    let m = null; gl.scene.traverse(o => { if (o.isSkinnedMesh && !m) m = o; }); m.geometry.computeBoundingBox(); return m.geometry.boundingBox.max.y - m.geometry.boundingBox.min.y; };
  for (const k in MODELS) ld.load(MODELS[k].url, gl => { GLB[k] = { gl, s: MODELS[k].h / height(k, gl) }; }, undefined, e => console.warn("model", k, e));
}
// the lit girl (12-03): MODELS.girl on the child's bones in place of kid()'s cylinder; until it loads the cylinder stays.
// kid()'s glowing glass bulb and filament are fitted over the mesh's painted head (measured once, in the rest pose:
// the round part above 82% of her height) and then ride on the head bone.
function dressGirl(grp) {
  const u = grp.userData; if (u.rig || !GLB.girl) return;
  const r = u.rig = rigOf("girl"); if (!r) return;
  r.wrap.rotation.y = MODELS.girl.turn; grp.add(r.wrap); u.body.forEach(o => { o.visible = false; });
  grp.updateMatrixWorld(true);
  let mesh = null; r.obj.traverse(o => { if (o.isSkinnedMesh && !mesh) mesh = o; });
  const p = mesh.geometry.attributes.position, lo = [9, 9, 9], hi = [-9, -9, -9];
  let top = -9; for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
  for (let i = 0; i < p.count; i++) if (p.getY(i) > top * 0.82) { const v = [p.getX(i), p.getY(i), p.getZ(i)]; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } }
  // the bones draw the vertices as if they sat straight in the model's own space (the mesh node's quarter turn is undone)
  const rr = Math.max(hi[0] - lo[0], hi[2] - lo[2]) / 2, c = r.obj.localToWorld(new THREE.Vector3((lo[0] + hi[0]) / 2, hi[1] - rr, (lo[2] + hi[2]) / 2));
  const rw = rr * new THREE.Vector3().setFromMatrixScale(r.obj.matrixWorld).x;
  u.bulb.scale.setScalar(rw * 1.08 / 0.2); u.bulb.position.copy(grp.worldToLocal(c.clone()));
  u.fil.position.copy(u.bulb.position); u.fil.position.y -= rw * 0.15;
  for (const o of [u.bulb, u.fil]) { o.material.fog = false; o.material.needsUpdate = true; r.head.attach(o); }   // her lit bulb reads through the street fog, like a lamp
}
function rigOf(k) {
  const M = GLB[k]; if (!M) return null;
  const obj = THREE.SkeletonUtils.clone(M.gl.scene), wrap = new THREE.Group();
  obj.scale.setScalar(M.s); wrap.add(obj);
  obj.traverse(o => { if (o.isMesh) { o.frustumCulled = false; if (o.material) o.material = o.material.clone(); } });
  if (!M.clips) {   // once per model: the walk without the layer bones, and each layer clip with only its own bones
    const lay = MODELS[k].layers || {}, pre = Object.values(lay), mine = (t, p) => t.name.startsWith(p);
    const walk = M.gl.animations.find(c => c.name === MODELS[k].clip) || M.gl.animations[0];
    M.clips = { walk: pre.length ? new THREE.AnimationClip(walk.name, walk.duration, walk.tracks.filter(t => !pre.some(p => mine(t, p)))) : walk, layers: [] };
    for (const [n, p] of Object.entries(lay)) { const c = M.gl.animations.find(c => c.name === n); if (c) M.clips.layers.push(new THREE.AnimationClip(n, c.duration, c.tracks.filter(t => mine(t, p)))); }
    M.clips.layers.forEach(c => c.tracks.forEach(despike));
  }
  const mixer = new THREE.AnimationMixer(obj);
  const acts = { walk: mixer.clipAction(M.clips.walk) }; acts.walk.play();
  for (const c of M.clips.layers) { const a = mixer.clipAction(c); a.timeScale = 0.8 + Math.random() * 0.4; a.play(); a.time = Math.random() * c.duration; }
  const r = { k, wrap, obj, mixer, act: acts.walk, acts, cur: "walk", head: obj.getObjectByName("head"), last: null };
  if (MODELS[k].skirt) obj.traverse(o => { if (o.isSkinnedMesh && !r.sk) skirtRig(r, M, o); });
  return r;
}
// ── the shadow's robe, cloth-net style: a coarse net (SK.cols around x SK.rows.length down) hangs from the pelvis and
// is simulated (verlet, distance constraints, a soft pull back to the rest shape, the legs as capsules it can't enter,
// the floor). Every robe vertex below the waist is bound once to the net cell it sits in; the vertex shader moves it
// toward its target plus the net's displacement there, blended in from the waist down (SK.top -> SK.full). The target
// is SK.follow of the way from "rigid with the pelvis" to "as the walk animates it", so the walk still shapes the robe
// and the net adds the lag and swing on top. Only vertices that belong to the robe's bones (ROBE) are bound: the hands
// and tentacles that hang below the waist stay on their own bones. Heights are in the model file's units (2.48 tall).
const ROBE = /^(pelvis|spine_01|thigh|calf|foot|ball)/;
// 12-01 thin cloth from the skirt lab (splatkid/skirt_lab): finer net, weak pull, the hem lengthened by trail so it lies
// on the floor and drags (fric), a little gravity and flutter, and a twist limit (deg) so the hem left on the floor
// can't wind round the body on a turn. Old values: cols 16, rows [1.45, 1.15, 0.85, 0.55, 0.28, 0.04],
// pull [1, 0.2, 0.11, 0.07, 0.05, 0.04], reach [0, 0.12, 0.25, 0.38, 0.5, 0.6], damp 0.94, iters 4, follow 0.6, no trail.
const SK = { cols: 24, rows: [1.45, 1.3, 1.15, 1.0, 0.85, 0.7, 0.55, 0.41, 0.28, 0.16, 0.04], top: 1.45, full: 1.15,
             pull: [1, 0.18, 0.06, 0.0465, 0.033, 0.027, 0.021, 0.0179, 0.015, 0.0135, 0.012],
             reach: [0, 0.066, 0.132, 0.2035, 0.275, 0.3465, 0.418, 0.4864, 0.55, 0.605, 0.66],
             damp: 0.925, iters: 8, leg: 0.6, follow: 0.3, trail: 0.26, fric: 0.55, grav: 0.7, flutter: 0.4, twist: 30, on: true };
function skirtBind(M, mesh) {
  if (M.skirt) return M.skirt;
  const g = mesh.geometry, pos = g.attributes.position, n = pos.count, sk = mesh.skeleton, C = SK.cols, R = SK.rows.length, N = C * R;
  const invB = mesh.bindMatrix.clone().invert(), bi = nm => sk.bones.findIndex(b => b.name === nm);
  const boneAt = nm => new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[bi(nm)].clone().invert()).applyMatrix4(invB);
  const c = boneAt("pelvis"), TAU = Math.PI * 2, sI = g.attributes.skinIndex, sW = g.attributes.skinWeight;
  const robe = new Uint8Array(n);   // 1 where the vertex's strongest bone is a robe bone
  for (let v = 0; v < n; v++) { let b = 0, w = -1; for (let q = 0; q < 4; q++) if (sW.array[v * 4 + q] > w) { w = sW.array[v * 4 + q]; b = sI.array[v * 4 + q]; } robe[v] = ROBE.test(sk.bones[b].name) ? 1 : 0; }
  // net rest shape: per row and sector, the robe's outer radius (85th percentile of the vertices near that row)
  const buck = Array.from({ length: N }, () => []);
  for (let v = 0; v < n; v++) {
    if (!robe[v]) continue;
    const x = pos.getX(v) - c.x, y = pos.getY(v), z = pos.getZ(v) - c.z;
    const i = Math.floor(((Math.atan2(z, x) / TAU + 1) % 1) * C) % C;
    SK.rows.forEach((ry, j) => { if (Math.abs(y - ry) < 0.12) buck[j * C + i].push(Math.hypot(x, z)); });
  }
  const rad = buck.map(b => b.length ? b.sort((a, b) => a - b)[Math.floor(b.length * 0.85)] : 0);
  for (let k = 0; k < N; k++) if (!rad[k]) rad[k] = rad[(k + 1) % N] || rad[(k + N - 1) % N] || 0.3;
  const rest = [];
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const a = (i + 0.5) / C * TAU; rest.push(new THREE.Vector3(c.x + rad[j * C + i] * Math.cos(a), SK.rows[j], c.z + rad[j * C + i] * Math.sin(a))); }
  // how far each net point sits from each leg at rest: it may not come closer than that (x SK.leg)
  const legs = ["l", "r"].map(s => [boneAt("thigh_" + s), boneAt("calf_" + s), boneAt("foot_" + s)]);
  const clear = rest.map(p => legs.map(L => Math.min(segDist(p, L[0], L[1]), segDist(p, L[1], L[2])) * SK.leg));
  // per vertex: the 4 net points around it (bilinear in angle and height) and how much it follows the net
  const I = new Float32Array(n * 4), W = new Float32Array(n * 4), A = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    const x = pos.getX(v) - c.x, y = pos.getY(v), z = pos.getZ(v) - c.z;
    A[v] = robe[v] ? THREE.MathUtils.smoothstep(SK.top - y, 0, SK.top - SK.full) : 0;
    if (!A[v]) continue;
    const u = (((Math.atan2(z, x) / TAU + 1) % 1) * C - 0.5 + C) % C, i0 = Math.floor(u), i1 = (i0 + 1) % C, fu = u - i0;
    let j0 = 0; while (j0 < R - 2 && y < SK.rows[j0 + 1]) j0++;
    const fv = THREE.MathUtils.clamp((SK.rows[j0] - y) / (SK.rows[j0] - SK.rows[j0 + 1]), 0, 1), j1 = j0 + 1;
    I.set([j0 * C + i0, j0 * C + i1, j1 * C + i0, j1 * C + i1], v * 4);
    W.set([(1 - fu) * (1 - fv), fu * (1 - fv), (1 - fu) * fv, fu * fv], v * 4);
  }
  g.setAttribute("skI", new THREE.BufferAttribute(I, 4)); g.setAttribute("skW", new THREE.BufferAttribute(W, 4)); g.setAttribute("skA", new THREE.BufferAttribute(A, 1));
  const links = [];   // ring neighbours and the one below
  for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) { const k = j * C + i; links.push([k, j * C + (i + 1) % C]); if (j < R - 1) links.push([k, k + C]); }
  // each net point is animated like the robe vertex nearest to it (its 4 bones and weights)
  const skin = rest.map(p => { let best = -1, bd = 1e9; for (let v = 0; v < n; v++) if (robe[v]) { const d = (pos.getX(v) - p.x) ** 2 + (pos.getY(v) - p.y) ** 2 + (pos.getZ(v) - p.z) ** 2; if (d < bd) { bd = d; best = v; } }
    const e = [0, 1, 2, 3].map(q => [sI.array[best * 4 + q], sW.array[best * 4 + q]]).filter(e => e[1] > 0), t = e.reduce((t, x) => t + x[1], 0);
    return e.map(([b, w]) => [b, w / t]); });   // weights may be stored as normalized integers
  return M.skirt = { N, C, rest, clear, links, skin, pel: bi("pelvis"), legs: ["l", "r"].map(s => ["thigh_", "calf_", "foot_"].map(b => sk.bones[bi(b + s)].name)) };
}
function segDist(p, a, b) { const ab = b.clone().sub(a), t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1); return p.distanceTo(a.clone().addScaledVector(ab, t)); }
function skirtRig(r, M, mesh) {
  const B = skirtBind(M, mesh), N = B.N;
  const U = { uSkTp: { value: new THREE.Matrix4() }, uSkD: { value: Array.from({ length: N }, () => new THREE.Vector3()) }, uSkOn: { value: 1 }, uDie: { value: 0 } };
  mesh.material.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 skI; attribute vec4 skW; attribute float skA; uniform mat4 uSkTp; uniform vec3 uSkD[${N}]; uniform float uSkOn; varying vec3 vDieP;`)
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>
        vDieP = position;
        if (skA > 0.0) { vec3 sd = uSkD[int(skI.x + 0.5)] * skW.x + uSkD[int(skI.y + 0.5)] * skW.y + uSkD[int(skI.z + 0.5)] * skW.z + uSkD[int(skI.w + 0.5)] * skW.w;
          transformed = mix(transformed, (uSkTp * vec4(position, 1.0)).xyz, skA * uSkOn) + sd * skA; }`);
    // death (uDie 0 -> 1): burns away from the head down in small noisy cells, with an ember rim at the burning edge
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uDie; varying vec3 vDieP;
        float dieKey() { float h = fract(sin(dot(floor(vDieP * 32.0), vec3(12.9898, 78.233, 45.164))) * 43758.5453); return 0.5 * h + 0.5 * (1.0 - vDieP.y / 2.5); }`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        float dk = dieKey() - uDie * 1.1; if (uDie > 0.0 && dk < 0.0) discard;`)
      .replace("#include <dithering_fragment>", `#include <dithering_fragment>
        if (uDie > 0.0) gl_FragColor.rgb += vec3(1.0, 0.42, 0.12) * 2.2 * smoothstep(0.07, 0.0, dk);`);
  };
  mesh.material.customProgramCacheKey = () => "skirt" + N;
  const bone = nm => mesh.skeleton.bones.find(b => b.name === nm);
  r.sk = { mesh, U, B, P: B.rest.map(() => new THREE.Vector3()), Q: B.rest.map(() => new THREE.Vector3()), A: B.rest.map(() => new THREE.Vector3()),
           E: B.rest.map(() => new THREE.Vector3()), RC: SK.rows.map(() => [0, 0]), t: 0, pel: null,
           legs: B.legs.map(L => L.map(bone)), T: new THREE.Matrix4(), inv: new THREE.Matrix4(), m3: new THREE.Matrix3(), acc: 0, reset: true };
}
const SKV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function skirtStep(r, dt, groundY) {
  const s = r.sk; if (!s) return;
  const { mesh, B, P, Q, A } = s, C = B.C, sk = mesh.skeleton;
  s.T.multiplyMatrices(sk.bones[B.pel].matrixWorld, sk.boneInverses[B.pel]).multiply(mesh.bindMatrix);   // bind pose -> world, rigid with the pelvis
  for (let k = 0; k < B.N; k++) A[k].copy(B.rest[k]).applyMatrix4(s.T);
  const sc = A[0].distanceTo(A[1]) / B.rest[0].distanceTo(B.rest[1]);   // model units -> metres
  const bm = {}, bmOf = b => bm[b] || (bm[b] = new THREE.Matrix4().multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]).multiply(mesh.bindMatrix));
  for (let k = 0; k < B.N; k++) {   // target: SK.follow of the way from pelvis-rigid to animated
    const an = SKV[0].set(0, 0, 0); for (const [b, w] of B.skin[k]) an.addScaledVector(SKV[1].copy(B.rest[k]).applyMatrix4(bmOf(b)), w);
    A[k].lerp(an, SK.follow);
  }
  // the lower rows stretched by SK.trail (down and a little outward) so the hem is longer than the legs and lies on the
  // floor; the net chases E, the shader still gets P - A, so the mesh's hem is pulled out along with the net
  const E = s.E, R = SK.rows.length, RC = s.RC;
  let cx = 0, cz = 0; for (let i = 0; i < C; i++) { cx += A[i].x; cz += A[i].z; } cx /= C; cz /= C;
  for (let k = 0; k < B.N; k++) {
    const h = SK.rows[Math.floor(k / C)], t = THREE.MathUtils.clamp((0.55 - h) / 0.51, 0, 1), e = SK.trail * t * t;
    E[k].copy(A[k]); if (!e) continue;
    const rx = A[k].x - cx, rz = A[k].z - cz, rl = Math.hypot(rx, rz) || 1;
    E[k].x += rx / rl * e * 0.5; E[k].z += rz / rl * e * 0.5; E[k].y -= e;
  }
  for (let j = 0; j < R; j++) { let x = 0, z = 0; for (let i = 0; i < C; i++) { x += E[j * C + i].x; z += E[j * C + i].z; } RC[j][0] = x / C; RC[j][1] = z / C; }
  if (s.reset || P[C].distanceTo(E[C]) > 2) { for (let k = 0; k < B.N; k++) { P[k].copy(E[k]); Q[k].copy(E[k]); } s.reset = false; s.acc = 0; s.pel = null; }
  // ground speed for the flutter, from the pelvis
  const pel = sk.bones[B.pel].getWorldPosition(SKV[0]), spd = s.pel && dt > 0 ? Math.min(4, Math.hypot(pel.x - s.pel.x, pel.z - s.pel.z) / dt) : 0;
  s.pel = s.pel || new THREE.Vector3(); s.pel.copy(pel);
  const floorY = groundY + 0.01, G = 9.8 * SK.grav / 3600, FL = SK.flutter * (0.25 + spd) * 4 / 3600, TW = SK.twist >= 180 ? 0 : SK.twist * Math.PI / 180;
  const legs = s.legs.map(L => L.map(b => b.getWorldPosition(new THREE.Vector3())));
  s.acc = Math.min(s.acc + dt, 4 / 60);
  // 12-14: the targets (E) and the legs hold still within a frame, so what the solver needs of them is worked out once
  // here instead of in every iteration, and the inner loops run on plain numbers (same result, no garbage)
  const nl = B.links.length, EL = s.EL || (s.EL = new Float64Array(nl)), ES = s.ES || (s.ES = new Float64Array(B.N * 4)), SG = [];
  const TT = TW && TW < Math.PI / 2 ? Math.tan(TW) : -1;
  if (s.acc >= 1 / 60) {
    for (let i = 0; i < nl; i++) EL[i] = E[B.links[i][0]].distanceTo(E[B.links[i][1]]);
    for (const L of legs) for (let s2 = 0; s2 < 2; s2++) { const a = L[s2], b = L[s2 + 1], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z; SG.push([a.x, a.y, a.z, x, y, z, x * x + y * y + z * z]); }
    for (let k = C; k < B.N; k++) for (let q = 0; q < 4; q++) {
      const S = SG[q], x = E[k].x - S[0], y = E[k].y - S[1], z = E[k].z - S[2], t = Math.max(0, Math.min(1, (x * S[3] + y * S[4] + z * S[5]) / S[6]));
      ES[k * 4 + q] = Math.hypot(x - S[3] * t, y - S[4] * t, z - S[5] * t);
    }
  }
  while (s.acc >= 1 / 60) {
    s.acc -= 1 / 60; s.t += 1 / 60;
    for (let k = 0; k < B.N; k++) {
      const j = Math.floor(k / C);
      if (!j) { P[k].copy(E[k]); Q[k].copy(E[k]); continue; }
      const onFloor = P[k].y <= floorY + 0.002;
      const v = SKV[3].subVectors(P[k], Q[k]).multiplyScalar(SK.damp); Q[k].copy(P[k]); P[k].add(v);
      P[k].y -= G;
      if (FL) { const a = s.t * 2.3 + k * 0.71, b = s.t * 3.7 + k * 1.37; P[k].x += FL * Math.sin(a) * Math.sin(b * 0.5); P[k].z += FL * Math.sin(b) * Math.cos(a * 0.7); P[k].y += FL * 0.4 * Math.sin(a + b); }
      P[k].lerp(E[k], SK.pull[j] * (onFloor ? 1 - SK.fric : 1));
    }
    for (let it = 0; it < SK.iters; it++) {
      for (let i = 0; i < nl; i++) {
        const a = B.links[i][0], b = B.links[i][1], wa = a >= C ? 1 : 0, wb = b >= C ? 1 : 0; if (!wa && !wb) continue;
        const A0 = P[a], B0 = P[b], x = B0.x - A0.x, y = B0.y - A0.y, z = B0.z - A0.z, L = Math.sqrt(x * x + y * y + z * z) || 1e-6, f = (L - EL[i]) / L / (wa + wb);
        if (wa) { A0.x += x * f; A0.y += y * f; A0.z += z * f; } if (wb) { B0.x -= x * f; B0.y -= y * f; B0.z -= z * f; }
      }
      for (let k = C; k < B.N; k++) {
        const j = Math.floor(k / C), p = P[k], e = E[k];
        for (let q = 0; q < 4; q++) {
          const cl = B.clear[k][q >> 1] * sc; if (cl > 0.6) continue;
          const S = SG[q], ax = p.x - S[0], ay = p.y - S[1], az = p.z - S[2], t = Math.max(0, Math.min(1, (ax * S[3] + ay * S[4] + az * S[5]) / S[6]));
          const x = ax - S[3] * t, y = ay - S[4] * t, z = az - S[5] * t, dl = Math.sqrt(x * x + y * y + z * z), cl2 = Math.min(cl, ES[k * 4 + q]);   // never push past the target itself
          if (dl < cl2 && dl > 1e-5) { const m = cl2 / dl - 1; p.x += x * m; p.y += y * m; p.z += z * m; }
        }
        if (TW) {   // twist limit: angle round the body's axis between the point and its target, clamped to +-TW (radius kept)
          const ox = RC[j][0], oz = RC[j][1], px = p.x - ox, pz = p.z - oz, ex = e.x - ox, ez = e.z - oz, dot = px * ex + pz * ez;
          if (!(dot > 0 && Math.abs(pz * ex - px * ez) <= TT * dot)) {   // within the limit (nearly always): no need for the angle itself
            let d = Math.atan2(pz, px) - Math.atan2(ez, ex); d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
            if (Math.abs(d) > TW) { const q = -(d - Math.sign(d) * TW), cq = Math.cos(q), sq = Math.sin(q); p.x = ox + px * cq - pz * sq; p.z = oz + px * sq + pz * cq; }
          }
        }
        const off = SKV[3].subVectors(P[k], E[k]), lim = SK.reach[j] * sc; if (off.length() > lim) P[k].copy(E[k]).addScaledVector(off.normalize(), lim);
        const fl = SK.trail > 0 ? floorY : Math.min(floorY, E[k].y); if (P[k].y < fl) P[k].y = fl;   // without trail the walk itself dips the hem below the floor
      }
    }
    // floor friction: points lying on the floor lose their sliding speed, so the hem drags behind
    if (SK.fric) for (let k = C; k < B.N; k++) if (P[k].y <= floorY + 0.002) { Q[k].x += (P[k].x - Q[k].x) * SK.fric; Q[k].z += (P[k].z - Q[k].z) * SK.fric; Q[k].y = P[k].y; }
  }
  // to the shader, in the mesh's own space: the pelvis-rigid transform and each net point's displacement
  s.inv.copy(mesh.matrixWorld).invert(); s.m3.setFromMatrix4(s.inv);
  s.U.uSkTp.value.multiplyMatrices(s.inv, s.T);
  // the shader moves each robe vertex (1 - follow) of the way to pelvis-rigid; the net point's own target sits the same
  // share of the way, so the displacement sent is the net point minus that target
  for (let k = 0; k < B.N; k++) s.U.uSkD.value[k].subVectors(P[k], A[k]).applyMatrix3(s.m3).multiplyScalar(SK.on ? 1 : 0);
  s.U.uSkOn.value = SK.on ? 1 - SK.follow : 0;
}
// the clip follows ground speed: idle when standing (or the walk's first frame if there is no idle), run when running,
// walk otherwise; each plays faster or slower so the feet roughly keep up with the ground. Switching cross-fades.
// mood: which standing clip to use ("sad", "scared"); falls back to the plain idle when that clip is missing.
// running: false, or which run clip to use ("run", "run_look", ...); falls back to "run", then the walk.
const RUNS = { run_slow: "2 Slow", run_medium: "5 Medium", run: "11 Intention(이전과 같은 동작)" };
let RUN = RUNS[localStorage.getItem("ashlight_run")] ? localStorage.getItem("ashlight_run") : "run_medium";
// run playback as a share of the foot-matched rate: below 1 the cadence calms down and the feet slide a little
const RUNRATES = { 1: "맞춤", 0.8: "80%", 0.65: "65%", 0.5: "50%" };
let RUNRATE = RUNRATES[localStorage.getItem("ashlight_runrate")] ? +localStorage.getItem("ashlight_runrate") : 0.65;
// the glowing eyes sit in the two dark slits at the sides of the pale face (model-file coordinates, found from the
// texture), parented to the head bone so they follow every turn and nod of the head
const EYES_AT = [[0.415, 2.247, -0.083], [0.445, 2.242, 0.023]];
function attachEyes(o) {
  const r = o.rig, mesh = r.sk && r.sk.mesh; if (!mesh || !r.head) return;
  const hi = mesh.skeleton.bones.indexOf(r.head); if (hi < 0) return;
  const m = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[hi], mesh.bindMatrix);   // bind pose -> head bone space
  r.obj.updateMatrixWorld(true); const ws = r.head.getWorldScale(new THREE.Vector3()).x;
  o.eyes.forEach((e, k) => { r.head.add(e); e.position.copy(new THREE.Vector3(...EYES_AT[k]).applyMatrix4(m)); e.scale.setScalar(0.45 / ws); });   // 2.25 cm radius
  o.eyeOn = true;
}
// a lone bad key in a baked layer (e.g. tentacle_c_01 key 27: 20 deg out and back while its neighbours are 3 deg apart)
// pops once a loop; put such a key back halfway between its neighbours
function despike(t) {
  if (!t.name.endsWith(".quaternion")) return;
  const v = t.values, n = t.times.length, a = new THREE.Quaternion(), b = new THREE.Quaternion(), m = new THREE.Quaternion();
  const ang = (i, j) => 2 * Math.acos(Math.min(1, Math.abs(v[i * 4] * v[j * 4] + v[i * 4 + 1] * v[j * 4 + 1] + v[i * 4 + 2] * v[j * 4 + 2] + v[i * 4 + 3] * v[j * 4 + 3])));
  for (let i = 1; i < n - 1; i++) {
    if (ang(i - 1, i) > 0.14 && ang(i, i + 1) > 0.14 && ang(i - 1, i + 1) < 0.5 * Math.min(ang(i - 1, i), ang(i, i + 1))) {
      a.fromArray(v, (i - 1) * 4); b.fromArray(v, (i + 1) * 4); m.copy(a).slerp(b, 0.5).toArray(v, i * 4);
    }
  }
}
// looking around: the neck and head turn about the vertical, a share each. Searching: quick glances side to side;
// standing on patrol: slower looks with pauses; walking: an occasional glance; chasing or stunned: straight ahead.
// [max angle rad, min hold s, max hold s, spring rate, max turn speed rad/s]
const LOOK = { search: [0.9, 1.1, 1.6, 2.4, 1.2], stand: [0.7, 1.6, 2.4, 1.8, 0.85], walk: [0.42, 1.8, 2.6, 1.8, 0.7] }, LOOKQ = [new THREE.Quaternion(), new THREE.Quaternion()], UPV = new THREE.Vector3(0, 1, 0);
// 12-10 n: the spine / neck / head / arm bones the look and the fx bend turn on top of the clip. Where the clip doesn't
// rewrite a bone, it still holds last frame's final pose: put back the pose from before the turns (poseBase, right after
// the clip), or the turns pile up frame on frame (the waist / head spun after a flash hit). poseFin keeps the final pose.
function poseBones(r) {
  if (!r.pz) { const f = r.wrap && r.wrap.userData.fxc, R = f && f.R, set = new Set();
    if (R) for (const e of [...R.spine, ...R.head, ...R.arms]) set.add(e.b);
    for (const n of ["neck_01", "neck_02", "head"]) { const b = r.obj.getObjectByName(n); if (b) set.add(b); }
    r.pz = { bones: [...set], base: [], fin: null }; r.pz.base = r.pz.bones.map(b => b.quaternion.clone()); }
  return r.pz;
}
function poseBase(r) {
  const P = poseBones(r);
  P.bones.forEach((b, i) => { if (P.fin && b.quaternion.equals(P.fin[i])) b.quaternion.copy(P.base[i]); else P.base[i].copy(b.quaternion); });
}
function poseFin(r) { const P = poseBones(r); P.fin = P.bones.map((b, i) => (P.fin && P.fin[i] || new THREE.Quaternion()).copy(b.quaternion)); }
function lookAround(r, dt, mode) {
  if (!r.look) r.look = { a: 0, tgt: 0, hold: 0.5, bones: ["neck_01", "neck_02", "head"].map(n => r.obj.getObjectByName(n)).filter(Boolean), w: [0.25, 0.3, 0.45] };
  const L = r.look, kind = mode === "chase" || mode === "stun" ? null : mode === "search" ? "search" : r.act.timeScale > 0 ? "walk" : "stand", K = LOOK[kind || "stand"];
  if (!kind) { L.tgt = 0; L.hold = 0.3; L.q = null; }
  else if ((L.hold -= dt) <= 0) {
    // one look-around is a set: one side, the other side, back to the front, then a rest with no turning at all
    // (just the idle) before the next set. Searching rests briefly.
    if (!L.q || !L.q.length) {
      // each glance holds for the turn itself (distance over the speed cap, plus easing) and then a dwell
      const s = Math.random() < 0.5 ? -1 : 1, amp = () => K[0] * (0.75 + 0.25 * Math.random()), a1 = s * amp(), a2 = -s * amp();
      const glance = d => Math.abs(d) / K[4] + 0.5 + K[1] * 0.5 + Math.random() * (K[2] - K[1]) * 0.5;
      const rest = kind === "search" ? 1.2 + Math.random() * 0.8 : kind === "walk" ? 4 + Math.random() * 3 : 3.5 + Math.random() * 2.5;
      L.q = [[a1, glance(a1 - L.a)], [a2, glance(a2 - a1)], [0, Math.abs(a2) / K[4] + 0.5 + rest]];
    }
    [L.tgt, L.hold] = L.q.shift();
  }
  // critically damped spring with a speed cap: eases out and in instead of snapping toward the target
  const k = K[3], h = Math.min(dt, 0.05); if (!isFinite(L.v)) L.v = 0; if (!isFinite(L.a)) L.a = 0; L.v +=((L.tgt - L.a) * k * k - 2 * k * L.v) * h;
  L.v = Math.max(-K[4], Math.min(K[4], L.v)); L.a = Math.max(-0.9, Math.min(0.9, L.a + L.v * h));   // 12-10 n: hard cap, it only ever looks around
  if (!L.d) { L.d = L.bones.map(() => null); L.res = L.bones.map(() => new THREE.Quaternion()); L.base = L.bones.map(b => b.quaternion.clone()); }
  L.bones.forEach((b, i) => {
    // 12-10 n: the clip may not rewrite these bones. Then the bone still holds last frame's final pose (lookEnd, after the
    // fx bend too): go back to the pose it had before any of it. Taking only our own turn back off failed as soon as the fx
    // wrote the bone after us: the turn stayed on and piled up every frame (the head spun).
    if (L.fin && b.quaternion.equals(L.fin[i])) b.quaternion.copy(L.base[i]); else L.base[i].copy(b.quaternion);
    if (Math.abs(b.quaternion.length() - 1) > 0.02) b.quaternion.normalize();
    L.d[i] = null;
    if (Math.abs(L.a) < 1e-3) return;
    // world-up rotation turned into the bone's own frame: parent^-1 * R * parent
    // 12-10 n: normalized: under the body's non-uniform scale the world quaternion isn't unit, so taking the turn back off
    // shrank the bone's quaternion a little every frame until it was ~0 (the head spun)
    b.parent.getWorldQuaternion(LOOKQ[1]).normalize(); LOOKQ[0].setFromAxisAngle(UPV, L.a * L.w[i]);
    L.d[i] = LOOKQ[1].clone().invert().multiply(LOOKQ[0]).multiply(LOOKQ[1]);
    b.quaternion.premultiply(L.d[i]); L.res[i].copy(b.quaternion);
  });
}
// death: when a creature turns "gone" on screen it stops, its eyes flare and go out, the body burns away from the head
// down (shader, uDie) and ash with a few embers lifts off where it burns. DIE.burn s to burn, gone after DIE.dur s.
const DIE = { burn: 1.4, dur: 3.4, n: 900 };
function dieStep(o, dt, sc) {
  const d = o.die, r = o.rig, mesh = r && r.sk && r.sk.mesh; if (!mesh) return;
  if (d.fx) { d.t += dt; if (d.cast === undefined) d.cast = mesh.castShadow; mesh.castShadow = d.cast && d.t < 1.0; return; }   // fx_creature breaks it up instead
  if (!d.ash && d.t < DIE.dur) d.ash = ashBurst(mesh, sc);
  d.t += dt; r.sk.U.uDie.value = Math.min(1, 0.02 + d.t / DIE.burn);
  if (d.cast === undefined) d.cast = mesh.castShadow;
  mesh.castShadow = d.cast && r.sk.U.uDie.value < 0.5;   // the shadow pass doesn't burn: drop it once half the body is gone
  if (d.ash) { d.ash.material.uniforms.uT.value = d.t; d.ash.material.uniforms.uPx.value = renderer.domElement.height / 2;
    if (d.t > DIE.dur) { sc.remove(d.ash); d.ash.geometry.dispose(); d.ash.material.dispose(); d.ash = null; } }
}
// fx_creature.js (FXC): hooked onto each shadow's rig in place (its robe shader runs first), the game keeps the position
function fxAttach(o) {
  if (!window.FXC || o.fx) return;
  if (!O.fxOn) { FXC.init(scene); O.fxOn = true; }
  FXC.attach(o.rig.wrap, { inPlace: true, move: false, manual: true }); o.fx = true;
}
function fxShot(o, p, kill) {   // the light comes from the kid's lamp: aim at the chest, the hit lands on the near side
  const f = o.rig.wrap.userData.fxc, eye = V(p.x, p.y, 0), top = o.grp.position.clone(); eye.y += 1.0; top.y += f.H * 0.55;
  const D = top.clone().sub(eye).normalize(), P = top.clone().addScaledVector(D, -0.22);
  if (kill) FXC.die(o.rig.wrap, P, D); else FXC.hit(o.rig.wrap, P, D);
}
function ashBurst(mesh, sc) {
  const n = DIE.n, pos = mesh.geometry.attributes.position, P = new Float32Array(n * 3), Vl = new Float32Array(n * 3), T = new Float32Array(n * 2), Cl = new Float32Array(n * 3), v = new THREE.Vector3();
  mesh.updateMatrixWorld(true);
  for (let i = 0; i < n; i++) {
    const vi = Math.floor(Math.random() * pos.count);
    if (mesh.boneTransform) mesh.boneTransform(vi, v); else v.fromBufferAttribute(pos, vi);
    const y = pos.getY(vi); v.applyMatrix4(mesh.matrixWorld); P.set([v.x, v.y, v.z], i * 3);
    const key = 0.5 * Math.random() + 0.5 * (1 - y / 2.5);   // the same order the shader burns in
    T.set([Math.max(0, key / 1.1) * DIE.burn, 1.0 + Math.random() * 1.2], i * 2);
    const a = Math.random() * Math.PI * 2, out = 0.15 + Math.random() * 0.35;
    Vl.set([Math.cos(a) * out, 0.35 + Math.random() * 0.9, Math.sin(a) * out], i * 3);
    const ember = Math.random() < 0.22, g = 0.08 + Math.random() * 0.12;
    Cl.set(ember ? [1.0, 0.35 + Math.random() * 0.25, 0.08] : [g, g * 0.95, g * 0.9], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(P, 3)); geo.setAttribute("vel", new THREE.BufferAttribute(Vl, 3));
  geo.setAttribute("tl", new THREE.BufferAttribute(T, 2)); geo.setAttribute("col", new THREE.BufferAttribute(Cl, 3));
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uPx: { value: 400 } },
    vertexShader: `attribute vec3 vel; attribute vec2 tl; attribute vec3 col; uniform float uT; uniform float uPx; varying float vA; varying vec3 vC;
      void main() { float a = uT - tl.x, k = a / tl.y; vA = (a < 0.0 || k > 1.0) ? 0.0 : (1.0 - k) * smoothstep(0.0, 0.1, a); vC = col;
        vec3 p = position + vel * max(a, 0.0) + vec3(0.25 * sin(a * 3.0 + position.x * 9.0), 0.2 * a * a, 0.25 * cos(a * 2.6 + position.z * 9.0)) * max(a, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = 0.045 * uPx * projectionMatrix[1][1] / -mv.z; }`,
    fragmentShader: `varying float vA; varying vec3 vC; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5 || vA <= 0.0) discard; gl_FragColor = vec4(vC, vA * (1.0 - 2.0 * d)); }` });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; sc.add(pts); return pts;
}
function stepRig(r, grp, dt, running, mood) {
  // 12-10 ground speed smoothed (~0.1 s): the sim's step and the frame's wall-clock dt drift apart frame to frame, so the
  // raw speed jitters and the clip choice / play rate with it. A frame with no position to compare keeps the last value.
  const p = grp.position, raw = r.last ? Math.hypot(p.x - r.last.x, p.z - r.last.z) / Math.max(dt, 1e-3) : null;
  r.sp = r.sp == null ? (raw || 0) : raw == null ? r.sp : r.sp + (raw - r.sp) * Math.min(1, dt * 10);
  const sp = r.sp; r.last = { x: p.x, z: p.z };
  const M = MODELS[r.k], cl = CLIPS[r.k] || {};
  for (const n in cl) if (!r.acts[n]) r.acts[n] = r.mixer.clipAction(cl[n]);
  const stand = mood && r.acts[mood] ? mood : r.acts.idle ? "idle" : "walk";
  const runN = !running ? null : r.acts[running] ? running : r.acts.run ? "run" : null;
  const isRun = n => n.startsWith("run");
  const want = sp < 0.15 ? stand : runN || "walk";
  const loco = n => n === "walk" || isRun(n);
  blendRig(r, want, loco(want) && loco(r.cur) ? 0.25 : 0.4, dt);
  const a = r.acts[r.cur], moving = loco(r.cur);
  // every clip still blending in or out keeps its own rate: a walk fading out still steps at the walk's speed
  for (const n in r.acts) {
    const b = r.acts[n]; if (!r.w || !r.w[n]) continue;
    if (n === "walk" && sp < 0.15 && r.cur === "walk") { b.time = 0; b.timeScale = 0; }
    else b.timeScale = !loco(n) ? ((M.clipRate || {})[n] || 1) : isRun(n) ? Math.min(2.2, sp / ((M.runNat || {})[n] || 3.2)) * (r.k === "kid" ? RUNRATE : 1) : Math.min(2.2, sp / M.nat);
  }
  r.mixer.update(dt);
  if (M.plant) plantRig(r, grp, dt, !moving);
  if (r.k === "kid") feet(r, grp, dt, moving && a.timeScale > 0, isRun(r.cur));
}
// 12-10 clip blending by weights (replaces crossFadeTo). r.w[name] is each clip's weight; they always sum to 1 and
// ease toward the wanted clip over about `dur` seconds. A change of mind mid-blend carries on from the weights as they
// are (crossFadeTo + reset() snapped the incoming clip to full weight: the odd pose that popped). A clip comes in from
// its start only when it had faded out completely; walk <-> run instead come in at the same point of the stride
// (footPhase: where the left foot is planted), so the legs don't cross during the blend.
function blendRig(r, want, dur, dt) {
  if (!r.w) { r.w = {}; for (const n in r.acts) { r.w[n] = n === r.cur ? 1 : 0; r.acts[n].stopFading(); } }
  if (want !== r.cur) {
    const a = r.acts[want], from = r.acts[r.cur];
    if (!(r.w[want] > 0.02)) {
      a.reset(); a.play();
      const loco = n => n === "walk" || n.startsWith("run");
      if (loco(want) && loco(r.cur) && from.timeScale > 0) {
        const fd = from.getClip().duration, td = a.getClip().duration, u = from.time / fd - footPhase(r.k, r.cur) + footPhase(r.k, want);
        a.time = ((u % 1) + 1) % 1 * td;
      }
    }
    r.cur = want;
  }
  const k = 1 - Math.exp(-3 * dt / Math.max(dur, 1e-3));   // ~95% there after dur
  for (const n in r.acts) {
    const w = r.w[n] = n === r.cur ? (r.w[n] || 0) + (1 - (r.w[n] || 0)) * k : (r.w[n] || 0) * (1 - k), a = r.acts[n];
    if (n !== r.cur && w < 0.002) { r.w[n] = 0; if (a.isRunning()) a.stop(); continue; }
    if (!a.isRunning()) a.play();
    a.setEffectiveWeight(w);
  }
}
// normalized time (0..1) in a looping clip where the left foot is lowest relative to the right: sampled once per clip
// on a hidden copy of the model
function footPhase(k, name) {
  const M = GLB[k], clip = name === "walk" ? M.clips.walk : (CLIPS[k] || {})[name]; if (!clip) return 0;
  M.fp = M.fp || {}; if (M.fp[name] != null) return M.fp[name];
  if (!M.fpRig) { const o = THREE.SkeletonUtils.clone(M.gl.scene); M.fpRig = { o, mx: new THREE.AnimationMixer(o), l: o.getObjectByName("foot_l"), r: o.getObjectByName("foot_r") }; }
  const F = M.fpRig; if (!F.l || !F.r) return M.fp[name] = 0;
  F.mx.stopAllAction(); const act = F.mx.clipAction(clip); act.play();
  const vl = new THREE.Vector3(), vr = new THREE.Vector3(); let best = 0, bv = Infinity;
  for (let i = 0; i < 48; i++) { F.mx.setTime(i / 48 * clip.duration); F.o.updateMatrixWorld(true);
    const d = F.l.getWorldPosition(vl).y - F.r.getWorldPosition(vr).y; if (d < bv) { bv = d; best = i / 48; } }
  act.stop(); return M.fp[name] = best;
}
// 12-09 turning on the spot: the head turns first; past TURN.start the body follows at TURN.speed while both feet stay
// planted (two-bone IK on thigh / calf, the foot keeps its planted heading), and a foot that ends up too twisted or too
// far from where the stance wants it steps over in a short lifted arc, one foot at a time. Moving or jumping: the body
// follows the sim's facing straight away and the feet are free. grp.rotation.y comes in as the sim's facing and goes
// out as the shown body yaw (r.yaw). Lengths in metres, angles in radians.
const TURN = { head: 1.0, start: 0.6, done: 0.04, speed: 3.2, stepTwist: 0.45, stepDist: 0.12, settle: 0.35, stepT: 0.3, lift: 0.06 };
const IKV = [0, 1, 2, 3, 4].map(() => new THREE.Vector3()), IKQ = [0, 1, 2, 3].map(() => new THREE.Quaternion());
function rotW(b, dq) {   // turn a bone by a world-space rotation
  b.parent.getWorldQuaternion(IKQ[0]); b.getWorldQuaternion(IKQ[1]);
  b.quaternion.copy(IKQ[0].invert().multiply(dq).multiply(IKQ[1])); b.updateMatrixWorld(true);
}
function legIK(g, T, fq) {   // thigh / calf / foot reach T (world); the foot ends with world rotation fq
  const A = g.th.getWorldPosition(IKV[0]), B = g.ca.getWorldPosition(IKV[1]), C = g.ft.getWorldPosition(IKV[2]);
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C), d = THREE.MathUtils.clamp(T.distanceTo(A), Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.999);
  const ba = IKV[3].copy(A).sub(B), bc = IKV[4].copy(C).sub(B), cur = ba.angleTo(bc);
  const want = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  const n = bc.clone().cross(ba); if (n.lengthSq() > 1e-10) rotW(g.ca, IKQ[2].setFromAxisAngle(n.normalize(), cur - want));
  g.ft.getWorldPosition(C);
  rotW(g.th, IKQ[2].setFromUnitVectors(C.sub(A).normalize(), T.clone().sub(A).normalize()));
  g.ft.parent.getWorldQuaternion(IKQ[3]); g.ft.quaternion.copy(IKQ[3].invert().multiply(fq)); g.ft.updateMatrixWorld(true);
}
const PLANT_OUT = 0.15;
function plantRig(r, grp, dt, standing) {
  const tgt = grp.rotation.y;
  if (r.yaw === undefined || !standing) {
    r.yaw = r.yaw === undefined ? tgt : r.yaw + L.angDiff(tgt, r.yaw) * Math.min(1, dt * 14); r.turning = false;
  } else {
    const e = L.angDiff(tgt, r.yaw);
    if (!r.turning && Math.abs(e) > TURN.start) r.turning = true;
    if (r.turning) { r.yaw += Math.sign(e) * Math.min(Math.abs(e), TURN.speed * dt); if (Math.abs(L.angDiff(tgt, r.yaw)) < TURN.done) r.turning = false; }
  }
  grp.rotation.y = r.yaw; grp.updateMatrixWorld(true);
  // head: whatever the body has not turned yet, up to TURN.head, shared down the neck
  if (!r.hd) { const bs = ["neck_01", "neck_02", "head"].map(n => r.obj.getObjectByName(n)).filter(Boolean), w = [0.25, 0.3, 0.45].slice(3 - bs.length), sw = w.reduce((a, b) => a + b, 0);
    r.hd = { a: 0, bs, w: w.map(x => x / sw), d: bs.map(() => null), res: bs.map(() => new THREE.Quaternion()) }; }
  const H = r.hd, hw = standing ? THREE.MathUtils.clamp(L.angDiff(tgt, r.yaw), -TURN.head, TURN.head) : 0;
  H.a += (hw - H.a) * Math.min(1, dt * 7);
  H.bs.forEach((b, i) => {
    if (H.d[i] && b.quaternion.equals(H.res[i])) b.quaternion.premultiply(H.d[i].invert());   // a bone the clip doesn't key
    H.d[i] = null; if (Math.abs(H.a) < 1e-3) return;
    b.parent.getWorldQuaternion(IKQ[1]); IKQ[0].setFromAxisAngle(UPV, H.a * H.w[i]);
    H.d[i] = IKQ[1].clone().invert().multiply(IKQ[0]).multiply(IKQ[1]); b.quaternion.premultiply(H.d[i]); H.res[i].copy(b.quaternion);
  });
  r.obj.updateMatrixWorld(true);
  // 12-10 the planted feet let go over PLANT_OUT s once the kid sets off, instead of snapping to the clip pose
  r.pw = standing ? 1 : Math.max(0, (r.pw || 0) - dt / PLANT_OUT);
  if (!r.pw) { r.plant = null; return; }
  if (!r.legs) r.legs = ["l", "r"].map(s => ({ th: r.obj.getObjectByName("thigh_" + s), ca: r.obj.getObjectByName("calf_" + s), ft: r.obj.getObjectByName("foot_" + s) })).filter(g => g.th && g.ca && g.ft);
  if (r.legs.length < 2) return;
  // where the clip puts each foot now (its "home" under the turned body), and its rotation there
  const home = r.legs.map(g => ({ p: g.ft.getWorldPosition(new THREE.Vector3()), q: g.ft.getWorldQuaternion(new THREE.Quaternion()) }));
  if (!r.plant) { if (!standing) return; r.plant = r.legs.map((g, i) => ({ p: home[i].p.clone(), yaw: r.yaw, step: null })); }
  const P = r.plant, k = r.turning ? 1 : TURN.settle;
  if (standing && !P.some(f => f.step)) {   // start a step with the foot that is furthest off
    let best = -1, bv = 1;
    P.forEach((f, i) => { const tw = Math.abs(L.angDiff(r.yaw, f.yaw)) / (TURN.stepTwist * k), ds = Math.hypot(home[i].p.x - f.p.x, home[i].p.z - f.p.z) / (TURN.stepDist * k);
      const v = Math.max(tw, ds); if (v > bv) { bv = v; best = i; } });
    if (best >= 0) P[best].step = { t: 0, p0: P[best].p.clone(), y0: P[best].yaw };
  }
  P.forEach((f, i) => {
    const h = home[i], T = new THREE.Vector3(f.p.x, h.p.y, f.p.z); let fy = f.yaw;
    if (f.step) {
      const s = f.step; s.t = Math.min(1, s.t + dt / TURN.stepT); const u = s.t * s.t * (3 - 2 * s.t);
      T.set(s.p0.x + (h.p.x - s.p0.x) * u, h.p.y + TURN.lift * Math.sin(Math.PI * s.t), s.p0.z + (h.p.z - s.p0.z) * u);
      fy = s.y0 + L.angDiff(r.yaw, s.y0) * u;
      if (s.t >= 1) { f.p.copy(h.p); f.yaw = r.yaw; f.step = null; fy = r.yaw; if (r.k === "kid" && window.SFX) SFX.step(false); }
    }
    const q = IKQ[3].setFromAxisAngle(UPV, L.angDiff(fy, r.yaw)).multiply(h.q).clone();
    if (r.pw < 1) { T.lerp(h.p, 1 - r.pw); q.slerp(h.q, 1 - r.pw); }
    legIK(r.legs[i], T, q);
  });
}
// 12-08 a jump scrubbed by its progress u (0..1, from the crouch to the landing): MODELS[k].jumpWin is the part of
// the jump clip (seconds) that u maps onto. Until the clip loads, the run clip frozen mid-stride stands in.
function jumpRig(r, u, dt) {
  const cl = CLIPS[r.k] || {}; for (const n in cl) if (!r.acts[n]) r.acts[n] = r.mixer.clipAction(cl[n]);
  const want = r.acts.jump ? "jump" : r.acts.run ? "run" : "walk";
  blendRig(r, want, 0.08, dt);
  const a = r.acts[want], d = a.getClip().duration, w = MODELS[r.k].jumpWin || [0, d];
  a.timeScale = 0; a.time = want === "jump" ? w[0] + (w[1] - w[0]) * u : d * 0.3;
  r.mixer.update(dt); r.last = null;
  if (MODELS[r.k].plant) { r.plant = null; r.turning = false; r.yaw = r.wrap.parent ? r.wrap.parent.rotation.y : r.yaw; }
}
// footfalls from the animation itself: each foot's height above the ground; when it comes down into the lowest
// quarter of its swing it is a footfall, and it must rise past the middle again before the next one counts.
const FOOTP = new THREE.Vector3();
function feet(r, grp, dt, moving, run) {
  if (!r.feet) r.feet = ["foot_l", "foot_r"].map(n => ({ b: r.obj.getObjectByName(n), lo: 1, hi: 0, armed: false })).filter(f => f.b);
  for (const f of r.feet) {
    f.b.getWorldPosition(FOOTP); const y = FOOTP.y - grp.position.y;
    f.lo = Math.min(f.lo + 0.03 * dt, y); f.hi = Math.max(f.hi - 0.03 * dt, y); const span = f.hi - f.lo;   // range relaxes 3 cm/s
    if (!moving || span < 0.03) { f.armed = false; continue; }
    if (f.armed && y < f.lo + span * 0.25) { f.armed = false; if (window.SFX) SFX.step(run); }
    else if (!f.armed && y > f.lo + span * 0.5) f.armed = true;
  }
}
const HEADP = new THREE.Vector3();
function headLocal(r, grp) { r.head.getWorldPosition(HEADP); return grp.worldToLocal(HEADP); }
function kid(col, bulbCol) {
  const grp = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.21, 0.85, 12), lam(col)); body.position.y = 0.43; grp.add(body);
  // the head is a light bulb: a screw socket for a neck and a glass globe that glows when lit
  for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.1 - i * 0.004, 0.105 - i * 0.004, 0.045, 14), lam(i % 2 ? 0x8d8f94 : 0xb4b6ba)); r.position.y = 0.88 + i * 0.045; grp.add(r); }
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), lam(0xd9dde2, bulbCol || 0xffd27a, 1)); bulb.scale.set(1, 1.12, 1); bulb.position.y = 1.18; grp.add(bulb);
  bulb.material.transparent = true; bulb.material.opacity = 0.93;
  const fil = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 14, Math.PI), lam(0x6a5a40, bulbCol || 0xffd27a, 1)); fil.position.y = 1.15; grp.add(fil);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), lam(0x26324c)); hood.position.y = 1.17; hood.visible = false; grp.add(hood);
  grp.userData = { bulb, fil, hood, body: grp.children.filter(o => o !== bulb && o !== fil && o !== hood) };
  return add(grp);
}
function dispose() {
  if (!scene) return;
  scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map && !Object.values(TEX).includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); } });
  scene = null;
}

// 12-10 c: a lamp model moved (or turned, scaled) in the F2 editor takes the lamp with it: the game's light point (l.x, l.y:
// the light's reach), the bolt's hit point at the pole (l._hx, l._hy) and the bulb, glow, light, pool, shaft and rings all
// shift by how far the globe moved from where the layout put it. Finds the model by its globe's glow uniform (l._glass).
function followLamp(o) {
  const l = o && o.l, gl = l && l._glass; if (!gl || !gl.length || !window.TOWN || !TOWN.REG) return;
  if (!o.grp) { const r = TOWN.REG.find(q => q.grp.userData.glassU && gl.includes(q.grp.userData.glassU)); if (!r) return; o.grp = r.grp; o.k = r.k; }
  const grp = o.grp, u = grp.userData, b = u.base; if (!b || !u.gLocal) return;
  if (!o.c0) o.c0 = u.gLocal.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3().fromArray(b.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(b.rot[0], b.rot[1], b.rot[2])), new THREE.Vector3().fromArray(b.scl)));
  grp.updateMatrixWorld(true);
  if (o.k === "lampPost") plinth(o, grp);   // wall-hung arm lamps need none
  const c = grp.localToWorld(u.gLocal.clone()), dx = (c.x - o.c0.x) * 100, dy = (c.z - o.c0.z) * 100, dz = c.y - o.c0.y, a = o.at0;
  if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 0.5 && !o.moved) return;
  o.moved = true; l.x = l._x0 + dx; l.y = l._y0 + dy; l._gx = a.gx + dx; l._gy = a.gy + dy;
  if (a.hx !== undefined) { l._hx = a.hx + dx; l._hy = a.hy + dy; }
  for (const [m, p] of a.p) m.position.set(p.x + dx / 100, p.y + (m === o.disc || m === o.ring || m === o.pool ? 0 : dz), p.z + dy / 100);
  drape(o.disc, l.x, l.y); drape(o.ring, l.x, l.y);
}
// 12-10 l: bend a flat() mesh onto the terrain around plan point (cx, cy); userData.off = cm over the ground
// flat() turns the mesh by -90 deg about x: local (lx, ly, lz) -> world (lx, lz, -ly), so plan = (cx + lx*100, cy - ly*100)
function drape(m, cx, cy) {
  if (!m) return; const g = m.geometry, p = g.attributes.position, off = m.userData.off || 0, h0 = TH(cx, cy);
  if (!m.userData.p0) m.userData.p0 = p.array.slice();
  const a = m.userData.p0;
  for (let i = 0; i < p.count; i++) p.setZ(i, (TH(cx + a[i * 3] * 100, cy - a[i * 3 + 1] * 100) - h0) / 100);
  p.needsUpdate = true; g.computeBoundingSphere(); m.position.y = (h0 + off) / 100;
}
// ---- 12-10 l: fuse props after the art page (Docs/art: glass-tube fuse with brass caps; fuse box concept 1) ----
// the fuse: a glass tube with brass caps and a ring, a glowing filament inside (about 0.12 m, k scales it up to read in play)
function fuseItem(k) {
  const grp = new THREE.Group(), brass = lam(0xb08a3a, 0x3a2a08, 0.5);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.08, 14), new THREE.MeshLambertMaterial({ color: 0xe8f0ff, emissive: 0xffb050, emissiveIntensity: 0.35, transparent: true, opacity: 0.45, depthWrite: false }));
  const fil = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.072, 6), new THREE.MeshBasicMaterial({ color: 0xffc860 }));
  for (const y of [-0.05, 0.05]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.022, 14), brass); c.position.y = y; grp.add(c); }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.003, 6, 14), brass); ring.position.y = 0.071;
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.016, 6), brass); pin.position.y = -0.068;
  grp.add(glass, fil, ring, pin); grp.scale.setScalar(k || 1); grp.userData.glass = glass; return grp;
}
// the fuse box: rusty green cabinet, sloped roof, two insulators with cables, a lightning plate on the door, a handle.
// foot: stands on a concrete foot; else hung on a wall at 0.9 m. dir = plan direction the door faces. Door open = waiting for a fuse.
function fuseBox(px, py, dir, foot) {
  const grp = new THREE.Group(); grp.position.copy(V(px, py, 0)); grp.rotation.y = Math.atan2(dir[0], dir[1]); add(grp);
  const W = 0.56, H = 0.86, D = 0.3, y0 = foot ? 0.22 : 0.9, yc = y0 + H / 2;
  const green = lam(0x3c4a3a), rust = lam(0x4a3a2c), box = (w, h, d, m, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); grp.add(b); return b; };
  if (foot) box(0.64, 0.22, 0.42, lam(0x8a877e), 0, 0.11, 0);
  box(W, H, D, green, 0, yc, 0);
  const roof = box(W + 0.06, 0.05, D + 0.1, rust, 0, y0 + H + 0.03, 0); roof.rotation.x = 0.12;
  // 12-10 l: the cables rise a little off the insulators, bend back and meet at one clamp on the wall behind the box
  // (the nearest wall straight behind, up to 3 m); with no wall there they bend down the back into the foot
  let back = null; for (let d = 0; d <= 300; d += 4) { const x = px - dir[0] * d, y = py - dir[1] * d; if (g.walls.some(w => !w.deco && x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1)) { back = d / 100; break; } }
  const top = y0 + H + 0.14, cabM = lam(0x141414), wall = back !== null && back > D / 2 - 0.02;
  const cz = wall ? -back : -D / 2 - 0.05, cy = wall ? top + 0.26 : 0.1;
  if (wall) { const cl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.03), lam(0x2a2a28)); cl.position.set(0, cy, cz + 0.015); grp.add(cl); }
  for (const x of [-0.11, 0.11]) {
    const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.08, 10), lam(0xe6e0d2)); ins.position.set(x, y0 + H + 0.1, -0.02); grp.add(ins);
    const P = (a, b, c) => new THREE.Vector3(a, b, c);
    const pts = wall ? [P(x, top, -0.02), P(x, top + 0.12, -0.03), P(x * 0.7, top + 0.22, -0.1), P(x * 0.3, cy, Math.max(cz + 0.08, cz * 0.6)), P(x * 0.15, cy, cz + 0.02)]
      : [P(x, top, -0.02), P(x, top + 0.12, -0.05), P(x * 0.8, top + 0.08, -D / 2 - 0.05), P(x * 0.6, yc, cz), P(x * 0.5, cy, cz)];
    grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.012, 6, false), cabM));
  }
  // inside (shows while the door is open): a dark recess, a copper back plate, two brass clips, the fuse once it is in
  box(W - 0.08, H - 0.1, 0.004, lam(0x161814), 0, yc, D / 2 + 0.002).userData.noOutl = true;
  box(0.26, 0.46, 0.004, lam(0x8a5a32, 0x1a0c04, 0.6), 0, yc, D / 2 + 0.006).userData.noOutl = true;
  for (const dy of [-0.13, 0.13]) box(0.05, 0.04, 0.03, lam(0xb08a3a), 0, yc + dy, D / 2 + 0.02).userData.noOutl = true;
  const fz = fuseItem(2.6); fz.position.set(0, yc, D / 2 + 0.04); fz.traverse(m => { m.userData.noOutl = true; }); grp.add(fz);
  // the door, hinged on its left edge
  const piv = new THREE.Group(); piv.position.set(-W / 2 + 0.02, yc, D / 2 + 0.012); grp.add(piv);
  const door = new THREE.Mesh(new THREE.BoxGeometry(W - 0.04, H - 0.06, 0.02), lam(0x435242)); door.position.x = (W - 0.04) / 2; piv.add(door);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.006), lam(0xe8e2cc)); plate.position.set((W - 0.04) / 2, 0.22, 0.013); piv.add(plate);
  const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, 0.004), lam(0xd8a020, 0x3a2800)); bolt.position.set((W - 0.04) / 2, 0.22, 0.017); bolt.rotation.z = 0.35; piv.add(bolt);
  const hdl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.03), lam(0x1e1e1c)); hdl.position.set(W - 0.1, 0, 0.022); piv.add(hdl);
  piv.rotation.y = -1.9;
  return { grp, piv, fuse: fz, a: -1.9, fill: null };
}
// swing the door toward shut (fuse in) or open; the fuse inside shows only once it is in
// openFed: a box that is fed when the chapter starts (m4 stair box) stands open with its fuse showing, so the fuse can be seen
// burn out (it flickers and is gone); its door shuts only once the child puts a fuse in (S.putIds from story.js), never by itself
function doorTo(b, filled, dt, openFed) {
  if (!b) return;
  const want = filled && !openFed ? 0 : -1.9;
  if (b.fill === null) b.a = want;   // the first frame starts where the state is, no swing on load
  b.fill = filled; b.a += (want - b.a) * Math.min(1, (dt || 0.016) * 6); b.piv.rotation.y = b.a; b.fuse.visible = filled && b.a < -0.35;   // seen going in; hidden once the door is nearly shut (the box has no real depth)
}
// outline on what the waypoint points at (fuse, fuse box, lamp): a back-face shell pushed out along the normals, pulsing
let OUTL = null;
function outlineOf(root) {
  if (root.userData.outl) return root.userData.outl;
  const list = [], mats = []; root.updateMatrixWorld(true);
  root.traverse(m => {
    if (!m.isMesh || m.isSkinnedMesh || m.userData.isOutl || m.userData.noOutl || !m.geometry.attributes.normal) return;
    const s = new THREE.Vector3(); m.getWorldScale(s);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const w = 0.022 / Math.max(1e-3, (s.x + s.y + s.z) / 3), bp = m.geometry.parameters, isBox = m.geometry.type === "BoxGeometry";
    if (!isBox) mat.onBeforeCompile = sh => { sh.uniforms.uW = { value: w }; sh.vertexShader = "uniform float uW;\n" + sh.vertexShader.replace("#include <begin_vertex>", "vec3 transformed = position + normal * uW;"); };
    const h = new THREE.Mesh(m.geometry, mat); h.userData.isOutl = true; h.renderOrder = 2;
    if (isBox) h.scale.set(1 + 2 * w / bp.width, 1 + 2 * w / bp.height, 1 + 2 * w / bp.depth);
    m.add(h); list.push(h); mats.push(mat);
  });
  return (root.userData.outl = { list, mats });
}
function outlineSet(root) {
  if (OUTL && OUTL.root === root) return;
  if (OUTL) OUTL.o.mats.forEach(m => { m.opacity = 0; });
  OUTL = root ? { root, o: outlineOf(root) } : null;
}
function outlineTick(t) { if (OUTL) { const a = 0.55 + 0.35 * Math.sin(t * 4); OUTL.o.mats.forEach(m => { m.opacity = a; }); OUTL.o.list.forEach(h => { h.visible = OUTL.root.visible !== false; }); } }
// story.js hands the waypoint's objective each frame ({x, y, label} or null); pick the thing there to outline
function target(o) {
  if (!O || !o || o.goal) return outlineSet(null);
  const near = (arr) => { let b = null, bd = 1e9; for (const [x, y, r] of arr) { const d = Math.hypot(x - o.x, y - o.y); if (d < bd) { bd = d; b = r; } } return bd < 300 ? b : null; };
  const lv = g && g.lv; if (!lv) return outlineSet(null);
  if (o.label === "퓨즈") return outlineSet(near((lv.pickups || []).filter(k => O.picks[k.id]).map(k => [k.x, k.y, O.picks[k.id]])));
  if (o.label.startsWith("배전함")) {
    const arr = (lv.slots || []).filter(s => O.slots[s.id]).map(s => [s.x, s.y, O.slots[s.id].grp]);
    if (O.panel) arr.push([O.panel.grp.position.x * 100, O.panel.grp.position.z * 100, O.panel.grp]);
    return outlineSet(near(arr));
  }
  if (o.label === "가로등") return outlineSet(near((lv.lamps || []).filter(l => O.lamps[l.id]).map(l => [l.x, l.y, O.lamps[l.id].grp || O.lamps[l.id].bulb])));
  outlineSet(null);
}

// 12-10 k: a lamp post standing on a slope (the ground under its foot not level, or the post lifted off it in the F2
// editor) gets a concrete block under it: top at the post's foot, bottom below the lowest ground round it. Follows the post.
function plinth(o, grp) {
  const p = grp.position, x = p.x * 100, y = p.z * 100, foot = p.y * 100, S = 45;
  const hs = [TH(x - S, y - S), TH(x + S, y - S), TH(x - S, y + S), TH(x + S, y + S), TH(x, y)], lo = Math.min(...hs), hi = Math.max(...hs);
  const need = hi - lo > 4 || foot - TH(x, y) > 3;
  if (!need) { if (o.plinth) o.plinth.visible = false; return; }
  if (!o.plinth) { o.plinth = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lam(0x77736c)); o.plinth.castShadow = o.plinth.receiveShadow = true; scene.add(o.plinth); }
  const top = Math.max(foot, hi + 2), bot = lo - 10;
  o.plinth.visible = grp.visible; o.plinth.scale.set(S * 2 / 100, (top - bot) / 100, S * 2 / 100); o.plinth.position.set(x / 100, (top + bot) / 200, y / 100);
}
let DECO_ADD = null;
const CEM_TILE = 120;   // 12-10 d: cm per cement tile on the deco path and yard (the user asked for a denser repeat than 3 m)   // set by build: makes an editor-added copy of a level tree / pyeongsang (see the deco block)
// ---------- build one chapter ----------
function build(game, chapter, api) {
  dispose(); OUTL = null; g = game; ch = chapter; TER = (g.lv && g.lv.terrain || []).map(r => { const X = g.lv.X || (v => v), Y = g.lv.Y || (v => v);   // into the widened map's frame, like the walls
    return Object.assign({}, r, { x0: X(r.x0), x1: X(r.x1), y0: Y(r.y0), y1: Y(r.y1) }, r.hill ? { fx: X(r.x1 + r.f) - X(r.x1), fy: Y(r.y1 + r.f) - Y(r.y1) } : {}); });
  const lv = g.lv, [W, H] = lv.size, look = api.look();
  scene = new THREE.Scene();
  const bg = look.bg;
  scene.background = new THREE.Color(bg); scene.fog = new THREE.Fog(bg, VIEW.fog[0], VIEW.fog[1]); camera.fov = VIEW.fov; camera.updateProjectionMatrix();
  O = { lamps: {}, crs: [], slots: {}, gates: {}, picks: {}, trains: {}, rl: {}, windows: [], fx: [], cps: {} };
  O.hemi = add(window.TOWN && TOWN.groundTex ? new THREE.HemisphereLight(0x9a96a0, 0x1c1812, look.hemi) : new THREE.HemisphereLight(0x7d8cc0, 0x15161c, look.hemi));
  if (look.moon !== undefined) { const d = new THREE.DirectionalLight(0xa8bcff, look.moon); d.position.set(-10, 20, -6); O.moon = add(d); }
  // ground: the concept asphalt (town3d.js) in a neutral grey as dark as the chapter's ground colour, else the lab tiles
  const art = !!(window.TOWN && TOWN.groundTex), gt = art ? TOWN.groundTex(W, H) : patTex("ground").clone(); if (!art) { gt.needsUpdate = true; gt.repeat.set(W / 100, H / 100); }
  const gl = new THREE.Color(look.ground), gy = Math.min(1, (gl.r * 0.3 + gl.g * 0.5 + gl.b * 0.2) * 3.2), gcol = art ? new THREE.Color(gy, gy * 0.97, gy * 0.92) : look.ground;
  if (art && TOWN.initEnv) TOWN.initEnv(renderer);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W / 100, H / 100), art && TOWN.groundMat ? TOWN.groundMat(gt, gcol, 0x0b0a09, W, H) : new THREE.MeshLambertMaterial({ color: gcol, map: gt, emissive: art ? 0x0b0a09 : 0x0d0f15, emissiveMap: gt }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(W / 200, 0, H / 200); add(ground);
  // 12-10: raised ground: a block topped with the same ground (stone sides), a ramp drawn as a flight of steps
  for (const r of TER || []) {
    if (r.hill) {   // the ground bent over the hill: a grid in the ground's own material, UVs where it lies on the ground plane
      const ax = Math.max(0, r.x0 - r.fx), bx = Math.min(W, r.x1 + r.fx), ay = Math.max(0, r.y0 - r.fy), by = Math.min(H, r.y1 + r.fy);
      const hg = new THREE.PlaneGeometry((bx - ax) / 100, (by - ay) / 100, Math.ceil((bx - ax) / 80), Math.ceil((by - ay) / 80));
      hg.rotateX(-Math.PI / 2); hg.translate((ax + bx) / 200, 0, (ay + by) / 200);
      const pa = hg.attributes.position, uv = hg.attributes.uv;
      for (let i = 0; i < pa.count; i++) { const x = pa.getX(i) * 100, y = pa.getZ(i) * 100; pa.setY(i, hillH(r, x, y) / 100 + 0.006); uv.setXY(i, x / W, 1 - y / H); }
      hg.computeVertexNormals(); add(new THREE.Mesh(hg, ground.material));
      continue;
    }
    const w = (r.x1 - r.x0) / 100, d = (r.y1 - r.y0) / 100, h = r.h / 100, cx = (r.x0 + r.x1) / 200, z0 = r.y0 / 100;
    if (!r.ramp) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lam(0x5e5a54)); m.position.set(cx, h / 2, z0 + d / 2); add(m);
      // the top: the ground's own material, its UVs set to where it lies on the ground plane so the texture lines up
      // (no texture clone: one made before the image arrives stays empty)
      const tg = new THREE.PlaneGeometry(w, d), pa = tg.attributes.position, uv = tg.attributes.uv, zc = z0 + d / 2;
      for (let i = 0; i < pa.count; i++) uv.setXY(i, (cx + pa.getX(i)) / (W / 100), 1 - (zc - pa.getY(i)) / (H / 100));
      const top = new THREE.Mesh(tg, ground.material); top.rotation.x = -Math.PI / 2; top.position.set(cx, h + 0.003, zc); add(top);
      continue;
    }
    const n = Math.max(4, Math.round(r.h / 17)), stone = lam(0x86817a);
    for (let i = 0; i < n; i++) { const top = h * (n - i) / n, s = new THREE.Mesh(new THREE.BoxGeometry(w, top, d / n), stone); s.position.set(cx, top / 2, z0 + d * (i + 0.5) / n); add(s); }
  }
  // town dressing (town3d.js): plain "wall" blocks become houses, yard walls, cars and pillars, plus poles and props
  // railway embankment: the walls across a train's band (and the blocks beside them) are a retaining wall with rails on top, not houses
  const bank = new Set();
  for (const o of g.trains) {
    let y0 = o.y0, y1 = o.y1;
    for (const w of g.walls) if (w.kind === "wall" && w.y0 < o.y1 && w.y1 > o.y0) { y0 = Math.min(y0, w.y0); y1 = Math.max(y1, w.y1); }
    for (const w of g.walls) if (w.kind === "wall" && w.y0 >= y0 - 1 && w.y1 <= y1 + 1) bank.add(w);
    o.bankY = [y0, y1];
  }
  for (const w of g.walls) { const src = (g.lv.walls || [])[w.i]; if (src && src[6] === "car") { w.car = true; w.carCol = src[7]; } if (src && src[6] === "deco") w.deco = true; }
  const WIN = { m1: 0.6, m12: 0.22, m14: 0.1 }, dOpt = { add, V, chap: chapter.id, size: lv.size, walls: g.walls.filter(w => !bank.has(w)), winLit: WIN[chapter.id] !== undefined ? WIN[chapter.id] : 0.14 }, dressed = window.TOWN ? TOWN.dress(dOpt) : new Set();
  O.sky = window.TOWN && TOWN.skyline ? add(TOWN.skyline()) : null;
  O.litWins = dOpt.litWins; O.litK = -1;
  for (const w of bank) { texBox(w.x0, w.y0, w.x1, w.y1, w.h, 0x55524a, "wall"); boxMesh(w.x0, w.y0, w.x1, w.y1, w.h, w.h + 14, lam(0x2c3a26)); }
  for (const w of g.walls) {
    if (dressed.has(w) || bank.has(w) || w.deco) continue;   // deco: collision only, drawn from level.deco below
    const col ={ wall: 0x3a3d48, hedge: 0x24382a, fence: 0x6c7380, low: 0x4b4438, phantom: 0x3a3d48, glass: 0x7fa6c8 }[w.kind] || 0x3a3d48;
    if (w.kind === "fence") { boxMesh(w.x0, w.y0, w.x1, w.y1, 0, w.h, new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 0.35, depthWrite: false })); boxMesh(w.x0, w.y0, w.x1, w.y1, w.h - 6, w.h, lam(col)); }
    else if (w.kind === "water") boxMesh(w.x0, w.y0, w.x1, w.y1, 0, 4, new THREE.MeshLambertMaterial({ color: 0x10223a, emissive: 0x08162a, emissiveIntensity: 0.6 }));
    else if (w.kind === "glass") boxMesh(w.x0, w.y0, w.x1, w.y1, 0, w.h, new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false }));
    else texBox(w.x0, w.y0, w.x1, w.y1, w.h, col, w.kind === "low" || w.kind === "hedge" ? w.kind : "wall");
  }
  // 12-10 b: level decor (data.js deco), in the widened map's frame: a paved path laid on the ground (it follows the
  // terrain), a tree (trunk, limbs, a clumped crown), a wooden pyeongsang (boards on short legs)
  { const X = lv.X || (v => v), Y = lv.Y || (v => v);
    // 12-10 c: the tree and the pyeongsang go into one group each and onto TOWN.REG, so the F2 editor (leveledit.js) can
    // pick, move, turn and scale them in 3D; its saved transform (town edits, per chapter, id deco:<kind>@x,y) is put back here
    const regDeco = (d, n0, ax, ay) => {
      if (!window.TOWN || !TOWN.REG || !TOWN.chapEd) return;
      const kids = scene.children.slice(n0), grp = new THREE.Group(), o = V(ax, ay, 0);
      grp.position.copy(o); for (const k of kids) { scene.remove(k); k.position.sub(o); grp.add(k); } scene.add(grp);
      const id = "deco:" + d.kind + "@" + Math.round(d.x0 !== undefined ? d.x0 : d.x) + "," + Math.round(d.y0 !== undefined ? d.y0 : d.y);
      grp.userData.base = { pos: grp.position.toArray(), rot: [0, 0, 0], scl: [1, 1, 1] };
      TOWN.REG.push({ id, k: { tree: "나무", pyeong: "평상" }[d.kind] || d.kind, grp });
      const e = (TOWN.chapEd().set || {})[id]; if (e) TOWN.applyEdit(grp, e);
    };
    const ribbon = (P, hw) => {   // the path's ground ribbon through points P (widened cm), riding the terrain
      const S = [], pos = [], idx = [], uv = [];
      for (let i = 0; i < P.length - 1; i++) { const [ax, ay] = P[i], [bx, by] = P[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 60)); for (let k = 0; k < n; k++) S.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n]); }
        S.push(P[P.length - 1]);
        // 12-10 j: across the width too (one column per ~60 cm), each vertex at the terrain height TH people stand on + 2 cm
        // (on the yard top + 4.5 cm, over its 3 cm slab): the old two-edge strip was lifted 14 cm wherever one edge touched
        // the hill's skirt and ran straight between the edges, so on the slope and the west road the children walked buried
        // in it. Fighting the coarse hill mesh is left to polygonOffset on the path material (cementMat).
        const NC = Math.max(2, Math.ceil(2 * hw / 60));
        let run = 0;
        S.forEach(([x, y], i) => {
          const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * hw, ny = dx / l * hw;
          if (i) run += Math.hypot(x - S[i - 1][0], y - S[i - 1][1]);
          for (let j = 0; j <= NC; j++) {
            const s = -1 + 2 * j / NC, px = x + nx * s, py = y + ny * s, t0 = TH(px, py), top = t0 > 1 && Math.abs(TH(px + 60, py) - t0) + Math.abs(TH(px, py + 60) - t0) < 0.5;   // flat high ground: the yard
            pos.push(px / 100, (t0 + (top ? 4.5 : 2)) / 100, py / 100); uv.push((s + 1) * hw / CEM_TILE, run / CEM_TILE);
          }
          if (i) for (let j = 0; j < NC; j++) { const q = i * (NC + 1) + j, r = q - (NC + 1); idx.push(r, r + 1, q, r + 1, q + 1, q); }
        });
        const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
        return geo;
    };
    // 12-10 d: the path and the yard get the town's cement tile (tex/cement.jpg with its normal and roughness maps from
    // tools/make_pbr.py, as town3d.js uses them on walls; normal strength NORM.cement 0.7) instead of flat colour;
    // rx, ry: tiles across the mesh's own uv (1 = uv already in tiles)
    const cementMat = (col, rx, ry) => {
      const ld = f => { const t = new THREE.TextureLoader().load("tex/" + f + ".jpg?v=1203a"); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(rx, ry); return t; };
      const map = ld("cement");
      return new THREE.MeshStandardMaterial({ color: col, map, normalMap: ld("cement_n"), normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: ld("cement_r"), roughness: 1, metalness: 0,
        emissive: 0x0c0b0a, emissiveMap: map, side: THREE.DoubleSide });
    };
    // draws one deco item where data.js puts it; returns its anchor (widened cm) for the tree and the pyeongsang
    const drawOne = d => {
      if (d.kind === "path") {
        // 12-10 e: WIDEN (lab/levels/34_s4alley.js) already widened d.pts (it maps every o.pts); mapping them again here
        // had pushed the path ~4.7 m east of where it was drawn
        const pm = cementMat(0x8a857c, 1, 1); pm.polygonOffset = true; pm.polygonOffsetFactor = -2; pm.polygonOffsetUnits = -4;   // 12-10 j: wins over the coarse hill mesh while lying 2 cm over TH
        add(new THREE.Mesh(ribbon(d.pts, (X(d.w) - X(0)) / 2), pm));
      } else if (d.kind === "yard") {   // the flat paved yard before the hall, a kerb along its open edge
        const x0 = X(d.x0), y0 = Y(d.y0), x1 = X(d.x1), y1 = Y(d.y1);
        boxMesh(x0, y0, x1, y1, 0, 3, lam(0x7d776d));
        // the kerb along the open edge, with a gap where a path crosses it (12-10 e: the path runs on up to the panel)
        const gaps = [];
        for (const q of lv.deco || []) if (q.kind === "path") for (let i = 0; i + 1 < q.pts.length; i++) {
          const [ax, ay] = q.pts[i], [bx, by] = q.pts[i + 1]; if ((ay - y1) * (by - y1) > 0 || ay === by) continue;
          const cx = ax + (bx - ax) * (y1 - ay) / (by - ay), hw = (X(q.w) - X(0)) / 2 * Math.hypot(bx - ax, by - ay) / Math.abs(by - ay); gaps.push([cx - hw, cx + hw]);
        }
        let kx = x0; for (const [g0, g1] of gaps.sort((a, b) => a[0] - b[0])) { if (g0 > kx) boxMesh(kx, y1 - 18, g0, y1, 0, 9, lam(0x5e5952)); kx = Math.max(kx, g1); }
        if (kx < x1) boxMesh(kx, y1 - 18, x1, y1, 0, 9, lam(0x5e5952));
        flat(new THREE.PlaneGeometry((x1 - x0) / 100, (y1 - y0) / 100), cementMat(0x9a958b, (x1 - x0) / CEM_TILE, (y1 - y0) / CEM_TILE), (x0 + x1) / 2, (y0 + y1) / 2, 3.2);   // the paving on its top
      } else if (d.kind === "tree") {
        const x = X(d.x), y = Y(d.y), h = d.h, r = d.r; let s = (x * 7 + y * 13) % 2147483647 || 1; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
        // an old village tree (zelkova): a thick trunk forking low into a few big limbs that climb and spread, each
        // forking again, and a broad umbrella crown made of leaf clumps hung at the limb tips
        const bark = lam(0x4a3d30), g0 = TH(x, y);
        const limb = (a, b, r0, r1) => {   // a cylinder from point a to b (cm, [x, y, z] above the ground at the tree)
          const A = new THREE.Vector3(a[0] / 100, (a[2] + g0) / 100, a[1] / 100), B = new THREE.Vector3(b[0] / 100, (b[2] + g0) / 100, b[1] / 100), L = A.distanceTo(B);
          const m = new THREE.Mesh(new THREE.CylinderGeometry(r1 / 100, r0 / 100, L, 8), bark); m.position.copy(A).add(B).multiplyScalar(0.5);
          m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); add(m);
        };
        const fork = h * 0.34, top = [x, y, fork], tips = [];
        limb([x, y, -10], top, 34, 27); limb([x, y, -10], [x, y, 22], 46, 34);   // the trunk, flared at the root
        const n = 4, a0 = rnd() * 6.28;
        for (let i = 0; i < n; i++) {
          const a = a0 + i * 6.28 / n + (rnd() - 0.5) * 0.7, out = r * (0.42 + rnd() * 0.16), up = h * (0.3 + rnd() * 0.12);
          const mid = [x + Math.cos(a) * out, y + Math.sin(a) * out, fork + up]; limb(top, mid, 20, 13);
          for (const da of [-0.55, 0.5]) {   // each limb forks once more, out to the crown's rim
            const b = a + da + (rnd() - 0.5) * 0.3, o2 = r * (0.28 + rnd() * 0.18), end = [mid[0] + Math.cos(b) * o2, mid[1] + Math.sin(b) * o2, mid[2] + h * (0.1 + rnd() * 0.08)];
            limb(mid, end, 11, 6); tips.push(end);
          }
          tips.push([mid[0], mid[1], mid[2] + h * 0.08]);
        }
        const leaf = [0x2f4a2a, 0x3a5a32, 0x284024, 0x45683a].map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
        tips.forEach((t, i) => {   // the crown: two or three flattened clumps round every tip, wider than tall
          for (let k = 0; k < 3; k++) {
            const rr = r * (0.26 + rnd() * 0.14), c = new THREE.Mesh(new THREE.IcosahedronGeometry(rr / 100, 1), leaf[(i + k) % 4]);
            const p = [t[0] + (rnd() - 0.5) * rr, t[1] + (rnd() - 0.5) * rr, t[2] + 20 + rnd() * 40];
            c.position.set(p[0] / 100, (p[2] + g0) / 100, p[1] / 100); c.scale.set(1.25, 0.6, 1.25); c.rotation.y = rnd() * 3; add(c);
          }
        });
        return [x, y];
      } else if (d.kind === "pyeong") {
        // a park pyeongsang: long boards on a deep apron, thick square block legs, a low rail round the back and both
        // ends (two bars on posts), open at the front (the y0 side, toward the path)
        const x0 = X(d.x0), y0 = Y(d.y0), x1 = X(d.x1), y1 = Y(d.y1), wood = lam(0xa0643a), dark = lam(0x7e4a28), F = 42, T = 6, P = 9;
        boxMesh(x0 + 3, y0 + 3, x1 - 3, y1 - 3, F, F + 3, wood);   // the deck
        for (let i = 1; i < 12; i++) { const yy = y0 + (y1 - y0) * i / 12; boxMesh(x0 + 4, yy - 0.6, x1 - 4, yy + 0.6, F + 3, F + 3.3, dark); }   // boards run lengthwise
        boxMesh(x0, y0, x1, y0 + T, F - 10, F + 3, wood); boxMesh(x0, y1 - T, x1, y1, F - 10, F + 3, wood);   // the apron
        boxMesh(x0, y0, x0 + T, y1, F - 10, F + 3, wood); boxMesh(x1 - T, y0, x1, y1, F - 10, F + 3, wood);
        for (const [lx, ly] of [[x0, y0], [x1 - 22, y0], [x0, y1 - 22], [x1 - 22, y1 - 22]]) boxMesh(lx, ly, lx + 22, ly + 22, 0, F - 10, dark);   // block legs
        const post = (px, py) => boxMesh(px - P / 2, py - P / 2, px + P / 2, py + P / 2, F + 3, F + 48, wood), xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
        for (const [px, py] of [[x0 + 5, y0 + 5], [x1 - 5, y0 + 5], [x0 + 5, y1 - 5], [x1 - 5, y1 - 5], [x0 + 5, ym], [x1 - 5, ym]]) post(px, py);
        const nb = Math.max(1, Math.round((x1 - x0) / 110)); for (let i = 1; i < nb; i++) post(x0 + (x1 - x0) * i / nb, y1 - 5);   // back posts about a metre apart
        if (x1 - x0 > 250) for (const lx of [(x0 + x1) / 2 - 11]) for (const ly of [y0, y1 - 22]) boxMesh(lx, ly, lx + 22, ly + 22, 0, F - 10, dark);   // a long deck gets middle legs
        for (const [lo, hi] of [[F + 20, F + 27], [F + 40, F + 48]]) {   // two rails: back, left end, right end
          boxMesh(x0, y1 - 8, x1, y1 - 2, lo, hi, wood); boxMesh(x0 + 2, y0, x0 + 8, y1, lo, hi, wood); boxMesh(x1 - 8, y0, x1 - 2, y1, lo, hi, wood);
        }
        return [(x0 + x1) / 2, (y0 + y1) / 2];
      }
      return null;
    };
    for (const d of lv.deco || []) { const n0 = scene.children.length, at = drawOne(d); if (at) regDeco(d, n0, at[0], at[1]); }
    // copies made in the F2 editor (its add / duplicate): town edits add entries of kind 나무 / 평상, drawn like the first
    // tree / pyeongsang of this level and moved to the copy's transform. DECO_ADD lets TOWN.prop (wrapped below) make one live.
    const KINDS = { "나무": "tree", "평상": "pyeong" }, src = k => (lv.deco || []).find(d => d.kind === KINDS[k]);
    DECO_ADD = (k, o) => {
      const d = src(k); if (!d) return;
      const n0 = scene.children.length, at = drawOne(d), kids = scene.children.slice(n0), grp = new THREE.Group(), p = V(at[0], at[1], 0);
      grp.position.copy(p); for (const c of kids) { scene.remove(c); c.position.sub(p); grp.add(c); } scene.add(grp);
      grp.userData.base = { pos: grp.position.toArray(), rot: [0, 0, 0], scl: [1, 1, 1] };
      TOWN.REG.push({ id: o.id, k, grp, added: true, ai: o.ai }); if (o.edit) TOWN.applyEdit(grp, o.edit);
    };
    DECO_ADD.kinds = KINDS;
    if (window.TOWN && TOWN.prop && !TOWN.prop.deco) {   // the editor's add / duplicate call TOWN.prop: deco kinds go to DECO_ADD
      const p0 = TOWN.prop;
      TOWN.prop = function (add_, V_, k) { if (DECO_ADD && DECO_ADD.kinds[k]) return DECO_ADD(k, arguments[8] || {}); return p0.apply(this, arguments); };
      TOWN.prop.deco = true;
    }
    if (window.TOWN && TOWN.chapEd) (TOWN.chapEd().add || []).forEach((a, ai) => { if (KINDS[a.k]) DECO_ADD(a.k, { id: "+" + a.k + "#" + (ai + 1), ai, edit: a }); });
  }
  // 12-10 e: the hall's fuse panel (chapter.hallPanel, plan metres) as a grey box on the wall face just north of it, at
  // chest height, with a yellow warning plate and a small amber lamp; the map had no panel model before
  if (chapter.hallPanel) {
    const px = g.lv.X(chapter.hallPanel.x * 30), py = g.lv.Y(chapter.hallPanel.y * 30);
    const wy = Math.max(...g.walls.filter(w => !w.deco && px > w.x0 && px < w.x1 && w.y1 <= py + 5).map(w => w.y1), py - 20);
    O.panel = fuseBox(px, wy + 16, [0, 1], false);   // 12-10 l: the same fuse box, hung on the wall (no foot); g.S.panelIn closes it
  }
  // house windows (story decor): a warm pane on the wall face nearest the road
  for (const [wx, wy] of chapter.windows || []) {
    const x = g.lv.X(wx * 30), y = g.lv.Y(wy * 30), m = boxMesh(x - 35, y - 4, x + 35, y + 4, 150, 215, lam(0x302a20, 0xffc070, 1.1)); O.windows.push({ m, wx });
  }
  for (const l of lv.lamps || []) {
    // 12-10 c: a lamp moved in the F2 editor drags its light point along (followLamps); every build starts from the data's point
    if (l._x0 === undefined) { l._x0 = l.x; l._y0 = l.y; } else { l.x = l._x0; l.y = l._y0; }
    const o = {}, col = l.kind === "dead" ? 0x8fc8ff : 0xffd27a, h = l.h || 300;
    const pw = l.big ? 12 : 7;
    // art pass: town3d.js draws the lamp (pole off to the side, arm, globe over the lamp's point); else the plain pole
    let gr = 0;
    if (window.TOWN && TOWN.lamp) {
      const free = (x, y) => !g.walls.some(w => x > w.x0 - 30 && x < w.x1 + 30 && y > w.y0 - 30 && y < w.y1 + 30);
      let best = [1, 0], bd = -1, room = 600;   // put the pole toward the nearest wall, the globe out over the street
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { let d = 0; while (d < 600 && free(l.x - dx * d, l.y - dy * d)) d += 20; const sc = d < 600 ? 600 - d : 0; if (sc > bd) { bd = sc; best = [dx, dy]; room = d; } }
      if (l.dir) { best = l.dir; room = 1e4; }   // 12-10 c: the arm's direction set in the F2 editor (data.js dir)
      gr = TOWN.lamp(add, V, l, h, best, l.big, room + 15);   // room: how far the pole may stand from the lamp's point (cm)
    } else {
      boxMesh(l.x - pw, l.y - pw, l.x + pw, l.y + pw, 0, h, lam(0x2b2e36));
      if (l.big) boxMesh(l.x - 40, l.y - 6, l.x + 40, l.y + 6, h - 6, h + 6, lam(0x2b2e36));   // a crossbar holding the head
    }
    o.bulb = new THREE.Mesh(new THREE.SphereGeometry(gr || (l.big ? 0.34 : 0.16), 16, 10), gr ? new THREE.MeshLambertMaterial({ color: 0x4a4844, emissive: col, emissiveIntensity: 1, transparent: true, opacity: 0.92 }) : lam(0x333333, col, 1)); o.bulb.position.copy(V(gr && l._gx !== undefined ? l._gx : l.x, gr && l._gy !== undefined ? l._gy : l.y, l._tri ? l._gz : h + (l.big ? 4 : 10))); o.tri = !!l._tri; if (l._sq) o.bulb.scale.set(l._sq[0], 1, l._sq[1]); add(o.bulb);
    // a warm pool of light on the asphalt under a lit lamp (additive, follows the lamp's light)
    // 12-03 (values the user picked in the main session's test panel): the pool sits under the globe, out of the fog but
    // fading on its own over POOLFOG x the street fog (out of the fog alone it would pop out bright far down the road),
    // and a light shaft (additive frustum) falls from the globe's centre straight down to the ground
    if (gr) {
      const px = l._gx !== undefined ? l._gx : l.x, py = l._gy !== undefined ? l._gy : l.y;
      o.pool = flat(new THREE.PlaneGeometry((l.r || 240) * 2.6 / 100, (l.r || 240) * 2.6 / 100), new THREE.MeshBasicMaterial({ map: glowTex(), color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), px, py, 1.2);
      o.shaft = lightShaft(V(px, py, l._tri ? l._gz : h), l.kind === "dead" ? 0x8fc8ff : 0xffb060); add(o.shaft);
    }
    o.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    o.glow.scale.setScalar(gr ? 0.95 : (l.big ? 2.6 : 1.6)); o.glow.position.copy(o.bulb.position); add(o.glow);
    // Tripo lamps: warm sodium tint, except the blue "dead" lamps (lit by a bolt), which keep their blue
    const blue = l.kind === "dead";
    if (gr) { o.glow.material.color.setHex(blue ? 0x8fc8ff : 0xffb060); o.glow.material.opacity = 0.6; o.bulb.material.emissive.setHex(blue ? 0x9fd0ff : 0xffb460); o.bulb.material.color.setHex(blue ? 0x20262e : 0x2a2620); }
    if (l.kind === "fuse") o.box = boxMesh(l.x - 16, l.y + 8, l.x + 16, l.y + 24, 90, 150, lam(0x5a4a2a, 0xffa040, 0.6));
    o.light = new THREE.PointLight(gr ? (blue ? 0x9cc8ff : 0xffb066) : col, 0, ((l.r || 240) * (gr ? 3.4 : 2.4)) / 100, gr ? 1.1 : 1.5); o.light.position.copy(o.bulb.position).setY((h - 20) / 100); add(o.light);
    // 12-10 d: on the hall yard (data.js deco yard, a 3 cm paved slab) the reach disc, ring and pool sit above the slab
    const yl = (lv.deco || []).some(d => d.kind === "yard" && l.x > (lv.X || (v => v))(d.x0) && l.x < (lv.X || (v => v))(d.x1) && l.y > (lv.Y || (v => v))(d.y0) && l.y < (lv.Y || (v => v))(d.y1)) ? 3.5 : 0;
    if (o.pool && yl) o.pool.position.y += yl / 100;
    // 12-10 l: the reach disc and ring follow the ground (drape), a little over the path ribbons (TH+2..4.5), so on slopes they neither float nor sink
    o.disc = flat(new THREE.RingGeometry(0.01, (l.r || 240) / 100, 48, 10), basic(col, 0.06), l.x, l.y, 4.5 + yl); o.disc.userData.off = 4.5 + yl;
    o.ring = flat(new THREE.RingGeometry((l.r || 240) / 100 - 0.05, (l.r || 240) / 100, 64), basic(col, 0.3), l.x, l.y, 5.5 + yl); o.ring.userData.off = 5.5 + yl;
    drape(o.disc, l.x, l.y); drape(o.ring, l.x, l.y);
    o.col = col; O.lamps[l.id] = o;
    o.l = l; o.at0 = { gx: l._gx, gy: l._gy, hx: l._hx, hy: l._hy, p: ["bulb", "glow", "light", "pool", "shaft", "disc", "ring"].filter(k => o[k]).map(k => [o[k], o[k].position.clone()]) };
  }
  // 12-10 l: the fuse box from the art page (concept 1: rusty green cabinet on a concrete foot), door open until the fuse is in
  for (const s of lv.slots || []) {
    const free = (x, y) => !g.walls.some(w => x > w.x0 - 20 && x < w.x1 + 20 && y > w.y0 - 20 && y < w.y1 + 20);
    let best = [0, 1], bd = -1; for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) { let d = 0; while (d < 400 && free(s.x + dx * d, s.y + dy * d)) d += 20; if (d > bd) { bd = d; best = [dx, dy]; } }
    O.slots[s.id] = fuseBox(s.x, s.y, s.dir || best, true);
    label(s.name ? "배전함 · " + s.name : "배전함", s.x, s.y, 180, { size: 0.2 });
  }
  for (const s of lv.switches || []) { boxMesh(s.x - 18, s.y - 18, s.x + 18, s.y + 18, 0, 110, lam(0x4a4f5a, s.col || 0x7fd6ff, 0.4)); label(s.name || "스위치", s.x, s.y, 160, { size: 0.2 }); }
  // checkpoints (chargers): a short post with a green lantern, a ring on the ground; brighter once taken
  for (const c of lv.chargers || []) {
    const r = (c.r || 150) / 100, o = {};
    o.ring = flat(new THREE.RingGeometry(r - 0.06, r, 48), basic(0x69e0b0, 0.35), c.x, c.y, 2.2);
    o.disc = flat(new THREE.CircleGeometry(r, 48), basic(0x69e0b0, 0.05), c.x, c.y, 1.8);
    boxMesh(c.x - 5, c.y - 5, c.x + 5, c.y + 5, 0, 110, lam(0x2b2e36));
    o.lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.16), lam(0x1d3a30, 0x69e0b0, 0.4)); o.lamp.position.copy(V(c.x, c.y, 122)); add(o.lamp);
    o.light = new THREE.PointLight(0x69e0b0, 0.3, 3.2, 1.5); o.light.position.copy(V(c.x, c.y, 140)); add(o.light);
    label("체크포인트", c.x, c.y, 165, { size: 0.18 });
    O.cps[c.id] = o;
  }
  for (const p of lv.pickups || []) {
    const m = fuseItem(1.7); m.position.copy(V(p.x, p.y, 30)); m.userData.y0 = m.position.y; m.userData.ph = Math.random() * 6; add(m); O.picks[p.id] = m;
  }
  for (const o of g.gates) {
    if (!o.shutter) { O.gates[o.id] = boxMesh(o.x0, o.y0, o.x1, o.y1, 0, o.h || 260, lam(o.col || 0x50555f)); continue; }
    // roll-up shutter: a slatted panel hung from a housing box; it rolls up into the box when its gate opens
    const h = o.h || 280, cv = document.createElement("canvas"); cv.width = 8; cv.height = 64; const c2 = cv.getContext("2d");
    for (let i = 0; i < 8; i++) { c2.fillStyle = i % 2 ? "#9a9ea4" : "#7c8086"; c2.fillRect(0, i * 8, 8, 6); c2.fillStyle = "#4a4d52"; c2.fillRect(0, i * 8 + 6, 8, 2); }
    const tx = new THREE.CanvasTexture(cv); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(1, h / 64);
    const geo = new THREE.BoxGeometry(Math.max(1, o.x1 - o.x0) / 100, 1, Math.max(1, o.y1 - o.y0) / 100); geo.translate(0, -0.5, 0);
    const panel = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xc0c4ca, emissive: 0x1a1c20, map: tx })); panel.position.copy(V((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, h)); panel.scale.y = h / 100; add(panel);
    boxMesh(o.x0 - 10, o.y0 - 6, o.x1 + 10, o.y1 + 6, h, h + 34, lam(0x5c6066));
    boxMesh(o.x0 - 6, o.y0 - 8, o.x1 + 6, o.y0, 0, h, lam(0x45484d)); boxMesh(o.x0 - 6, o.y1, o.x1 + 6, o.y1 + 8, 0, h, lam(0x45484d));
    O.gates[o.id] = { shutter: panel, h };
  }
  for (const o of g.trains) {
    // the train runs at ground level through the bank and the crossing; where the bank is open elsewhere (an underpass) it crosses on a deck overhead
    const [by0, by1] = o.bankY || [o.y0, o.y1], cov = [];
    for (const w of g.walls) if (bank.has(w) && w.y0 < o.y1 && w.y1 > o.y0) cov.push([w.x0, w.x1]);
    cov.push([o.x0, o.x1]); cov.sort((a, b) => a[0] - b[0]);
    const segs = []; for (const c of cov) { const L = segs[segs.length - 1]; if (L && c[0] <= L[1] + 1) L[1] = Math.max(L[1], c[1]); else segs.push(c.slice()); }
    const m = new THREE.Group(); m.visible = false; add(m);
    segs.forEach((sg, i) => {
      const x0 = i === 0 ? Math.min(sg[0], 0) : sg[0], x1 = i === segs.length - 1 ? Math.max(sg[1], W) : sg[1];
      const b = boxMesh(x0, o.y0, x1, o.y1, 0, 330, lam(0x2c3340, 0xffe7a8, 0.25)); scene.remove(b); m.add(b);
      if (i > 0) { const gx0 = segs[i - 1][1], gx1 = sg[0]; boxMesh(gx0, by0, gx1, by1, 300, 340, lam(0x4a4a50)); const t = boxMesh(gx0, o.y0, gx1, o.y1, 340, 640, lam(0x2c3340, 0xffe7a8, 0.25)); scene.remove(t); m.add(t); }
    });
    const warn = flat(new THREE.PlaneGeometry((o.x1 - o.x0) / 100, (o.y1 - o.y0) / 100), basic(0xffc040, 0), (o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, 2.5);
    O.trains[o.id] = { m, warn };
  }
  // goal: soft beam
  const G = lv.goal;
  O.goal = new THREE.Group();
  { const d = new THREE.Mesh(new THREE.CircleGeometry((G.r || 120) / 100, 40), basic(0xfff1c0, 0.2)); d.rotation.x = -Math.PI / 2; d.position.y = 0.02; O.goal.add(d);
    const bm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 12, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.13, depthWrite: false, fog: false })); bm.position.y = 6; O.goal.add(bm); }
  O.goal.position.copy(V(G.x, G.y, 0)); add(O.goal);
  O.goalLabel = label(G.name || "앞으로", G.x, G.y, 230, { size: 0.26, color: "#fff1c0" });
  for (const t of lv.tips || []) label(t[2], t[0], t[1], 250, { size: 0.18, color: "#cfd6e6", bg: "rgba(10,14,22,.55)" });
  // shadows (creatures)
  for (const cd of lv.creatures || []) {
    const grp = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 1.9, 10), lam(0x08080b)); body.position.y = 0.95; grp.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), lam(0x08080b)); head.position.y = 2.0; grp.add(head);
    const eyes = [-1, 1].map(s => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), basic(0xdfe6ff)); e.position.set(0.22, 2.04, s * 0.1); grp.add(e); return e; });
    const smoke = new THREE.Mesh(new THREE.CircleGeometry(0.6, 24), basic(0x000000, 0.55)); smoke.rotation.x = -Math.PI / 2; smoke.position.y = 0.02; grp.add(smoke);
    add(grp); O.crs.push({ grp, eyes, body: [body, head] });
  }
  // player, NPCs
  O.pl = kid(0x3b4a6a);
  O.plight = add(new THREE.PointLight(0xffd9a0, 1.3, 8, 1.4));
  O.flash = add(new THREE.PointLight(0xfff2d0, 0, 14, 1.2));
  O.girl = kid(0x3f6fc0, 0xfff0b0); O.girl.visible = false; O.girlLight = add(new THREE.PointLight(0xffe0a0, 0, 7, 1.4)); O.girlLabel = label("소녀", 0, 0, 160, { size: 0.24, color: "#f5d6a0" }); O.girlLabel.visible = false;
  O.cam = new THREE.Group();
  { const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.22), lam(0x3a3f4c)); O.cam.add(b); O.camLed = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), basic(0xff3030)); O.camLed.position.set(0, -0.02, 0.13); O.cam.add(O.camLed); O.camLight = add(new THREE.PointLight(0xff3030, 0, 2.5, 1.5)); }   // 12-14: kept in the scene, not under O.cam (like the bolts): hiding it with the camera changed the light count and recompiled every lit material
  add(O.cam); O.cam.visible = false; O.camLabel = label("감시카메라", 0, 0, 330, { size: 0.22, color: "#ff9a9a" }); O.camLabel.visible = false;
  if (chapter.girlDown) {
    // 12-09: the same girl (dressGirl in update), laid on her side with her bulb out
    const gd = chapter.girlDown, m = O.girlDown = kid(0x3f6fc0, 0xffd27a); m.rotation.z = Math.PI / 2; m.rotation.y = 0.4; m.position.copy(V(g.lv.X(gd.x * 30), g.lv.Y(gd.y * 30), 12));
    m.userData.bulb.material.emissiveIntensity = m.userData.fil.material.emissiveIntensity = 0;
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), lam(0x9a9ea6));   // her bulb head, gone dark
    hd.position.copy(V(g.lv.X(gd.x * 30) + 52, g.lv.Y(gd.y * 30) - 20, 16)); add(hd);
    O.downLabel = label("불 켜졌던 소녀", g.lv.X(gd.x * 30), g.lv.Y(gd.y * 30), 90, { size: 0.2, color: "#bbbbbb" });
  }
  // realism landmarks: a soft breathing glow with a faint ring on the ground, a little brighter when the child comes near (findable, not loud)
  for (const r of chapter.rl || []) {
    const x = g.lv.X(r.x * 30), y = g.lv.Y(r.y * 30), grp = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), basic(0xe4ecff, 0.7)); core.position.copy(V(x, y, 130));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), new THREE.MeshBasicMaterial({ color: 0xb8ccff, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending })); halo.position.copy(core.position);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 32), new THREE.MeshBasicMaterial({ color: 0xc8d8ff, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.copy(V(x, y, 2));
    grp.add(core, halo, ring); add(grp); O.rl[r.id] = { grp, core, halo, ring, x, y };
  }
  if (chapter.bear) {   // a sitting teddy (~45 cm), slightly lit so it reads at night
    const b = new THREE.Group(), fur = new THREE.MeshLambertMaterial({ color: 0xa87a50, emissive: 0x2a1a0c }), pad = new THREE.MeshLambertMaterial({ color: 0xe0c4a0, emissive: 0x2a2014 }), ink = basic(0x141010);
    const sp = (r, x, y, z, mat, sx, sy, sz) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), mat); m.position.set(x, y, z); m.scale.set(sx || 1, sy || 1, sz || 1); b.add(m); return m; };
    sp(0.11, 0, 0.13, 0, fur, 1, 1.15, 0.9);                                    // body
    sp(0.06, 0, 0.12, 0.08, pad, 1, 1.2, 0.5);                                  // tummy
    sp(0.085, 0, 0.3, 0.01, fur);                                               // head
    sp(0.035, -0.06, 0.38, 0, fur); sp(0.035, 0.06, 0.38, 0, fur);             // ears
    sp(0.018, -0.06, 0.38, 0.02, pad); sp(0.018, 0.06, 0.38, 0.02, pad);
    sp(0.035, 0, 0.28, 0.075, pad, 1, 0.8, 0.8);                                // muzzle
    sp(0.012, 0, 0.295, 0.105, ink); sp(0.011, -0.032, 0.32, 0.075, ink); sp(0.011, 0.032, 0.32, 0.075, ink);   // nose, eyes
    sp(0.038, -0.11, 0.17, 0.03, fur, 0.8, 1.5, 0.8).rotation.z = -0.5; sp(0.038, 0.11, 0.17, 0.03, fur, 0.8, 1.5, 0.8).rotation.z = 0.5;   // arms
    sp(0.045, -0.06, 0.04, 0.09, fur, 0.9, 0.8, 1.5); sp(0.045, 0.06, 0.04, 0.09, fur, 0.9, 0.8, 1.5);           // legs
    sp(0.025, -0.06, 0.04, 0.155, pad, 1, 1, 0.4); sp(0.025, 0.06, 0.04, 0.155, pad, 1, 1, 0.4);
    b.rotation.y = 0.6; b.rotation.z = 0.12; b.scale.setScalar(1.15);
    b.position.copy(V(g.lv.X(chapter.bear.x * 30), g.lv.Y(chapter.bear.y * 30), 0)); add(b); O.bear = b;
  }
  O.bolts = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), basic(0xfff1c0)); const l = new THREE.PointLight(0xffe7a8, 0, 4, 1.4); add(l); m.userData.l = l; add(m); m.visible = false; return m; });   // 12-10 t: light kept in the scene (intensity 0 when idle) so the first throw doesn't change the light count and recompile every lit material
  O.pops = [];
  yaw = (lv.start.face || 0); pitch = 0.32; camBack = null;
}

// ---------- per frame ----------
function sync(api, dt) {
  if (!scene) return;
  const S = g.S, p = S.pl, lv = g.lv, look = api.look();
  const fnow = performance.now(), fdt = Math.min(0.1, Math.max(0, (fnow - (O.fT || fnow)) / 1000)); O.fT = fnow;
  O.hemi.intensity = look.hemi;
  if (O.moon) O.moon.intensity = look.moon || 0;
  scene.background.setHex(look.bg); scene.fog.color.setHex(look.bg);
  if (O.litWins && api.winOff) { const k = Math.round(api.winOff() * 40) / 40; if (k !== O.litK) { O.litK = k; O.litWins.set(k); } }
  // lamps
  for (const l of lv.lamps || []) {
    const o = O.lamps[l.id]; followLamp(o);
    const on = L.lampOn(g, l);
    let fl = 1; if (on && S.lamps[l.id].until > 0 && S.lamps[l.id].until - S.t < 3 && Math.sin(S.t * 14) > 0) fl = 0.3;
    // Tripo lamps whose globe material is in (town3d glassGlow): the glass itself lights up, no sphere over it
    const gls = l._glass && l._glass.length ? l._glass : null; if (gls) for (const u of gls) u.uOn.value = on ? fl : 0; o.bulb.visible = !gls;
    o.bulb.material.emissiveIntensity = on ? (o.pool ? 0.72 : 1.3) * fl : 0.05; if (o.tri) o.bulb.material.opacity = on ? 0.6 * fl : 0; o.light.intensity = on ? (o.pool ? 2.3 : 1.4) * fl : 0; if (o.pool) o.pool.material.opacity = on ? 0.42 * fl : 0; o.disc.visible = on; o.ring.material.opacity = on ? 0.3 : 0.08; o.glow.visible = on;
    // the glow fades in its own, longer fog: LAMPFOG times the street fog's start and end, so a lit lamp shows further than the street but still sinks into the dark
    // sit the glow a little toward the camera so the fogged bulb does not show as a dark dot in its middle
    o.glow.position.copy(camera.position).sub(o.bulb.position).setLength(0.5).add(o.bulb.position);
    const gd = camera.position.distanceTo(o.glow.position), f0 = VIEW.fog[0] * LAMPFOG, f1 = VIEW.fog[1] * LAMPFOG;
    o.glow.material.opacity = 0.9 * fl * (1 - L.clamp((gd - f0) / (f1 - f0), 0, 1));
    if (o.shaft) { o.shaft.visible = on; o.shaft.material.uniforms.uA.value = SHAFT.a * (o.glow.material.opacity / 0.9); }
    if (o.pool) { const pd = camera.position.distanceTo(o.pool.position), p0 = VIEW.fog[0] * POOLFOG, p1 = VIEW.fog[1] * POOLFOG; o.pool.material.opacity *= 1 - L.clamp((pd - p0) / (p1 - p0), 0, 1); }
    if (o.box) o.box.material.emissiveIntensity = S.lamps[l.id].fuse ? 0.8 : 0;
  }
  for (const w of O.windows) w.m.visible = api.windowOn(w.wx);
  for (const s of lv.slots || []) doorTo(O.slots[s.id], !!S.slots[s.id], dt, S.openFed && S.openFed[s.id]);
  if (O.panel) doorTo(O.panel, !!S.panelIn, dt);
  outlineTick(S.t);
  for (const o of g.gates) {
    const G = O.gates[o.id];
    if (G.shutter) { const want = L.gateOpen(g, o) ? 0.08 : G.h / 100; G.shutter.scale.y += (want - G.shutter.scale.y) * Math.min(1, dt * 1.6); }
    else G.visible = !L.gateOpen(g, o);
  }
  for (const k of lv.pickups || []) { const m = O.picks[k.id], u = m.userData; m.visible = S.picks[k.id] > 0; m.rotation.y = S.t * 1.2 + u.ph; m.position.y = u.y0 + Math.sin(S.t * 2 + u.ph) * 0.04; }
  for (const c of lv.chargers || []) { const o = O.cps[c.id], on = S.cp === c.id, pulse = on ? 1 : 0.6 + 0.4 * Math.sin(S.t * 3); o.lamp.material.emissiveIntensity = on ? 1.6 : 0.5 * pulse; o.light.intensity = on ? 1.1 : 0.3 * pulse; o.ring.material.opacity = on ? 0.7 : 0.3 * pulse; o.disc.material.opacity = on ? 0.12 : 0.04; }
  for (const o of g.trains) { const ob = O.trains[o.id], on = !!S.trainOn[o.id], ph = ((S.t + (o.t0 || 0)) % o.period + o.period) % o.period; ob.m.visible = on; ob.warn.material.opacity = on ? 0 : o.period - ph < 2.5 ? (Math.sin(S.t * 16) > 0 ? 0.45 : 0.1) : 0.05; }
  O.goal.visible = O.goalLabel.visible = api.goalAllowed();
  // shadows: only where some light reaches them (no light, no shadow)
  const lr = api.lightR();
  S.crs.forEach((c, i) => {
    const o = O.crs[i];
    // c._m set = only hidden for staging (ch.9 hall), not killed: no break-up, and the fx state is cleared
    if (c.mode === "gone" && c._m) { if (o.fx && o.mode !== "gone") FXC.reset(o.rig.wrap); }
    else if (c.mode === "gone" && o.mode && o.mode !== "gone" && o.rig && o.grp.visible) { o.die = { t: 0, ash: null, fx: !!o.fx }; if (o.fx) fxShot(o, p, true); }   // killed on screen
    if (o.fx && c.mode !== "gone" && o.mode === "gone" && !o.die) FXC.reset(o.rig.wrap);   // shown again: whole, still
    if (c.mode !== "gone" && o.die) { if (o.rig && o.rig.sk) { o.rig.sk.U.uDie.value = 0; if (o.die.cast !== undefined) o.rig.sk.mesh.castShadow = o.die.cast; } if (o.fx) FXC.reset(o.rig.wrap); o.die = null; }      // back (a rewind)
    // fx_creature: the light's push (stun) bends the body away, it ripples and leaks smoke while stunned, the smoke is drawn back in when it recovers
    if (o.fx && c.mode === "stun" && o.mode && o.mode !== "stun" && o.grp.visible) fxShot(o, p, false);
    if (o.fx && c.mode !== "gone") FXC.setStun(o.rig.wrap, c.mode === "stun");
    o.mode = c.mode;
    const dying = !!o.die && o.die.t < DIE.dur;
    let vis = (c.mode !== "gone" || dying) && api.showShadows();
    const seen = Math.hypot(c.x - p.x, c.y - p.y) < lr * 1.5 + 200 || L.inZone(g, c.x, c.y, 150);
    o.grp.visible = vis; o.grp.position.copy(V(c.x, c.y, 0)); o.grp.rotation.y = -c.face;
    const col = c.mode === "chase" ? 0xff3020 : c.mode === "search" ? 0xffb040 : c.mode === "stun" ? 0x8fc8ff : 0xdfe6ff;
    for (const e of o.eyes) { e.visible = seen && (!dying || o.die.t < 0.35); e.material.color.setHex(dying ? 0xffd0a0 : col); }
    if (!o.rig && GLB.cr) { o.rig = rigOf("cr"); if (o.rig) { o.grp.add(o.rig.wrap); o.body.forEach(m => m.visible = false); fxAttach(o); } }
    if (o.rig && vis) {
      o.rig.mixer.timeScale = dying ? 0 : o.fx ? FXC.animK(o.rig.wrap) : c.mode === "stun" ? 0 : 1;
      stepRig(o.rig, o.grp, fdt, false);
      poseBase(o.rig);
      if (!dying) lookAround(o.rig, fdt, c.mode);
      if (o.fx) FXC.step(o.rig.wrap, fdt);
      poseFin(o.rig);
      if (o.rig.look && o.rig.look.bones) o.rig.look.fin = o.rig.look.bones.map((b, i) => (o.rig.look.fin && o.rig.look.fin[i] || new THREE.Quaternion()).copy(b.quaternion));   // 12-10 n: lookAround's "not rewritten" test
      o.rig.obj.updateMatrixWorld(true); skirtStep(o.rig, (c.mode === "stun" && !o.fx) || dying ? 0 : fdt, o.grp.position.y);
      if (!o.eyeOn) attachEyes(o);
    } else if (!o.rig) o.grp.scale.y = c.mode === "stun" ? 0.85 : 1;
    if (o.die) dieStep(o, fdt, scene);
    if (o.rig && o.rig.sk && !vis) o.rig.sk.reset = true;   // back in sight: the robe starts at rest, not stretched from where it vanished
  });
  if (O.fxOn) FXC.update(fdt, camera);   // fx_creature particles (flakes, smoke, embers)
  // player
  O.pl.position.copy(V(p.x, p.y, 0)); O.pl.rotation.y = -p.face;
  { const ud = O.pl.userData;
    if (!ud.rig && GLB.kid) { ud.rig = rigOf("kid"); if (ud.rig) { O.pl.add(ud.rig.wrap); ud.body.forEach(m => m.visible = false); } }
    if (ud.rig) {   // the model has its own glass head: the old bulb becomes a glow shell around it, shown only while lit
      // standing still: cowers when a shadow is within 5 m, droops when the light has weakened
      const near = S.crs.some(c => c.mode !== "gone" && Math.hypot(c.x - p.x, c.y - p.y) < 500);
      // running: looks back over the shoulder while a shadow is chasing, otherwise the run picked in the debug panel
      const chased = S.crs.some(c => c.mode === "chase");
      stepRig(ud.rig, O.pl, fdt, p.running ? (chased ? "run_look" : RUN) : false, near ? "scared" : api.weak() ? "sad" : null); ud.rig.obj.updateMatrixWorld(true); if (window.FXK) FXK.step(ud.rig, fdt);   // fx_kid.js: flash reach / light-shot throw over the walk
      const hp = headLocal(ud.rig, O.pl); ud.bulb.position.set(hp.x, hp.y + 0.11, hp.z); ud.hood.position.set(hp.x, hp.y + 0.1, hp.z);
      ud.bulb.scale.set(0.8, 0.85, 0.8); ud.bulb.material.opacity = 0.38; ud.bulb.visible = api.lit(); ud.fil.visible = false;
    } }
  const hood = api.hooded(), litNow = api.lit();
  O.pl.userData.hood.visible = hood;
  // weakened light (after the flash): the bulb sputters, goes orange and dips out now and then
  const ud = O.pl.userData, weak = api.weak(), tt = performance.now() / 1000;
  if (ud.col0 === undefined) { ud.col0 = ud.bulb.material.emissive.getHex(); ud.lcol0 = O.plight.color.getHex(); }
  const fk = !weak ? 1 : Math.max(0.03, (0.42 + 0.18 * Math.sin(tt * 13) + 0.12 * Math.sin(tt * 37 + 1.3)) * (Math.sin(tt * 2.1) + Math.sin(tt * 5.3 + 2) > 1.35 ? 0.12 : 1));
  ud.bulb.material.emissive.setHex(weak ? 0xff7038 : ud.col0); ud.fil.material.emissive.setHex(weak ? 0xff5020 : ud.col0);
  ud.bulb.material.emissiveIntensity = litNow ? (weak ? 0.9 * fk : 1.2) * (hood ? 0.3 : 1) : 0; ud.fil.material.emissiveIntensity = litNow ? 1.5 * fk : 0;
  O.plight.color.setHex(weak ? 0xff9a60 : ud.lcol0);
  O.plight.position.copy(V(p.x + Math.cos(p.face) * 60, p.y + Math.sin(p.face) * 60, 150)); O.plight.distance = lr * 2.6 / 100; O.plight.intensity = litNow ? 1.4 * (weak ? 0.75 * fk : 1) : 0.55;
  // NPCs
  const gp = api.girlPos();
  O.girl.visible = O.girlLabel.visible = !!gp; O.girlLight.intensity = gp ? 1.5 : 0;
  if (gp) {
    // she faces where she walks, and the player while she stands; idle / walk / run follow her ground speed
    const gu = O.girl.userData, lp = gu.lastGp || gp, mv = Math.hypot(gp.x - lp.x, gp.y - lp.y), gsp = mv / 100 / Math.max(fdt, 1e-3);
    gu.lastGp = { x: gp.x, y: gp.y }; dressGirl(O.girl);
    O.girl.position.copy(V(gp.x, gp.y, gp.h || 0));
    const at = gp.look || p;   // gp.look (m5): the shadow coming at her while it comes, else the player
    O.girl.rotation.y = mv > 0.5 ? -Math.atan2(gp.y - lp.y, gp.x - lp.x) : -Math.atan2(at.y - gp.y, at.x - gp.x);
    // 12-08: mid-jump (gp.ju, story.js girlFollow) the jump clip is scrubbed by the jump's progress; waiting at the
    // edge of her light she waves the player over
    // 12-10 run / walk from her smoothed speed, with a gap (run above 1.9 m/s, back to walking below 1.6) so a jittery
    // frame can't flip the clip back and forth (each flip restarts the clip and cross-fades: the odd pose pops)
    gu.gs = gu.gs == null ? gsp : gu.gs + (gsp - gu.gs) * Math.min(1, fdt * 6);
    gu.run = gu.run ? gu.gs > 1.6 : gu.gs > 1.9;
    if (gu.rig) { if (gp.ju != null) jumpRig(gu.rig, gp.ju, fdt); else stepRig(gu.rig, O.girl, fdt, gu.run ? "run" : false, gp.wait ? "wave" : null); }
    O.girlLight.position.copy(V(gp.x, gp.y, 160)); O.girlLabel.position.copy(V(gp.x, gp.y, 160)); }
  if (O.girlDown) { const du = O.girlDown.userData; dressGirl(O.girlDown);   // fallen: settle into the idle pose for a second, then hold still
    if (du.rig && (du.st = (du.st || 0) + fdt) < 1) stepRig(du.rig, O.girlDown, fdt, false, null); }
  const cp = api.camPos();
  O.cam.visible = O.camLabel.visible = !!cp; O.camLight.intensity = cp ? 0.6 : 0;
  if (cp) { O.cam.position.copy(V(cp.x, cp.y, 280)); O.camLight.position.copy(O.cam.position); O.cam.lookAt(V(p.x, p.y, 120)); O.camLabel.position.copy(V(cp.x, cp.y, 330)); O.camLed.material.color.setHex(Math.sin(performance.now() / 260) > 0 ? 0xff3030 : 0x601010); }
  for (const id in O.rl) {
    const o = O.rl[id], seen = api.rlSeen(id); o.grp.visible = !seen; if (seen) continue;
    const b = 0.5 + 0.5 * Math.sin(performance.now() / 700 + o.x), nearK = L.clamp(1.6 - Math.hypot(o.x - g.S.pl.x, o.y - g.S.pl.y) / 360, 0.6, 1.6);
    o.core.material.opacity = (0.45 + 0.3 * b) * Math.min(1, nearK); o.halo.material.opacity = (0.06 + 0.1 * b) * nearK; o.ring.material.opacity = (0.06 + 0.1 * b) * nearK;
    o.halo.scale.setScalar(0.9 + 0.25 * b);
  }
  if (O.bear) O.bear.visible = !api.bearTaken();
  // bolts, flash
  O.bolts.forEach((m, i) => { const b = S.bolts[i]; m.visible = !!b; m.userData.l.intensity = b ? 1.4 : 0; if (b) { m.position.copy(V(b.x, b.y, 120)); m.userData.l.position.copy(m.position); } });
  const fl = api.flashK(), FB = fl.kid && window.FXK && FXK.burstPoint && FXK.burstPoint();
  if (FB) { O.flash.intensity = fl.k * 1.5; O.flash.position.copy(FB); O.flash.distance = 12; }   // the Q flash: lit from the burst in front of the hands, softer so the bulb and the burst read (12-10)
  else { O.flash.intensity = fl.k * 6; if (fl.x !== undefined) O.flash.position.copy(V(fl.x, fl.y, 160)); O.flash.distance = (fl.r || 600) * 2 / 100; }
  // camera over the shoulder
  const c = Math.cos(yaw), s = Math.sin(yaw), want = VIEW.back;
  const now = performance.now(), cdt = Math.min(0.1, Math.max(0, (now - (camT || now)) / 1000)); camT = now;
  const side = Math.max(0, camBlock(p.x, p.y, -s, c, 60, 0) - 15), shT = Math.min(45, side);
  const tgt = Math.min(camBlock(p.x, p.y, -c, -s, want), camBlock(p.x - s * shT, p.y + c * shT, -c, -s, want));
  if (camBack === null) { camBack = tgt; camSh = shT; }
  camBack += (tgt - camBack) * (1 - Math.exp(-cdt * (tgt < camBack ? 16 : 2.5)));
  camSh += (shT - camSh) * (1 - Math.exp(-cdt * 8));
  const back = camBack, sh = camSh * Math.min(1, back / 200), hx = p.x - c * back, hy = p.y - s * back;
  camera.position.copy(V(hx - s * sh, hy + c * sh, 170 + Math.sin(pitch) * back * 0.9));
  camera.lookAt(V(p.x + c * 260 - s * sh, p.y + s * 260 + c * sh, 130 - Math.sin(pitch) * 260 * 0.9 + 60));
}
function camBlock(x, y, dx, dy, want, minD) {
  const boxes = [];
  for (const w of g.walls) if (w.h > 140) boxes.push(w);
  for (const o of g.gates || []) if (!L.gateOpen(g, o)) boxes.push(o);
  let best = want;
  for (const b of boxes) {
    let t0 = 0, t1 = best;
    for (const [o, d, lo, hi] of [[x, dx, b.x0, b.x1], [y, dy, b.y0, b.y1]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 1; t1 = 0; } continue; }
      let a = (lo - o) / d, e = (hi - o) / d; if (a > e) [a, e] = [e, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, e);
    }
    if (t0 <= t1) best = Math.min(best, t0);
  }
  return Math.max(minD === undefined ? 40 : minD, best < want ? best - 28 : want);
}
function aim(nx, ny) {   // screen point (NDC, default: crosshair at centre) -> the ground point under it; if it misses the ground, a point ahead along that ray
  const p = g.S.pl;
  ray.setFromCamera(new THREE.Vector2(nx || 0, ny || 0), camera);
  let tx, ty;
  if (ray.ray.intersectPlane(plane, hitV) && hitV.distanceTo(ray.ray.origin) < 40) { tx = hitV.x * 100; ty = hitV.z * 100; }
  else { const dx = ray.ray.direction.x, dz = ray.ray.direction.z, n = Math.hypot(dx, dz) || 1; tx = p.x + dx / n * 1300; ty = p.y + dz / n * 1300; }
  const d = Math.hypot(tx - p.x, ty - p.y);
  if (d < 60) return [p.x + Math.cos(yaw) * 60, p.y + Math.sin(yaw) * 60];
  if (d > 1300) { tx = p.x + (tx - p.x) / d * 1300; ty = p.y + (ty - p.y) / d * 1300; }
  return [tx, ty];
}
function render() {
  if (!scene) return;
  const w = innerWidth, h = innerHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  if (O.sky) O.sky.position.set(camera.position.x, 0, camera.position.z);
  renderer.render(scene, camera);
}
window.V3 = {
  build, sync, render, aim, dispose, target,
  get yaw() { return yaw; }, set yaw(v) { yaw = v; },
  // 12-08: was 0.0028 / 0.0022 (too fast). sens multiplies both; V3.sens = x in the console (localStorage "ashlight.sens" sets the start value).
  // Pointer-lock can report a huge jump on one event, so a single step is clamped.
  sens: +(localStorage.getItem("ashlight.sens") || 1),
  look(dx, dy) { const k = this.sens, c = v => L.clamp(v, -120, 120); yaw += c(dx) * 0.0009 * k; pitch = L.clamp(pitch + c(dy) * 0.00075 * k, 0.05, 1.1); },   // 12-10 l: x0.75 (was 0.0012 / 0.001)
  turn(v) { yaw += v; },
  dbgO() { return O; },
  get cam() { return camera; }, get scene() { return scene; }, get renderer() { return renderer; },   // for leveledit.js (12-03)
  dbgSkirt(on) { if (on !== undefined) SK.on = !!on; return SK; },
  // where a sim point (cm, h = height in cm) lands on screen: x, y in 0..1; behind = it is behind the camera
  toScreen(x, y, h) { const v = V(x, y, h || 0).project(camera); const behind = v.z > 1; return { x: (v.x + 1) / 2, y: (1 - v.y) / 2, behind }; },
  dbgShot(from, to) { camera.position.set(...from); camera.lookAt(...to); renderer.render(scene, camera); },
  get view() { return Object.keys(VIEWS).find(k => VIEWS[k] === VIEW); },
  RUNS, get run() { return RUN; }, setRun(k) { if (RUNS[k]) { RUN = k; localStorage.setItem("ashlight_run", k); } },
  RUNRATES, get runRate() { return RUNRATE; }, setRunRate(k) { if (RUNRATES[k]) { RUNRATE = +k; localStorage.setItem("ashlight_runrate", k); } },
  LAMPFOGS, get lampFog() { return LAMPFOG; }, setLampFog(k) { LAMPFOG = +k; localStorage.setItem("ashlight_lampfog", k); },
  setView(k) { VIEW = VIEWS[k]; localStorage.setItem("ashlight_view", k); camBack = null; camera.fov = VIEW.fov; camera.updateProjectionMatrix(); if (scene) { scene.fog.near = VIEW.fog[0]; scene.fog.far = VIEW.fog[1]; } },
  show(on) { canvas.style.display = on ? "block" : "none"; },
};
})();
