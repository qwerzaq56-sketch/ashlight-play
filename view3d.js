// 3D over-the-shoulder view for the story player (three.js r128). Same look and camera as the lab play view
// (Proto/lab/view.js: textured blocks, lamp point lights, shoulder camera that pulls in at walls), rebuilt per chapter.
// story.js owns the game; this file only builds meshes from the level and syncs them each frame.
(function () {
"use strict";
const L = window.Lab;
// 12-10: raised ground (level.terrain, set per build): every point drawn inside a rect is lifted by its h (ramp "s":
// h at the north edge down to 0 at the south edge), so buildings, lamps, people and the camera all stand on it
let TER = null;
const TH = (x, y) => { if (!TER) return 0; for (const r of TER) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r.ramp ? r.h * (r.y1 - y) / (r.y1 - r.y0) : r.h; return 0; };
const V = (x, y, z) => new THREE.Vector3(x / 100, ((z || 0) + TH(x, y)) / 100, y / 100);
const canvas = document.getElementById("gl");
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
      for (const [a, b] of B.links) {
        const ja = Math.floor(a / C), jb = Math.floor(b / C), wa = ja ? 1 : 0, wb = jb ? 1 : 0; if (!wa && !wb) continue;
        const d = SKV[3].subVectors(P[b], P[a]), L = d.length() || 1e-6, rl = E[a].distanceTo(E[b]), f = (L - rl) / L / (wa + wb);
        P[a].addScaledVector(d, f * wa); P[b].addScaledVector(d, -f * wb);
      }
      for (let k = C; k < B.N; k++) {
        const j = Math.floor(k / C);
        legs.forEach((L, li) => {
          const cl = B.clear[k][li] * sc; if (cl > 0.6) return;
          for (let s2 = 0; s2 < 2; s2++) {
            const a = L[s2], ab = SKV[3].subVectors(L[s2 + 1], a), t = THREE.MathUtils.clamp(SKV[2].subVectors(P[k], a).dot(ab) / ab.lengthSq(), 0, 1);
            const q = a.clone().addScaledVector(ab, t), d = P[k].clone().sub(q), dl = d.length(), cl2 = Math.min(cl, segDist(E[k], a, L[s2 + 1]));   // never push past the target itself
            if (dl < cl2 && dl > 1e-5) P[k].copy(q).addScaledVector(d, cl2 / dl);
          }
        });
        if (TW) {   // twist limit: angle round the body's axis between the point and its target, clamped to +-TW (radius kept)
          const ox = RC[j][0], oz = RC[j][1], px = P[k].x - ox, pz = P[k].z - oz, ex = E[k].x - ox, ez = E[k].z - oz;
          let d = Math.atan2(pz, px) - Math.atan2(ez, ex); d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
          if (Math.abs(d) > TW) { const q = -(d - Math.sign(d) * TW), cq = Math.cos(q), sq = Math.sin(q); P[k].x = ox + px * cq - pz * sq; P[k].z = oz + px * sq + pz * cq; }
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
  L.v = Math.max(-K[4], Math.min(K[4], L.v)); L.a += L.v * h;
  if (!L.d) { L.d = L.bones.map(() => null); L.res = L.bones.map(() => new THREE.Quaternion()); }
  L.bones.forEach((b, i) => {
    // the clip may not key these bones: then last frame's turn is still on them, so take it off before adding this one
    if (L.d[i] && b.quaternion.equals(L.res[i])) b.quaternion.premultiply(L.d[i].invert());
    L.d[i] = null;
    if (Math.abs(L.a) < 1e-3) return;
    // world-up rotation turned into the bone's own frame: parent^-1 * R * parent
    b.parent.getWorldQuaternion(LOOKQ[1]); LOOKQ[0].setFromAxisAngle(UPV, L.a * L.w[i]);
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
  const p = grp.position, sp = r.last ? Math.hypot(p.x - r.last.x, p.z - r.last.z) / Math.max(dt, 1e-3) : 0;
  r.last = { x: p.x, z: p.z };
  const M = MODELS[r.k], cl = CLIPS[r.k] || {};
  for (const n in cl) if (!r.acts[n]) r.acts[n] = r.mixer.clipAction(cl[n]);
  const stand = mood && r.acts[mood] ? mood : r.acts.idle ? "idle" : "walk";
  const runN = !running ? null : r.acts[running] ? running : r.acts.run ? "run" : null;
  const isRun = n => n.startsWith("run");
  const want = sp < 0.15 ? stand : runN || "walk";
  if (want !== r.cur) { const a = r.acts[want]; a.reset(); a.play(); r.acts[r.cur].crossFadeTo(a, want === "walk" || isRun(want) ? 0.2 : 0.4, false); r.cur = want; }
  const a = r.acts[r.cur], moving = r.cur === "walk" || isRun(r.cur);
  if (sp < 0.15 && r.cur === "walk") { a.time = 0; a.timeScale = 0; }
  else a.timeScale = !moving ? ((M.clipRate || {})[r.cur] || 1) : isRun(r.cur) ? Math.min(2.2, sp / ((M.runNat || {})[r.cur] || 3.2)) * (r.k === "kid" ? RUNRATE : 1) : Math.min(2.2, sp / M.nat);
  r.mixer.update(dt);
  if (M.plant) plantRig(r, grp, dt, !moving);
  if (r.k === "kid") feet(r, grp, dt, moving && a.timeScale > 0, isRun(r.cur));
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
function plantRig(r, grp, dt, standing) {
  const tgt = grp.rotation.y;
  if (r.yaw === undefined || !standing) {
    r.yaw = r.yaw === undefined ? tgt : r.yaw + L.angDiff(tgt, r.yaw) * Math.min(1, dt * 14); r.turning = false; r.plant = null;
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
  if (!standing) return;
  if (!r.legs) r.legs = ["l", "r"].map(s => ({ th: r.obj.getObjectByName("thigh_" + s), ca: r.obj.getObjectByName("calf_" + s), ft: r.obj.getObjectByName("foot_" + s) })).filter(g => g.th && g.ca && g.ft);
  if (r.legs.length < 2) return;
  // where the clip puts each foot now (its "home" under the turned body), and its rotation there
  const home = r.legs.map(g => ({ p: g.ft.getWorldPosition(new THREE.Vector3()), q: g.ft.getWorldQuaternion(new THREE.Quaternion()) }));
  if (!r.plant) r.plant = r.legs.map((g, i) => ({ p: home[i].p.clone(), yaw: r.yaw, step: null }));
  const P = r.plant, k = r.turning ? 1 : TURN.settle;
  if (!P.some(f => f.step)) {   // start a step with the foot that is furthest off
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
    legIK(r.legs[i], T, IKQ[3].setFromAxisAngle(UPV, L.angDiff(fy, r.yaw)).multiply(h.q).clone());
  });
}
// 12-08 a jump scrubbed by its progress u (0..1, from the crouch to the landing): MODELS[k].jumpWin is the part of
// the jump clip (seconds) that u maps onto. Until the clip loads, the run clip frozen mid-stride stands in.
function jumpRig(r, u, dt) {
  const cl = CLIPS[r.k] || {}; for (const n in cl) if (!r.acts[n]) r.acts[n] = r.mixer.clipAction(cl[n]);
  const want = r.acts.jump ? "jump" : r.acts.run ? "run" : "walk";
  if (want !== r.cur) { const a = r.acts[want]; a.reset(); a.play(); r.acts[r.cur].crossFadeTo(a, 0.08, false); r.cur = want; }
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

// ---------- build one chapter ----------
function build(game, chapter, api) {
  dispose(); g = game; ch = chapter; TER = (g.lv && g.lv.terrain || []).map(r => g.lv.X ? Object.assign({}, r, { x0: g.lv.X(r.x0), x1: g.lv.X(r.x1), y0: g.lv.Y(r.y0), y1: g.lv.Y(r.y1) }) : r);   // into the widened map's frame, like the walls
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
  for (const w of g.walls) { const src = (g.lv.walls || [])[w.i]; if (src && src[6] === "car") { w.car = true; w.carCol = src[7]; } }
  const WIN = { m1: 0.6, m12: 0.22, m14: 0.1 }, dOpt = { add, V, chap: chapter.id, size: lv.size, walls: g.walls.filter(w => !bank.has(w)), winLit: WIN[chapter.id] !== undefined ? WIN[chapter.id] : 0.14 }, dressed = window.TOWN ? TOWN.dress(dOpt) : new Set();
  O.sky = window.TOWN && TOWN.skyline ? add(TOWN.skyline()) : null;
  O.litWins = dOpt.litWins; O.litK = -1;
  for (const w of bank) { texBox(w.x0, w.y0, w.x1, w.y1, w.h, 0x55524a, "wall"); boxMesh(w.x0, w.y0, w.x1, w.y1, w.h, w.h + 14, lam(0x2c3a26)); }
  for (const w of g.walls) {
    if (dressed.has(w) || bank.has(w)) continue;
    const col = { wall: 0x3a3d48, hedge: 0x24382a, fence: 0x6c7380, low: 0x4b4438, phantom: 0x3a3d48, glass: 0x7fa6c8 }[w.kind] || 0x3a3d48;
    if (w.kind === "fence") { boxMesh(w.x0, w.y0, w.x1, w.y1, 0, w.h, new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 0.35, depthWrite: false })); boxMesh(w.x0, w.y0, w.x1, w.y1, w.h - 6, w.h, lam(col)); }
    else if (w.kind === "water") boxMesh(w.x0, w.y0, w.x1, w.y1, 0, 4, new THREE.MeshLambertMaterial({ color: 0x10223a, emissive: 0x08162a, emissiveIntensity: 0.6 }));
    else if (w.kind === "glass") boxMesh(w.x0, w.y0, w.x1, w.y1, 0, w.h, new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false }));
    else texBox(w.x0, w.y0, w.x1, w.y1, w.h, col, w.kind === "low" || w.kind === "hedge" ? w.kind : "wall");
  }
  // house windows (story decor): a warm pane on the wall face nearest the road
  for (const [wx, wy] of chapter.windows || []) {
    const x = g.lv.X(wx * 30), y = g.lv.Y(wy * 30), m = boxMesh(x - 35, y - 4, x + 35, y + 4, 150, 215, lam(0x302a20, 0xffc070, 1.1)); O.windows.push({ m, wx });
  }
  for (const l of lv.lamps || []) {
    const o = {}, col = l.kind === "dead" ? 0x8fc8ff : 0xffd27a, h = l.h || 300;
    const pw = l.big ? 12 : 7;
    // art pass: town3d.js draws the lamp (pole off to the side, arm, globe over the lamp's point); else the plain pole
    let gr = 0;
    if (window.TOWN && TOWN.lamp) {
      const free = (x, y) => !g.walls.some(w => x > w.x0 - 30 && x < w.x1 + 30 && y > w.y0 - 30 && y < w.y1 + 30);
      let best = [1, 0], bd = -1, room = 600;   // put the pole toward the nearest wall, the globe out over the street
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { let d = 0; while (d < 600 && free(l.x - dx * d, l.y - dy * d)) d += 20; const sc = d < 600 ? 600 - d : 0; if (sc > bd) { bd = sc; best = [dx, dy]; room = d; } }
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
    o.disc = flat(new THREE.CircleGeometry((l.r || 240) / 100, 48), basic(col, 0.06), l.x, l.y, 1.5);
    o.ring = flat(new THREE.RingGeometry((l.r || 240) / 100 - 0.05, (l.r || 240) / 100, 64), basic(col, 0.3), l.x, l.y, 2);
    o.col = col; O.lamps[l.id] = o;
  }
  for (const s of lv.slots || []) {
    boxMesh(s.x - 25, s.y - 25, s.x + 25, s.y + 25, 0, 120, lam(0x3a3f4a));
    const lm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.22), lam(0x222222, 0xffa040, 0)); lm.position.copy(V(s.x, s.y, 128)); add(lm);
    label(s.name ? "배전함 · " + s.name : "배전함", s.x, s.y, 180, { size: 0.2 }); O.slots[s.id] = lm;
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
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.08), lam(0x7a5a2a, 0xffa040, 0.7)); m.position.copy(V(p.x, p.y, 12)); add(m); O.picks[p.id] = m;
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
  { const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.22), lam(0x3a3f4c)); O.cam.add(b); O.camLed = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), basic(0xff3030)); O.camLed.position.set(0, -0.02, 0.13); O.cam.add(O.camLed); O.camLight = new THREE.PointLight(0xff3030, 0.6, 2.5, 1.5); O.cam.add(O.camLight); }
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
  O.bolts = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), basic(0xfff1c0)); const l = new THREE.PointLight(0xffe7a8, 1.4, 4, 1.4); m.add(l); add(m); m.visible = false; return m; });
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
    const o = O.lamps[l.id], on = L.lampOn(g, l);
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
  for (const s of lv.slots || []) O.slots[s.id].material.emissiveIntensity = S.slots[s.id] ? 1.2 : 0.05;
  for (const o of g.gates) {
    const G = O.gates[o.id];
    if (G.shutter) { const want = L.gateOpen(g, o) ? 0.08 : G.h / 100; G.shutter.scale.y += (want - G.shutter.scale.y) * Math.min(1, dt * 1.6); }
    else G.visible = !L.gateOpen(g, o);
  }
  for (const k of lv.pickups || []) O.picks[k.id].visible = S.picks[k.id] > 0;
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
      if (!dying) lookAround(o.rig, fdt, c.mode);
      if (o.fx) FXC.step(o.rig.wrap, fdt);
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
      stepRig(ud.rig, O.pl, fdt, p.running ? (chased ? "run_look" : RUN) : false, near ? "scared" : api.weak() ? "sad" : null); ud.rig.obj.updateMatrixWorld(true);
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
    O.girl.rotation.y = mv > 0.5 ? -Math.atan2(gp.y - lp.y, gp.x - lp.x) : -Math.atan2(p.y - gp.y, p.x - gp.x);
    // 12-08: mid-jump (gp.ju, story.js girlFollow) the jump clip is scrubbed by the jump's progress; waiting at the
    // edge of her light she waves the player over
    if (gu.rig) { if (gp.ju != null) jumpRig(gu.rig, gp.ju, fdt); else stepRig(gu.rig, O.girl, fdt, gsp > 1.9 ? "run" : false, gp.wait ? "wave" : null); }
    O.girlLight.position.copy(V(gp.x, gp.y, 160)); O.girlLabel.position.copy(V(gp.x, gp.y, 160)); }
  if (O.girlDown) { const du = O.girlDown.userData; dressGirl(O.girlDown);   // fallen: settle into the idle pose for a second, then hold still
    if (du.rig && (du.st = (du.st || 0) + fdt) < 1) stepRig(du.rig, O.girlDown, fdt, false, null); }
  const cp = api.camPos();
  O.cam.visible = O.camLabel.visible = !!cp;
  if (cp) { O.cam.position.copy(V(cp.x, cp.y, 280)); O.cam.lookAt(V(p.x, p.y, 120)); O.camLabel.position.copy(V(cp.x, cp.y, 330)); O.camLed.material.color.setHex(Math.sin(performance.now() / 260) > 0 ? 0xff3030 : 0x601010); }
  for (const id in O.rl) {
    const o = O.rl[id], seen = api.rlSeen(id); o.grp.visible = !seen; if (seen) continue;
    const b = 0.5 + 0.5 * Math.sin(performance.now() / 700 + o.x), nearK = L.clamp(1.6 - Math.hypot(o.x - g.S.pl.x, o.y - g.S.pl.y) / 360, 0.6, 1.6);
    o.core.material.opacity = (0.45 + 0.3 * b) * Math.min(1, nearK); o.halo.material.opacity = (0.06 + 0.1 * b) * nearK; o.ring.material.opacity = (0.06 + 0.1 * b) * nearK;
    o.halo.scale.setScalar(0.9 + 0.25 * b);
  }
  if (O.bear) O.bear.visible = !api.bearTaken();
  // bolts, flash
  O.bolts.forEach((m, i) => { const b = S.bolts[i]; m.visible = !!b; if (b) m.position.copy(V(b.x, b.y, 120)); });
  const fl = api.flashK(); O.flash.intensity = fl.k * 6; if (fl.x !== undefined) O.flash.position.copy(V(fl.x, fl.y, 160)); O.flash.distance = (fl.r || 600) * 2 / 100;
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
  build, sync, render, aim, dispose,
  get yaw() { return yaw; }, set yaw(v) { yaw = v; },
  // 12-08: was 0.0028 / 0.0022 (too fast). sens multiplies both; V3.sens = x in the console (localStorage "ashlight.sens" sets the start value).
  // Pointer-lock can report a huge jump on one event, so a single step is clamped.
  sens: +(localStorage.getItem("ashlight.sens") || 1),
  look(dx, dy) { const k = this.sens, c = v => L.clamp(v, -120, 120); yaw += c(dx) * 0.0012 * k; pitch = L.clamp(pitch + c(dy) * 0.001 * k, 0.05, 1.1); },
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
