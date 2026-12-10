// 12-10 creature hit / death fx (test: fx_creature.html). From the concept art: a violet light beam strikes the shadow,
// white-hot burst at the impact with orange sparks; on death the body breaks from the impact point outward into black
// shards and violet-black smoke blown along the beam, with a violet glowing edge where it breaks.
// Standalone: not wired into view3d yet. Uses window.THREE (r128).
//   FXC.init(scene)                      once
//   FXC.attach(root)                     once per creature (clones and patches its materials)
//   FXC.hit(root, P, D, {src})           P impact point (world), D beam direction (unit), src beam start
//   FXC.die(root, P, D, {src})           the killing hit, then the break-up
//   FXC.reset(root)                      stand it back up
//   FXC.update(dt, camera)               every frame; FXC.shake is the current camera shake (m)
(function () {
const T = THREE;
// colours (linear): smoke = the dark body smoke, edge = the violet of the breaking edge, glowing flakes and the faint wisps
const COL = { smoke: new T.Color(0.037, 0.022, 0.057), edge: new T.Color(0.42, 0.3, 0.58) };
const CFG = { burn: 3.0, shards: 1500, glow: 260, smoke: 140, wisps: 60, embers: 60, hitR: 0.24, hitHeal: 1.4, hitShards: 90, hitSmoke: 10 };
const IH = (x, y, z) => { let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; h = (h ^ (h >>> 16)) >>> 0; return (h & 65535) / 65535; };
const SN = (x, y, z) => { const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), sm = t => t * t * (3 - 2 * t), fx = sm(x - ix), fy = sm(y - iy), fz = sm(z - iz), L = (a, b, t) => a + (b - a) * t;
  const c = (a, b, d) => IH(ix + a, iy + b, iz + d);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), fx), L(c(0, 1, 0), c(1, 1, 0), fx), fy), L(L(c(0, 0, 1), c(1, 0, 1), fx), L(c(0, 1, 1), c(1, 1, 1), fx), fy), fz); };
const HASH = (x, y, z) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 45.164) * 43758.5453; return s - Math.floor(s); };
const rnd = (a, b) => a + Math.random() * (b - a);
const V = () => new T.Vector3();
function rsphere(v = V()) { do v.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)); while (v.lengthSq() > 1 || v.lengthSq() < 1e-4); return v; }

// --- the break-up order: the same number in GLSL and JS, so shards leave where the body opens ---
const GLSL_KEY = `
uniform vec3 uP; uniform vec3 uD; uniform float uR; uniform float uHit; uniform float uOn; uniform vec3 uHP; uniform float uHR; varying vec3 vDW; varying vec3 vOP; uniform mat4 uRootInv;
uniform float uStun; uniform float uT; uniform float uSeal; uniform vec3 uEdge;
float fxH(vec3 c) { return fract(sin(dot(c, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
float fxN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fxH(i), fxH(i + vec3(1.0, 0.0, 0.0)), f.x), mix(fxH(i + vec3(0.0, 1.0, 0.0)), fxH(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(fxH(i + vec3(0.0, 0.0, 1.0)), fxH(i + vec3(1.0, 0.0, 1.0)), f.x), mix(fxH(i + vec3(0.0, 1.0, 1.0)), fxH(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z); }
float fxI(ivec3 c) { uint h = uint(c.x) * 73856093u ^ uint(c.y) * 19349663u ^ uint(c.z) * 83492791u; h = (h ^ (h >> 13u)) * 1274126177u; h ^= h >> 16u; return float(h & 65535u) / 65535.0; }
float fxS(vec3 p) { vec3 fi = floor(p), f = p - fi; f = f * f * (3.0 - 2.0 * f); ivec3 i = ivec3(fi);
  return mix(mix(mix(fxI(i), fxI(i + ivec3(1, 0, 0)), f.x), mix(fxI(i + ivec3(0, 1, 0)), fxI(i + ivec3(1, 1, 0)), f.x), f.y),
             mix(mix(fxI(i + ivec3(0, 0, 1)), fxI(i + ivec3(1, 0, 1)), f.x), mix(fxI(i + ivec3(0, 1, 1)), fxI(i + ivec3(1, 1, 1)), f.x), f.y), f.z); }
// p in the creature's own frame, so the breaking edge rides with the body as it is pushed
float fxKey(vec3 p) { p = (uRootInv * vec4(p, 1.0)).xyz; vec3 q = p - uP; return 1.3 - dot(q, uD) + 0.12 * abs(q.y) + 0.5 * fxS(p * 3.5) + 0.25 * fxS(p * 9.0); }
float fxHole(vec3 p) { p = (uRootInv * vec4(p, 1.0)).xyz; return length(p - uHP) + 0.16 * fxS(p * 9.0) - uHR; }`;
function key(p, P, D) {
  const q = p.clone().sub(P);
  return 1.3 - q.dot(D) + 0.12 * Math.abs(q.y) + 0.5 * SN(p.x * 3.5, p.y * 3.5, p.z * 3.5) + 0.25 * SN(p.x * 9, p.y * 9, p.z * 9);
}
const radius = t => 0.45 + 2.6 * Math.pow(Math.max(0, t) / CFG.burn, 1.25);          // broken up to this key at time t
const timeOf = k => CFG.burn * Math.pow(Math.max(0, (k - 0.45) / 2.6), 1 / 1.25);

function patch(m, U) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, rd) => {
    if (prev) prev.call(m, sh, rd);
    Object.assign(sh.uniforms, U);
    // stunned: the body ripples like smoke in a draught (world-space, so the same size on any model)
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vDW; varying vec3 vOP; uniform float uStun; uniform float uT;")
      .replace("#include <project_vertex>", `#include <project_vertex>
  vDW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vOP = mat3(modelMatrix) * position;   // rest pose, world-sized but riding on the body: patterns stick to the cloth
  if (uStun > 0.001) {
    float ph = vOP.y * 4.5 - uT * 2.6;
    vDW += vec3(sin(ph + vOP.z * 3.0), 0.35 * sin(ph * 1.4 + vOP.x * 2.0), cos(ph * 0.8 + vOP.x * 3.0)) * 0.03 * uStun;
    gl_Position = projectionMatrix * viewMatrix * vec4(vDW, 1.0);
  }`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + GLSL_KEY)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        float fxk = uOn > 0.5 ? fxKey(vDW) - uR : 9.0; if (fxk < 0.0) discard;
        float fxh = uHR > 0.0 ? fxHole(vDW) : 9.0; if (fxh < 0.0) discard;
        float fxs = 9.0; if (uStun > 0.001) { fxs = fxN(vOP * 5.0 + vec3(0.0, -uT * 1.1, uT * 0.4)) * 0.75 + fxN(vOP * 13.0 - vec3(0.0, uT * 1.7, 0.0)) * 0.25 - uStun * 0.33; if (fxs < 0.0) discard; }`)
      .replace("#include <dithering_fragment>", `#include <dithering_fragment>
        float fxe = min(fxk, fxh);
        gl_FragColor.rgb *= mix(0.1, 1.0, smoothstep(0.0, 0.35, fxe));
        gl_FragColor.rgb += uEdge * 0.9 * smoothstep(0.05, 0.0, fxe);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.03, 0.02, 0.045), uStun * 0.35 + 0.7 * smoothstep(0.16, 0.0, fxs));
        gl_FragColor.rgb += uEdge * 0.075 * smoothstep(0.1, 0.0, fxs);
        gl_FragColor.rgb += uEdge * uSeal * 0.045;
        gl_FragColor.rgb += uEdge * uHit * 0.36 * exp(-6.0 * length((uRootInv * vec4(vDW, 1.0)).xyz - uHP));`);
  };
  const k0 = prevKey(); m.customProgramCacheKey = () => k0 + "|fxc";
  m.needsUpdate = true;
}

// --- textures, drawn once ---
function tex(draw, s) { const c = document.createElement("canvas"); c.width = c.height = s; draw(c.getContext("2d"), s); return new T.CanvasTexture(c); }
let TX = null;
function textures() {
  if (TX) return TX;
  TX = {};
  TX.flash = tex((g, s) => {
    const h = s / 2, gr = g.createRadialGradient(h, h, 0, h, h, h);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.1, "rgba(255,245,255,0.95)"); gr.addColorStop(0.3, "rgba(200,130,255,0.45)"); gr.addColorStop(1, "rgba(90,30,180,0)");
    g.fillStyle = gr; g.fillRect(0, 0, s, s); g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + rnd(-0.15, 0.15), L = h * (i % 2 ? rnd(0.45, 0.7) : rnd(0.85, 1)); g.save(); g.translate(h, h); g.rotate(a);
      const lg = g.createLinearGradient(0, 0, L, 0); lg.addColorStop(0, "rgba(255,255,255,0.95)"); lg.addColorStop(1, "rgba(200,140,255,0)");
      g.fillStyle = lg; g.beginPath(); g.moveTo(0, -s * 0.016); g.lineTo(L, 0); g.lineTo(0, s * 0.016); g.fill(); g.restore(); }
  }, 256);
  TX.flake = tex((g, s) => {
    const h = s / 2, n = 22; g.filter = "blur(" + (s / 40) + "px)"; g.fillStyle = "#fff"; g.beginPath();
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, r = h * (0.5 + 0.28 * Math.sin(a * 3 + 1.3) * Math.cos(a * 2) + rnd(-0.12, 0.12)); g[i ? "lineTo" : "moveTo"](h + Math.cos(a) * r, h + Math.sin(a) * r * 0.8); }
    g.fill(); g.globalCompositeOperation = "destination-out";
    for (let i = 0; i < 7; i++) { const a = rnd(0, 6.28), d = rnd(0.1, 0.55) * h, r = rnd(0.04, 0.1) * s; g.beginPath(); g.arc(h + Math.cos(a) * d, h + Math.sin(a) * d * 0.8, r, 0, 6.28); g.fill(); }
  }, 64);
  TX.smoke = [0, 1, 2, 3].map(() => tex((g, s) => {
    for (let i = 0; i < 30; i++) { const r = s * rnd(0.06, 0.22), a = rnd(0, 6.28), d = rnd(0, s * 0.26), x = s / 2 + Math.cos(a) * d, y = s / 2 + Math.sin(a) * d * 0.7;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, "rgba(255,255,255,0.2)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, s, s); }
  }, 128));
  TX.beam = tex((g, s) => {
    const gr = g.createLinearGradient(0, 0, 0, s);
    [[0, "rgba(110,40,255,0)"], [0.28, "rgba(160,90,255,0.45)"], [0.44, "rgba(235,205,255,1)"], [0.5, "rgba(255,255,255,1)"], [0.56, "rgba(235,205,255,1)"], [0.72, "rgba(160,90,255,0.45)"], [1, "rgba(110,40,255,0)"]]
      .forEach(([o, c]) => gr.addColorStop(o, c));
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }, 64);
  TX.dot = tex((g, s) => { const h = s / 2, gr = g.createRadialGradient(h, h, 0, h, h, h); gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.4, "rgba(255,255,255,0.5)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, s, s); }, 32);
  return TX;
}

// --- pools ---
let S = null;
const FXC = { CFG, COL, shake: 0 };
// colour pickers give sRGB hex; smoke already in the air takes the new colour too
FXC.getColor = name => "#" + COL[name].clone().convertLinearToSRGB().getHexString();
FXC.setColor = function (name, hex) {
  const old = COL[name].clone(); COL[name].set(hex).convertSRGBToLinear();
  if (!S) return;
  for (const sm of S.smokes) if (sm.wisp === (name === "edge")) {
    const c = sm.o.material.color, base = name === "edge" ? old.clone().multiplyScalar(0.45) : old, k = (c.r + c.g + c.b) / Math.max(1e-4, base.r + base.g + base.b);
    c.copy(COL[name]).multiplyScalar(name === "edge" ? 0.45 * k : k);
  }
  if (name === "edge") for (const g of S.glows) g.c.copy(COL.edge).multiplyScalar(rnd(1.0, 1.3));
};
FXC.init = function (scene) {
  const X = textures();
  S = { scene, roots: [], sparks: [], embers: [], shards: [], glows: [], smokes: [], flashes: [], beams: [] };
  // sparks: streaks as line segments, additive (black = invisible)
  const NS = 500, sg = new T.BufferGeometry();
  sg.setAttribute("position", new T.BufferAttribute(new Float32Array(NS * 6), 3)); sg.setAttribute("color", new T.BufferAttribute(new Float32Array(NS * 6), 3));
  S.sparkObj = new T.LineSegments(sg, new T.LineBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  S.sparkObj.frustumCulled = false; S.sparkObj.renderOrder = 3; S.NS = NS; scene.add(S.sparkObj);
  // embers: soft points
  const NE = 400, eg = new T.BufferGeometry();
  eg.setAttribute("position", new T.BufferAttribute(new Float32Array(NE * 3), 3)); eg.setAttribute("color", new T.BufferAttribute(new Float32Array(NE * 3), 3));
  S.emberObj = new T.Points(eg, new T.PointsMaterial({ size: 0.05, map: X.dot, vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  S.emberObj.frustumCulled = false; S.NE = NE; scene.add(S.emberObj);
  // shards: flat jagged flakes, dark; a few with a violet glow
  const shardGeo = () => { const n = 5 + (Math.random() * 3 | 0), pts = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + rnd(-0.3, 0.3), r = rnd(0.35, 1); pts.push(Math.cos(a) * r, Math.sin(a) * r * rnd(0.5, 1)); }
    const p = [0, 0, 0]; for (let i = 0; i < n; i++) p.push(pts[i * 2], pts[i * 2 + 1], rnd(-0.08, 0.08));
    const idx = []; for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + (i + 1) % n);
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const NSH = 2400, NG = 520;
  const quad = new T.PlaneGeometry(1, 1);
  S.shardObj = new T.InstancedMesh(quad, new T.MeshBasicMaterial({ color: 0xffffff, map: X.flake, transparent: true, depthWrite: false, side: T.DoubleSide }), NSH);
  S.glowObj = new T.InstancedMesh(quad, new T.MeshBasicMaterial({ color: 0xffffff, map: X.dot, side: T.DoubleSide, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }), NG);
  S.shardObj.renderOrder = 1;
  for (const [o, n] of [[S.shardObj, NSH], [S.glowObj, NG]]) {
    const z = new T.Matrix4().makeScale(0, 0, 0), c = new T.Color(0, 0, 0);
    for (let i = 0; i < n; i++) { o.setMatrixAt(i, z); o.setColorAt(i, c); }
    o.instanceMatrix.setUsage(T.DynamicDrawUsage); o.frustumCulled = false; o.count = n; scene.add(o);
  }
  S.NSH = NSH; S.NG = NG;
  S.light = new T.PointLight(0xb07cff, 0, 5, 2); scene.add(S.light);
  S.glowLight = new T.PointLight(0x9a5cff, 0, 6, 1.4); scene.add(S.glowLight);
};

FXC.attach = function (root, opt = {}) {
  const U = { uP: { value: V() }, uD: { value: new T.Vector3(1, 0, 0) }, uR: { value: -9 }, uHit: { value: 0 }, uOn: { value: 0 }, uHP: { value: V() }, uHR: { value: 0 }, uStun: { value: 0 }, uT: { value: 0 }, uSeal: { value: 0 }, uRootInv: { value: new T.Matrix4() }, uEdge: { value: COL.edge } };
  const meshes = [];
  root.traverse(o => { if (o.isMesh && o.material && !o.userData.fxSkip) { if (!opt.inPlace) o.material = o.material.clone(); patch(o.material, U); meshes.push(o); } });
  const bone = n => { let o = null; root.traverse(x => { if (!o && x.isBone && x.name === n) o = x; }); return o; };
  const chain = (ns, ws) => ns.map((n, i) => ({ b: bone(n), w: ws[i], last: null, d: null })).filter(e => e.b);
  const bb = new T.Box3().setFromObject(root);
  const f = root.userData.fxc = { U, meshes, hitT: 9, hitK: 0, dead: null, home: root.position.clone(), homeYaw: root.rotation.y, H: Math.max(0.5, bb.max.y - bb.min.y),
    R: { spine: chain(["spine_01", "spine_02", "spine_03", "spine_04", "spine_05"], [0.1, 0.13, 0.16, 0.18, 0.18]),
         head: chain(["neck_01", "neck_02", "head"], [0.18, 0.22, 0.3]), arms: chain(["upperarm_l", "upperarm_r"], [1, 1]),
         b: 0, bv: 0, h: 0, hv: 0, a: 0, av: 0, A: new T.Vector3(1, 0, 0), Dh: new T.Vector3(0, 0, 1),
         kv: V(), air: false, stun: 0, dz: 0, t: 0, y: 0, yv: 0, ry: 0 }, animK: 1, move: opt.move !== false, manual: !!opt.manual };
  S.roots.push(root);
  return f;
};

// --- one-shot pieces ---
function beam(src, P, k) {
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array(12), 3));
  g.setAttribute("uv", new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const m = new T.MeshBasicMaterial({ map: textures().beam, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, side: T.DoubleSide });
  const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 4; S.scene.add(o);
  const side = [];   // a few thin rays around the main one
  S.beams.push({ o, a: src.clone(), b: P.clone(), w: 0.2 * k, t: 0, life: 0.38, main: true });
  for (let i = 0; i < 3; i++) {
    const off = rsphere().multiplyScalar(0.25 * k);
    const o2 = new T.Mesh(g.clone(), m.clone()); o2.frustumCulled = false; S.scene.add(o2);
    S.beams.push({ o: o2, a: src.clone().add(off.clone().multiplyScalar(2.5)), b: P.clone().add(off.multiplyScalar(0.3)), w: rnd(0.03, 0.07) * k, t: -rnd(0, 0.06), life: rnd(0.2, 0.35) });
  }
}
function flash(P, k) {
  const m = new T.SpriteMaterial({ map: textures().flash, blending: T.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, color: new T.Color(1.6, 1.4, 1.8) });
  const o = new T.Sprite(m); o.position.copy(P); o.renderOrder = 5; S.scene.add(o);
  m.rotation = rnd(0, 6.28); S.flashes.push({ o, t: 0, life: 0.24 * k, size: 1.25 * k });
  const m2 = m.clone(); m2.map = textures().dot; m2.color = new T.Color(0.8, 0.45, 1.5); const o2 = new T.Sprite(m2); o2.position.copy(P); S.scene.add(o2);
  S.flashes.push({ o: o2, t: 0, life: 0.4 * k, size: 1.8 * k, soft: true });
}
function spark(P, dir, sp, hot) {
  if (S.sparks.length >= S.NS) return;
  S.sparks.push({ p: P.clone(), v: dir.multiplyScalar(sp), t: 0, life: rnd(0.22, 0.6), violet: !hot && Math.random() < 0.3 });
}
function ember(P, v, life) { if (S.embers.length < S.NE) S.embers.push({ p: P.clone(), v, t: 0, life, ph: rnd(0, 6.28) }); }
function shard(P, v, glow, size, life) {
  const L = glow ? S.glows : S.shards, N = glow ? S.NG : S.NSH; if (L.length >= N) return;
  const tone = rnd(0.012, 0.05);
  L.push({ p: P.clone(), v, a: rnd(0, 6.28), w: rnd(-1.6, 1.6), asp: rnd(0.45, 1), fl: rnd(1.5, 3.5), ph: rnd(0, 6.28), t: 0, life, s: glow ? size * 1.6 : size * 2.3,
           c: glow ? COL.edge.clone().multiplyScalar(rnd(1.0, 1.3)) : new T.Color(tone * 1.1, tone * 0.85, tone * 1.35) });
}
function smoke(P, v, wisp, size, life) {
  const X = textures(), m = new T.SpriteMaterial({ map: X.smoke[Math.random() * 4 | 0], transparent: true, depthWrite: false, opacity: 0,
    color: wisp ? COL.edge.clone().multiplyScalar(0.45) : COL.smoke.clone().multiplyScalar(rnd(0.65, 1.35)), blending: wisp ? T.AdditiveBlending : T.NormalBlending });
  m.rotation = rnd(0, 6.28); const o = new T.Sprite(m); o.position.copy(P); o.renderOrder = wisp ? 2 : 1; S.scene.add(o);
  S.smokes.push({ o, v, t: 0, life, size, wisp, spin: rnd(-0.6, 0.6), peak: wisp ? 0.22 : rnd(0.6, 0.85) });
}

function burst(P, D, k, nSparks, nChips, nPuff) {
  for (let i = 0; i < nSparks; i++) {
    const back = Math.random() < 0.45, dir = rsphere().normalize().addScaledVector(D, back ? -1.1 : 0.7).normalize();
    spark(P, dir, rnd(3, 10) * k, Math.random() < 0.7);
  }
  for (let i = 0; i < nChips; i++) shard(P.clone().add(rsphere().multiplyScalar(0.12)), rsphere().multiplyScalar(1.5).addScaledVector(D, rnd(0.5, 3)).add(new T.Vector3(0, rnd(0.3, 1.2), 0)), Math.random() < 0.25, rnd(0.015, 0.04), rnd(0.5, 1.1));
  for (let i = 0; i < nPuff; i++) smoke(P.clone().add(rsphere().multiplyScalar(0.15)), D.clone().multiplyScalar(rnd(0.4, 1.4)).add(new T.Vector3(0, rnd(0.1, 0.4), 0)), i % 3 === 0, rnd(0.35, 0.8) * k, rnd(0.8, 1.6));
}

// points on the body surface as it is posed now (skinned), optionally only those near a point
function samples(f, n, near, r) {
  const verts = f.meshes.map(m => m.geometry.attributes.position.count), tot = verts.reduce((a, b) => a + b, 0), out = [], v = V();
  for (let tries = 0; out.length < n && tries < n * (near ? 60 : 1); tries++) {
    let q = Math.random() * tot, i = 0; while (q >= verts[i]) q -= verts[i++];
    const m = f.meshes[i]; if (m.isSkinnedMesh) m.boneTransform(q | 0, v); else v.fromBufferAttribute(m.geometry.attributes.position, q | 0);
    v.applyMatrix4(m.matrixWorld); if (near && v.distanceTo(near) > r) continue; out.push(v.clone());
  }
  return out;
}
// a piece of the drift: flakes, smoke and a few embers leaving p, carried along D
function drift(p, D, kind, k = 1) {
  const v = D.clone().multiplyScalar(rnd(1.4, 4.4) * k).add(new T.Vector3(0, rnd(0.05, 0.55), 0)).add(rsphere().multiplyScalar(0.35));
  if (kind === "shard") shard(p, v, false, Math.random() < 0.14 ? rnd(0.08, 0.15) : rnd(0.018, 0.07), rnd(1.6, 3.2));
  else if (kind === "glow") shard(p, v.multiplyScalar(1.1), true, rnd(0.012, 0.04), rnd(0.7, 1.6));
  else if (kind === "smoke") smoke(p, D.clone().multiplyScalar(rnd(1.0, 2.8) * k).add(new T.Vector3(0, rnd(0.05, 0.35), 0)), false, rnd(0.5, 1.2), rnd(2.0, 3.8));
  else if (kind === "wisp") smoke(p, D.clone().multiplyScalar(rnd(1.4, 3.4) * k).add(new T.Vector3(0, rnd(0.05, 0.3), 0)), true, rnd(0.4, 0.9), rnd(1.2, 2.2));
  else ember(p, v.multiplyScalar(0.5).add(new T.Vector3(0, 0.4, 0)), rnd(1.4, 2.8));
}

// a hit tears a piece out where the light lands: it flakes off and blows away, and the hole closes again
FXC.hit = function (root, P, D, opt = {}) {
  const f = root.userData.fxc; if (!f || f.dead) return;
  root.updateMatrixWorld(true);
  // damage builds up over hits (and wears off slowly): each new hit tears a bigger, looser piece off
  f.dmg = Math.min(3, (f.dmg || 0) + 1); const w = f.dmg - 1, m = 1 + 0.8 * w, hr = CFG.hitR * (1 + 0.2 * w);
  rootFrame(root, f.U.uRootInv.value); f.U.uHP.value.copy(P).applyMatrix4(f.U.uRootInv.value); f.hole = { t: 0, r: hr, heal: CFG.hitHeal * (1 + 0.4 * w) }; f.hitT = 0; f.hitK = 1;
  const nS = Math.round(CFG.hitShards * m), nM = Math.round(CFG.hitSmoke * m);
  const pts = samples(f, nS + nM + Math.round(8 * m), P, hr * 1.3);
  pts.forEach((p, i) => drift(p, D, i < nS ? (i % 6 ? "shard" : "glow") : i < nS + nM ? (i % 3 ? "smoke" : "wisp") : "ember", 0.7 * (1 + 0.2 * w)));
  push(f, D, 1, true, P, root);
};

// death: the body comes apart from the far (downwind) side towards the light, flakes and smoke streaming along D
FXC.die = function (root, P, D, opt = {}) {
  const f = root.userData.fxc; if (!f || f.dead) return;
  root.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(root), c = box.getCenter(V());
  const Dh = D.clone().setY(D.y * 0.3).normalize();
  const inv = rootFrame(root, f.U.uRootInv.value), cL = c.clone().applyMatrix4(inv), DL = Dh.clone().transformDirection(inv);
  f.U.uP.value.copy(cL); f.U.uD.value.copy(DL); f.U.uOn.value = 1; f.U.uR.value = radius(0);
  const sched = [], add = (kind, n) => samples(f, n).forEach(p => sched.push({ t: timeOf(key(p.clone().applyMatrix4(inv), cL, DL)) + rnd(-0.05, 0.08), kind, p }));
  const dm = 1 + 0.25 * (f.dmg || 0);
  add("shard", CFG.shards * dm | 0); add("glow", CFG.glow * dm | 0); add("smoke", CFG.smoke * dm | 0); add("wisp", CFG.wisps * dm | 0); add("ember", CFG.embers);
  sched.sort((a, b) => a.t - b.t);
  f.dead = { t: 0, sched, i: 0, D: Dh, c, s0: f.U.uStun.value };   // the waver carries on from where the hits left it
  push(f, Dh, 0.7, false, P, root);
  S.glowLight.position.copy(c);
};

// --- being pushed: the body bends away from the light from the spine up, head and arms a beat late, while the whole
// creature is knocked back off its feet a little; on landing it is stunned (slow, head hanging, swaying), then recovers.
const REACT = { push: 4.2, k: 46, c: 8, hk: 30, hc: 6, ak: 22, ac: 4, knock: 1.9, hop: 1.4, fric: 6, g: 9.8, stun: 2.4 };
FXC.REACT = REACT;
// where it lands decides the reaction: pushed away from the body's axis through the hit point (an off-centre hit
// glances it sideways and turns it), high hits bend the upper body more, low hits knock the feet out more.
function push(f, D, k, stun, P, root) {
  const R = f.R, Dh = V().copy(D).setY(0).normalize();
  let hgt = 0.6, side = 0;
  if (P && root) {
    // 12-10 n (story): P is a world point, so compare it with the root's world place. root.position is local: inside the
    // game's creature group it is ~0, the offset came out metres long and the twist kick (side * 14) spun the waist.
    // side is also capped at the body's own radius
    const rp = root.getWorldPosition(V()), off = new T.Vector3(P.x - rp.x, 0, P.z - rp.z), r = off.length();
    hgt = THREE_clamp((P.y - rp.y) / f.H, 0.1, 1);
    if (r > 1e-3) { const n = off.clone().multiplyScalar(-1 / r); side = THREE_clamp(Dh.x * off.z - Dh.z * off.x, -0.3, 0.3); Dh.addScaledVector(n, 0.9 * Math.min(1, r / 0.25)).normalize(); }
  }
  R.Dh.copy(Dh); R.A.crossVectors(new T.Vector3(0, 1, 0), R.Dh).normalize();
  const bendK = 0.45 + 0.9 * hgt, footK = 1.35 - 0.6 * hgt;
  R.bv += REACT.push * k * bendK;
  R.yv += side * 14 * k; R.ry = f.move ? side * 3.5 * k : 0;
  R.kv.copy(R.Dh).multiplyScalar(REACT.knock * k * footK); R.kv.y = REACT.hop * k * footK; R.air = true; if (!f.move) { R.kv.x = R.kv.z = 0; R.kv.y *= 0.6; }
  R.stun = stun ? REACT.stun : 0; R.t = 0;
}
const THREE_clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const QA = new T.Quaternion(), QB = new T.Quaternion(), RA = V();
const QC = new T.Quaternion();
function rotW(e, axis, ang, axis2, ang2) {   // world-space turns as the bone's own, undone first if the clip did not rewrite the bone
  if (e.d && e.b.quaternion.equals(e.last)) e.b.quaternion.premultiply(e.d.invert());
  e.d = null; if (Math.abs(ang) < 1e-4 && !ang2) return;
  e.b.parent.getWorldQuaternion(QA).normalize(); QB.setFromAxisAngle(axis, ang); if (ang2) QB.premultiply(QC.setFromAxisAngle(axis2, ang2));
  e.d = QA.clone().invert().multiply(QB).multiply(QA); e.b.quaternion.premultiply(e.d); e.last = e.b.quaternion.clone();
}
function react(f, root, dt) {
  const R = f.R; R.t += dt;
  // knockback: a short flight, then it slides to a stop
  if (R.air || R.kv.lengthSq() > 1e-6) {
    root.position.addScaledVector(R.kv, dt);
    if (R.air) { R.kv.y -= REACT.g * dt; if (root.position.y <= f.home.y && R.kv.y < 0) { root.position.y = f.home.y; R.kv.y = 0; R.air = false; R.bv -= 1.2; } }
    else { const sp = Math.hypot(R.kv.x, R.kv.z), ns = Math.max(0, sp - REACT.fric * dt); R.kv.multiplyScalar(sp > 0 ? ns / sp : 0); }
  }
  // stun: fades in on landing, held, fades out
  if (R.stun > 0 && !R.air) { R.stun -= dt; if (R.stun <= 0) gather(f); }
  const want = R.stun > 0 ? 1 : 0; R.dz += (want - R.dz) * Math.min(1, dt * (want ? 5 : 2.2));
  f.animK = 1 - 0.85 * R.dz;
  // springs: spine bend b, head h and arms a following it late
  const sway = R.dz * (0.1 * Math.sin(R.t * 2.3) + 0.05 * Math.sin(R.t * 3.7));
  const bT = R.dz * -0.12 + sway;
  R.bv += (-REACT.k * (R.b - bT) - REACT.c * R.bv) * dt; R.b += R.bv * dt;
  R.hv += (REACT.hk * (R.b * 1.4 - R.h) - REACT.hc * R.hv) * dt; R.h += R.hv * dt;
  R.av += (REACT.ak * (R.b - R.a) - REACT.ac * R.av) * dt; R.a += R.av * dt;
  R.yv += (-REACT.k * R.y - REACT.c * R.yv) * dt; R.y += R.yv * dt;
  root.rotation.y += R.ry * dt; R.ry *= Math.exp(-dt * (R.air ? 1.5 : 6));
  root.updateMatrixWorld(true);
  for (const e of R.spine) rotW(e, R.A, R.b * e.w * 1.6, UP, R.y * e.w * 1.5);
  const droop = R.dz * -0.45, roll = R.dz * 0.22 * Math.sin(R.t * 1.7);
  for (const e of R.head) rotW(e, R.A, (R.h * 1.6 + droop) * e.w, R.Dh, roll * e.w);
  for (const e of R.arms) rotW(e, R.A, -(R.a - R.b) * 1.8 - R.dz * 0.15);
}
// the creature's place and heading without its scale, inverted: hit marks are kept in this frame
function rootFrame(root, out) { root.updateMatrixWorld(true); const q = new T.Quaternion(), p = V(); root.getWorldQuaternion(q); root.getWorldPosition(p); return out.makeRotationFromQuaternion(q).setPosition(p).invert(); }
FXC.animK = root => (root.userData.fxc ? root.userData.fxc.animK : 1);

// stunned: the body leaks smoke that hangs and curls around it
function leak(f, dt, k) {
  f.leakAcc = (f.leakAcc || 0) + dt * 22 * k;
  while (f.leakAcc >= 1) {
    f.leakAcc -= 1; const p = samples(f, 1)[0]; if (!p) break;
    const wisp = Math.random() < 0.4;
    smoke(p, new T.Vector3(rnd(-0.15, 0.15), rnd(0.12, 0.35), rnd(-0.15, 0.15)), wisp, rnd(0.25, 0.5), rnd(1.4, 2.4));
    const s = S.smokes[S.smokes.length - 1]; s.stun = true; if (wisp) s.peak = 0.16;
  }
}
// recovering: the smoke around it is pulled back into the body and the body closes up
function gather(f) {
  const own = S.smokes.filter(s => s.stun && !s.tgt), pts = samples(f, own.length + 36);
  own.forEach((s, i) => { s.from = s.o.position.clone(); s.tgt = pts[i]; s.t = 0; s.life = rnd(0.55, 0.9); });
  for (let i = own.length; i < pts.length; i++) {
    const p = pts[i], out = rsphere().setY(rnd(-0.1, 0.5)).normalize().multiplyScalar(rnd(0.35, 0.8));
    smoke(p.clone().add(out), V(), i % 4 === 0, rnd(0.25, 0.5), rnd(0.6, 1.0));
    const s = S.smokes[S.smokes.length - 1]; s.from = s.o.position.clone(); s.tgt = p; s.peak *= 0.8;
  }
  f.sealT = 0;
}

FXC.reset = function (root) {
  const f = root.userData.fxc; if (!f) return;
  f.dead = null; f.hole = null; f.U.uOn.value = 0; f.U.uR.value = -9; f.U.uHit.value = 0; f.U.uHR.value = 0; f.hitT = 9; root.visible = true;
  root.position.copy(f.home); const R = f.R; R.b = R.bv = R.h = R.hv = R.a = R.av = 0; R.kv.set(0, 0, 0); R.air = false; R.stun = R.dz = 0; R.y = R.yv = R.ry = 0; f.dmg = 0; root.rotation.y = f.homeYaw; f.animK = 1; f.sealT = undefined; f.U.uSeal.value = f.U.uStun.value = 0;
  for (const c of [R.spine, R.head, R.arms]) for (const e of c) { if (e.d && e.b.quaternion.equals(e.last)) e.b.quaternion.premultiply(e.d.invert()); e.d = e.last = null; }
};
FXC.isDead = root => !!(root.userData.fxc && root.userData.fxc.dead);

// --- per frame ---
const ZAX = new T.Vector3(0, 0, 1), M4 = new T.Matrix4(), Q = new T.Quaternion(), SC = V(), TMP = V(), UP = new T.Vector3(0, 1, 0);
function wind(p, t, out) { return out.set(Math.sin(t * 2.1 + p.y * 3.1) * 1.2, Math.cos(t * 1.7 + p.x * 2.3) * 0.7 + 0.25, Math.sin(t * 2.5 + p.z * 3.3) * 1.2); }
FXC.update = function (dt, camera) {
  if (!S) return;
  S.clock = (S.clock || 0) + dt; const now = S.clock;
  for (const root of S.roots) if (!root.userData.fxc.manual) step(root, dt, now);
  stepParticles(dt, camera, now);
};
FXC.step = (root, dt) => { if (S && root.userData.fxc) step(root, dt, S.clock || 0); };
// the game holds the stun as long as its own rule says; letting go pulls the smoke back in
FXC.setStun = function (root, on) {
  const f = root.userData.fxc; if (!f || f.dead) return; const R = f.R;
  if (on && R.stun < 1e8) R.stun = 1e9; else if (!on && R.stun > 0) { R.stun = 0; gather(f); }
};
function step(root, dt, now) {
    const f = root.userData.fxc;
    f.hitT += dt; f.U.uHit.value = f.hitT < 1 ? Math.exp(-f.hitT * 4) : 0;
    if (f.hole) { const h = f.hole; h.t += dt; f.U.uHR.value = h.t < 0.12 ? h.r * h.t / 0.12 : h.r * Math.max(0, 1 - (h.t - 0.12) / h.heal);
      if (h.t > 0.12 + h.heal) { f.hole = null; f.U.uHR.value = 0; } }
    react(f, root, dt); rootFrame(root, f.U.uRootInv.value);
    if (!f.dead) f.dmg = Math.max(0, (f.dmg || 0) - dt * 0.12); const wear = 1 + 0.12 * (f.dmg || 0);
    f.U.uT.value = now; f.U.uStun.value = f.dead ? Math.min(Math.max(1.7, f.dead.s0), Math.max(0.5, f.dead.s0) + f.dead.t * 0.6) : f.R.dz * wear;
    if (f.dead ? f.dead.t < CFG.burn : f.R.dz > 0.05) leak(f, dt, f.dead ? 1.6 * wear : f.R.dz * wear * wear);
    if (f.sealT !== undefined) { f.sealT += dt; f.U.uSeal.value = f.sealT < 0.5 ? Math.sin(f.sealT / 0.5 * Math.PI) * Math.min(1, f.sealT / 0.25) : 0; }
    const d = f.dead; if (!d) return;
    d.t += dt; f.U.uR.value = radius(d.t);
    while (d.i < d.sched.length && d.sched[d.i].t <= d.t) { const q = d.sched[d.i++]; drift(q.p, d.D, q.kind); }
    S.glowLight.intensity = d.t < CFG.burn ? 0.8 * (0.6 + 0.4 * Math.sin(d.t * 37)) * (1 - d.t / CFG.burn * 0.6) : Math.max(0, S.glowLight.intensity - dt * 6);
    if (d.t > CFG.burn + 0.3) root.visible = false;
}
function stepParticles(dt, camera, now) {
  // light
  const L = S.light, lu = L.userData; if (lu && lu.t !== undefined) { lu.t += dt; L.intensity = 5 * lu.k * Math.exp(-lu.t * 10); }
  // shake
  if (FXC.shakeT !== undefined) { FXC.shakeT += dt; FXC.shake = FXC.shakeK * Math.exp(-FXC.shakeT * 14); }
  // beams: quads facing the camera around their own axis
  const cam = camera.position;
  S.beams = S.beams.filter(b => {
    b.t += dt; const u = b.t / b.life;
    if (u >= 1) { S.scene.remove(b.o); b.o.geometry.dispose(); b.o.material.dispose(); return false; }
    const vis = b.t < 0 ? 0 : (b.t < 0.04 ? b.t / 0.04 : Math.pow(1 - u, 1.6)) * (0.8 + 0.2 * Math.sin(b.t * 90));
    const ax = TMP.subVectors(b.b, b.a), mid = b.a.clone().lerp(b.b, 0.5), side = new T.Vector3().crossVectors(ax, mid.sub(cam)).normalize().multiplyScalar(b.w * (1 + 0.6 * u));
    const tail = b.a.clone().lerp(b.b, Math.min(0.92, u * 1.1));   // the back end catches up with the impact as it fades
    const pa = b.o.geometry.attributes.position;
    pa.setXYZ(0, tail.x - side.x, tail.y - side.y, tail.z - side.z); pa.setXYZ(1, b.b.x - side.x, b.b.y - side.y, b.b.z - side.z);
    pa.setXYZ(2, b.b.x + side.x, b.b.y + side.y, b.b.z + side.z); pa.setXYZ(3, tail.x + side.x, tail.y + side.y, tail.z + side.z); pa.needsUpdate = true;
    b.o.material.color.setRGB(1.8 * vis, 1.6 * vis, 2.2 * vis);
    return true;
  });
  S.flashes = S.flashes.filter(fl => {
    fl.t += dt; const u = fl.t / fl.life;
    if (u >= 1) { S.scene.remove(fl.o); fl.o.material.dispose(); return false; }
    const s = fl.size * (fl.soft ? 0.6 + 0.6 * u : (u < 0.15 ? u / 0.15 * 1.15 : 1.15 - 0.4 * (u - 0.15)));
    fl.o.scale.set(s, s, 1); fl.o.material.opacity = fl.soft ? 0.35 * (1 - u) : Math.pow(1 - u, 2);
    return true;
  });
  // sparks: white -> orange -> red, stretched along their speed
  const sp = S.sparkObj.geometry.attributes.position, sc = S.sparkObj.geometry.attributes.color;
  S.sparks = S.sparks.filter(s => { s.t += dt; if (s.t >= s.life) return false; s.v.y -= 7 * dt; s.v.multiplyScalar(Math.exp(-2.2 * dt)); s.p.addScaledVector(s.v, dt); return true; });
  for (let i = 0; i < S.NS; i++) {
    const s = S.sparks[i];
    if (!s) { sp.setXYZ(i * 2, 0, -99, 0); sp.setXYZ(i * 2 + 1, 0, -99, 0); sc.setXYZ(i * 2, 0, 0, 0); sc.setXYZ(i * 2 + 1, 0, 0, 0); continue; }
    const u = s.t / s.life, tl = s.p.clone().addScaledVector(s.v, -0.045);
    sp.setXYZ(i * 2, s.p.x, s.p.y, s.p.z); sp.setXYZ(i * 2 + 1, tl.x, tl.y, tl.z);
    let r, g, b; if (s.violet) { r = 1.4; g = 0.7; b = 2.6; } else if (u < 0.25) { r = 3; g = 2.4 - u * 4; b = 1.8 - u * 5; } else { r = 2.6 - u * 1.5; g = 0.9 - u * 0.8; b = 0.25 - u * 0.2; }
    const a = 1.7 * (1 - u); sc.setXYZ(i * 2, r * a, Math.max(0, g) * a, Math.max(0, b) * a); sc.setXYZ(i * 2 + 1, r * a * 0.2, Math.max(0, g) * a * 0.15, Math.max(0, b) * a * 0.1);
  }
  sp.needsUpdate = sc.needsUpdate = true;
  // embers
  const ep = S.emberObj.geometry.attributes.position, ec = S.emberObj.geometry.attributes.color;
  S.embers = S.embers.filter(e => { e.t += dt; if (e.t >= e.life) return false; e.v.add(wind(e.p, now, TMP).multiplyScalar(dt * 0.8)); e.v.multiplyScalar(Math.exp(-1.2 * dt)); e.p.addScaledVector(e.v, dt); return true; });
  for (let i = 0; i < S.NE; i++) { const e = S.embers[i]; if (!e) { ep.setXYZ(i, 0, -99, 0); ec.setXYZ(i, 0, 0, 0); continue; }
    const u = e.t / e.life, fl = (1 - u) * (0.6 + 0.4 * Math.sin(now * 23 + e.ph)); ep.setXYZ(i, e.p.x, e.p.y, e.p.z); ec.setXYZ(i, 1.1 * fl, 0.5 * fl, 0.22 * fl); }
  ep.needsUpdate = ec.needsUpdate = true;
  // shards: tumble, blown along the wind, shrink away
  for (const [L, o, N, key] of [[S.shards, S.shardObj, S.NSH, "shards"], [S.glows, S.glowObj, S.NG, "glows"]]) {
    S[key] = L.filter(s => { s.t += dt; if (s.t >= s.life) return false; s.v.add(wind(s.p, now, TMP).multiplyScalar(dt * 0.9)); s.v.y -= 0.6 * dt; s.v.multiplyScalar(Math.exp(-0.6 * dt)); s.p.addScaledVector(s.v, dt);
      s.a += s.w * dt; return true; });
    const A = S[key];
    for (let i = 0; i < N; i++) {
      const s = A[i];
      if (!s) { M4.makeScale(0, 0, 0); o.setMatrixAt(i, M4); continue; }
      // crumbles away: shrinks and frays from the second half, a slow flutter in width, never a flip
      const u = s.t / s.life, k = s.s * (u < 0.06 ? 0.6 + u / 0.06 * 0.4 : u > 0.5 ? Math.pow(1 - (u - 0.5) / 0.5, 0.7) : 1);
      Q.setFromAxisAngle(ZAX, s.a).premultiply(camera.quaternion);
      M4.compose(s.p, Q, SC.set(k * (0.82 + 0.18 * Math.sin(s.t * s.fl + s.ph)), k * s.asp, 1)); o.setMatrixAt(i, M4);
      if (o === S.glowObj) { const a = 1 - u; o.setColorAt(i, new T.Color(s.c.r * a, s.c.g * a, s.c.b * a)); } else o.setColorAt(i, s.c);
    }
    o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true;
  }
  // smoke: grows, drifts, fades
  S.smokes = S.smokes.filter(s => {
    s.t += dt; const u = s.t / s.life;
    if (u >= 1) { S.scene.remove(s.o); s.o.material.dispose(); return false; }
    if (s.tgt) {   // drawn back in: speeds up as it nears the body, thins and shrinks into it
      const e = u * u * (3 - 2 * u), prev = TMP.copy(s.o.position);
      s.o.position.lerpVectors(s.from, s.tgt, e); s.v.subVectors(s.o.position, prev).divideScalar(Math.max(dt, 1e-3));
      const k = s.size * (1.1 - 0.85 * e); s.o.scale.set(k * 2.4, k * 0.7, 1);
      const a0 = TMP.copy(s.o.position).project(camera), ax = a0.x, ay = a0.y, b0 = TMP.copy(s.o.position).addScaledVector(s.v, 0.1).project(camera);
      s.o.material.rotation = Math.atan2((b0.y - ay) / camera.aspect, b0.x - ax);
      s.o.material.opacity = s.peak * Math.min(1, u / 0.15) * (1 - Math.pow(u, 3));
      return true;
    }
    s.v.add(wind(s.o.position, now, TMP).multiplyScalar(dt * 0.5)); s.v.multiplyScalar(Math.exp(-0.6 * dt)); s.o.position.addScaledVector(s.v, dt);
    const k = s.size * (0.45 + 1.1 * Math.sqrt(u)); s.o.scale.set(k * 3.0, k * 0.7, 1);
    const a0 = TMP.copy(s.o.position).project(camera), ax = a0.x, ay = a0.y, b0 = TMP.copy(s.o.position).addScaledVector(s.v, 0.1).project(camera);
    s.o.material.rotation = Math.atan2((b0.y - ay) / camera.aspect, b0.x - ax) + 0.25 * Math.sin(now * s.spin + s.size * 9);
    s.o.material.opacity = s.peak * Math.min(1, u / 0.12) * Math.pow(1 - u, 1.3);
    return true;
  });
};
window.FXC = FXC;
})();
