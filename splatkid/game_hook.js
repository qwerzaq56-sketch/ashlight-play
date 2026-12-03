// Test hook for splatkid/game.html: swaps the story game's child mesh for the 4-bone skinned splat rig.
// Nothing in story/ changes. Wraps WebGLRenderer.render (the game's renderer and camera are private to view3d.js):
// just before each draw, find the player's rig, attach the splats to that scene, feed this frame's bones.
//   ?mode=splat (default) | mesh | both     ?tint=0.6 (darken the baked colour)
//   surface stretch: rig_tri_rw.bin (make_rig_tri.py --rigw, the rig's weights), splats stretch with the mesh surface on bends; ?stretch=0 turns it off
//   splats: rig_splats_sh.bin (the rig's own weights, shoulder shell pushed out by make_shoulder_push.py; no hem leak), ?bin= picks another
//   emission: rig_emis.bin (bulb head; its colour is replaced by the panel's picked middle / shell colours, ?ec=0 keeps the file's) on top, follows the game's lamp (shell emissive / 1.2); lamp off darkens the glass  ?boff=0.75 brightness kept (1 = no change), ?bgrey=0.3 saturation taken out (grey of the same luminance)  ?emis=0.1 gain (default), ?emisMode=game|on|off, glass shell hidden by default (?shell=1 shows it)
//   ?untwist=0..1 takes that share of the arm roll (upperarm / lowerarm twist about their own axis) out of the animation
//   relight: baked colour x (dark + gain * nearby point lights), capped at max   ?dark=0.35&gain=0.8&max=1  ?relight=0 = baked as is
//     ?lsat=0..1 saturation of the light colour on the splats (game lights are warm yellow; 0 = white, the default)
// window.SKH: { mode, stats(), setMode(m) }
(function () {
"use strict";
const q = new URLSearchParams(location.search);
let MODE = q.get("mode") || "splat";
const TINT = +(q.get("tint") || 1);
let SS = null, cur = null, syncSort = false, meas = null;
// picked glow colour (panel; kept in localStorage 'splatkid_ec'): middle colour, shell colour, shell brightness; ?ec=0 uses the file's own colour
const EC0 = { on: true, mid: "#feb416", edge: "#ffc380", k: 0.5 };   // picked by eye 11-28
const EC = Object.assign({}, EC0, JSON.parse(localStorage.getItem("splatkid_ec") || "{}"), q.get("ec") === "0" ? { on: false } : {});
// fake glass on the bulb (panel; localStorage 'splatkid_glass'): rim = edge reflection, spec = highlight, op = face-on opacity (1 = solid)
const GL0 = { rim: 0.25, spec: 0.45, op: 0.5, sharp: 40, lamp: 6, lampR: 4.3 };   // picked by the user 12-01 (lamp / lampR: street-lamp boost)
const GL = Object.assign({}, GL0, JSON.parse(localStorage.getItem("splatkid_glass") || "{}"));
const hex3 = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const LIGHT_FLOOR = q.has("lfloor") ? +q.get("lfloor") : 0.55;   // the game's lamp-off light level
const EK = { gain: +(q.get("emis") || 0.1), mode: q.get("emisMode") || "game", shell: q.get("shell") === "1", off: q.has("boff") ? +q.get("boff") : 0.75, grey: q.has("bgrey") ? +q.get("bgrey") : 0.3 };
// dark base: a little blue and lower than before, street lamps a little stronger (11-28: "bluish in the dark, brighter under the lamps, darker elsewhere")
const LK = { on: q.get("relight") !== "0", tint: q.get("dtint") ? "#" + q.get("dtint") : "#b4c6f0", dark: +(q.get("dark") || 0.25), gain: +(q.get("gain") || 1.1), max: +(q.get("max") || 1), self: q.has("lself") ? +q.get("lself") : 0.5, sat: q.has("lsat") ? +q.get("lsat") : 0 };
// default files load as the smaller quantized copies from make_quant.py (*.q.bin, same look, checked 12-01); ?quant=0 loads the originals
const QB = n => q.get("quant") === "0" ? n : n.replace(/\.bin$/, ".q.bin");
SkinSplat.load("splatkid/" + (q.get("bin") || QB("rig_splats_sh.bin")), q.get("emisBin") === "0" ? null : "splatkid/" + (q.get("emisBin") || QB("rig_emis.bin")),
  q.get("stretch") === "0" ? null : "splatkid/" + QB("rig_tri_rw.bin")).then(s => { SS = s; console.log("splats", s.N); });

const st = { frames: [], gpu: [], last: 0, gpuOn: false };
let qext = null, qpend = null, glc = null;
// r128 sets render on each instance inside the constructor, so wrap the constructor (view3d.js makes the renderer later)
const W0 = THREE.WebGLRenderer;
THREE.WebGLRenderer = function (p) { W0.call(this, p); const r0 = this.render; this.render = (s, c) => hooked.call(this, r0, s, c); };
THREE.WebGLRenderer.prototype = W0.prototype;
// ?untwist=0..1: after the animation has posed the kid, take that share of the roll about the arm's own axis
// (relative to the bind pose) out of upperarm and lowerarm, both sides; mesh and splats both follow. The clip is not touched.
// ?idleAnim=file.json: the game loads splatkid/<file> instead of models/child_idle_anim.json (a baked copy; story/ stays as is)
// default: child_idle_anim_untwist1.json (arm twist fully taken out, bake_idle_untwist.py 1); ?idleAnim=0 keeps the game's own idle
const IDLE = q.get("idleAnim") || "child_idle_anim_posed1.json";   // posed in pose_tool.html 11-28 (from shots/child_idle_anim_untwist1_pose_11281411.json); ?idleAnim=child_idle_anim_untwist1.json = before
if (IDLE !== "0") {
  const swap = u => typeof u === "string" && /models\/child_idle_anim\.json$/.test(u) ? "splatkid/" + IDLE : u;
  const o0 = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { return o0.call(this, m, swap(u), ...r); };
  const f0 = window.fetch; window.fetch = (u, ...r) => f0(swap(u), ...r);
}
const UT = { k: +(q.get("untwist") || 0), bones: null, last: new Map() };
const _q = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()], _v = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
function untwist(rig) {
  let sk = null; rig.obj.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; }); if (!sk) return;
  if (!UT.bones || UT.bones.sk !== sk) {
    const B = sk.skeleton.bones, I = sk.skeleton.boneInverses, list = [];
    for (const n of ["upperarm_l", "lowerarm_l", "upperarm_r", "lowerarm_r"]) {
      const i = B.findIndex(b => b.name === n); if (i < 0) continue;
      const ch = B[i].children.find(c => c.isBone && !/twist/.test(c.name)) || B[i].children.find(c => c.isBone), ci = B.indexOf(ch);
      const bw = _m.copy(I[i]).invert(), qb = new THREE.Quaternion(); bw.decompose(_v, qb, _s); const p0 = _v.clone();
      const ax = new THREE.Vector3().setFromMatrixPosition(_m.copy(I[ci]).invert()).sub(p0).normalize();
      list.push({ b: B[i], qb, ax });
    }
    UT.bones = { sk, list };
  }
  if (!UT.k) return;
  // the mixer rewrites the locals each update; if it did not (paused), the bone still holds our value: do not apply twice
  if (UT.bones.list.every(e => UT.last.has(e.b) && UT.last.get(e.b).equals(e.b.quaternion))) return;
  for (const e of UT.bones.list) {
    const b = e.b; b.parent.updateMatrixWorld(true); b.updateMatrixWorld(true);
    const [qn, d, tw, pq] = _q; b.matrixWorld.decompose(_v, qn, _s);
    d.copy(qn).multiply(e.qb.clone().invert());                       // world rotation since the bind pose
    const pr = e.ax.x * d.x + e.ax.y * d.y + e.ax.z * d.z;
    tw.set(e.ax.x * pr, e.ax.y * pr, e.ax.z * pr, d.w).normalize();     // its twist about the bind axis
    const keep = new THREE.Quaternion().slerp(tw, 1 - UT.k);            // identity..twist
    const sw = d.clone().multiply(tw.clone().invert());                 // swing
    const nw = sw.multiply(keep).multiply(e.qb);                        // new world rotation
    b.parent.matrixWorld.decompose(_v, pq, _s);
    b.quaternion.copy(pq.invert().multiply(nw));
    b.updateMatrixWorld(true);
  }
  UT.bones.list.forEach(e => UT.last.set(e.b, e.b.quaternion.clone()));
}
function hooked(R0, scene, camera) {
  const O = window.V3 && V3.dbgO && V3.dbgO(), rig = O && O.pl && O.pl.userData.rig;
  if (rig) untwist(rig);
  if (SS && rig) {
    if (!cur || cur.rig !== rig || cur.scene !== scene) {
      if (cur) cur.obj.userData.dispose();
      let sk = null; rig.obj.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
      const meshes = []; rig.obj.traverse(o => { if (o.isMesh) meshes.push(o); });
      cur = { rig, scene, sk, meshes, obj: SS.attach(scene, sk) };
      cur.obj.material.uniforms.tint.value.setScalar(TINT);
    }
    cur.obj.material.uniforms.lk.value.set(LK.on ? LK.dark : 1, LK.on ? LK.gain : 0, LK.on ? LK.max : 1); cur.obj.material.uniforms.lsat.value = LK.sat;
    if (cur.obj.material.uniforms.lkT) { const t = hex3(LK.tint), y = 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]; cur.obj.material.uniforms.lkT.value.set(...(LK.on ? t.map(v => v / Math.max(y, 1e-3)) : [1, 1, 1])); }
    // emission follows the game's lamp: the glow shell is shown while lit, its emissive intensity is 1.2 when fully on
    const sh = O.pl.userData.bulb;
    const lampK = sh ? (sh.visible ? sh.material.emissiveIntensity / 1.2 : 0) : 1;
    cur.obj.material.uniforms.ek.value.set(EK.gain, EK.mode === "on" ? 1 : EK.mode === "off" ? 0 : typeof EK.mode === "number" ? EK.mode : lampK);   // a number = fixed lamp level (tests)
    cur.obj.material.uniforms.eo.value.set(EK.off, EK.off < 1 ? EK.grey : 0);
    // the picked colours follow the game's bulb colour change (weak light: emissive 0xff7038 instead of its own colour)
    const ud = O.pl.userData, tr = [1, 1, 1];
    if (sh && ud.col0 !== undefined && ud.col0 !== sh.material.emissive.getHex()) {
      const a = sh.material.emissive, b = new THREE.Color(ud.col0);
      tr[0] = a.r / Math.max(b.r, 1e-3); tr[1] = a.g / Math.max(b.g, 1e-3); tr[2] = a.b / Math.max(b.b, 1e-3);
    }
    const mul = h => hex3(h).map((v, i) => v * tr[i]);
    cur.obj.material.uniforms.ecC.value.set(...mul(EC.mid), EC.on ? 1 : 0); cur.obj.material.uniforms.ecE.value.set(...mul(EC.edge), EC.k);   // bulb glass darker while the lamp is off (as make_bulb_off.py)
    if (cur.obj.material.uniforms.gG) cur.obj.material.uniforms.gG.value.set(GL.rim, GL.spec, GL.op, GL.sharp); if (cur.obj.material.uniforms.gK) { cur.obj.material.uniforms.gK.value = GL.lamp; cur.obj.material.uniforms.gKr.value = GL.lampR; }
    if (sh && MODE === "splat" && !EK.shell) sh.visible = false;
    if (sh) sh.renderOrder = 11;   // the glass shell blends over the splat bulb, not the other way round (copy page only)
    const showSplat = MODE !== "mesh";
    cur.meshes.forEach(m => { m.visible = MODE !== "splat"; });
    cur.obj.visible = showSplat;
    // the splats never get less of the child's own light than with the lamp off (the game drops it to ~0 while a weak lamp sputters)
    const pl = O.plight, pi = pl ? pl.intensity : 0;
    cur.obj.userData.selfLight = pl;   // the glass highlight leaves this one out (street lamps only)
    if (pl && pi < LIGHT_FLOOR) pl.intensity = LIGHT_FLOOR;
    if (pl && LK.on) pl.intensity *= LK.self;   // the child's own lamp on its own splats (1 = as the game; lower lets the street lamps and the dark show)
    if (showSplat) { scene.updateMatrixWorld(); cur.obj.userData.update(camera, this); if (syncSort) cur.obj.userData.sortSync(camera); }
    if (pl) pl.intensity = pi;
  }
  // GPU time of the whole frame (timer query, read a few frames later)
  if (!glc) { glc = this.getContext(); qext = glc.getExtension("EXT_disjoint_timer_query_webgl2"); }
  let qq = null;
  if (qext && !qpend) { qq = glc.createQuery(); glc.beginQuery(qext.TIME_ELAPSED_EXT, qq); }
  const t1 = performance.now();
  const r = R0.call(this, scene, camera);
  if (meas) { glc.readPixels(0, 0, 1, 1, glc.RGBA, glc.UNSIGNED_BYTE, px); meas.draw.push(performance.now() - t1); meas.bone.push(cur ? cur.obj.userData.stats.boneMs : 0); }
  if (qq) { glc.endQuery(qext.TIME_ELAPSED_EXT); qpend = qq; }
  if (qpend && glc.getQueryParameter(qpend, glc.QUERY_RESULT_AVAILABLE)) {
    if (!glc.getParameter(qext.GPU_DISJOINT_EXT)) push(st.gpu, glc.getQueryParameter(qpend, glc.QUERY_RESULT) / 1e6);
    glc.deleteQuery(qpend); qpend = null;
  }
  const now = performance.now(); if (st.last) push(st.frames, now - st.last); st.last = now;
  return r;
}
const px = new Uint8Array(4);
function push(a, v) { a.push(v); if (a.length > 240) a.shift(); }
const med = a => { if (!a.length) return 0; const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

// shader panel: lives inside the story debug panel (#dbg, ` key / top-right button), hidden with it.
// story.js rewrites #dbg's innerHTML on every redraw, so the same node is put back at the end each time.
// Fold state in localStorage 'splatkid_fold_v2' ({ all, show, base, emis, glass, rig }: true = folded).
const box = document.createElement("div");
box.id = "skhPanel";
const css = document.createElement("style");
css.textContent = `#skhPanel { margin-top: 10px; border-top: 1px solid #3a3020; padding-top: 8px; font-size: 12px; color: #cfd6e6; }
#skhPanel .ht { cursor: pointer; color: #ffd27a; user-select: none; } #skhPanel .ht .dim { color: #8a92a8; font-size: 11px; }
#skhPanel .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; margin-top: 6px; }
#skhPanel .grp { border: 1px solid #2c3246; border-radius: 6px; padding: 4px 6px; min-width: 0; } #skhPanel .grp.wide { grid-column: 1 / -1; }
#skhPanel .gt { cursor: pointer; color: #b8c8ff; user-select: none; margin-bottom: 3px; }
#skhPanel .gb { display: grid; grid-template-columns: auto 1fr auto; gap: 2px 6px; align-items: center; }
#skhPanel .gb.wide { grid-template-columns: auto 1fr auto auto 1fr auto; }
#skhPanel .gb > .row2 { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
#skhPanel input[type=range] { width: 100%; min-width: 50px; margin: 0; } #skhPanel .v { color: #e8eefc; font-variant-numeric: tabular-nums; min-width: 30px; text-align: right; }
#skhPanel button { font-size: 11px; padding: 1px 6px; } #skhPanel input[type=color] { width: 28px; height: 18px; padding: 0; border: 0; vertical-align: middle; }
#skhPanel .grp.folded > .gb, #skhPanel.folded > .grid2 { display: none; }`;
document.head.appendChild(css);
const NAMES = { splat: "스플랫", mesh: "메시", both: "둘 다" };
// one slider row: label, range, value (three grid cells)
const row = (attr, vAttr, t, h, a, b, st, v, dp) => `<span title="${h}">${t}</span><input ${attr} type="range" min="${a}" max="${b}" step="${st}" value="${v}"><span class="v" ${vAttr}>${(+v).toFixed(dp)}</span>`;
const sl = (k, t, max, h) => row(`data-k="${k}"`, `data-v="${k}"`, t, h || t, 0, max, 0.05, LK[k], 2);
const grp = (id, t, body, wide) => `<div class="grp${wide ? " wide" : ""}" data-grp="${id}"><div class="gt" data-gt="${id}" data-name="${t}">${t}</div><div class="gb${wide ? " wide" : ""}">${body}</div></div>`;
box.innerHTML = `<div class="ht" data-gt="all">셰이더 <span data-arrow>▾</span> <span class="dim">스플랫 아이 · <span data-s></span></span></div><div class="grid2">` +
  grp("show", "표시", `<div class="row2">아이 ${Object.keys(NAMES).map(k => `<button data-m="${k}">${NAMES[k]}</button>`).join("")}</div>` +
    `<div class="row2"><label><input data-k="on" type="checkbox" ${LK.on ? "checked" : ""}> 다시 빛</label></div>`) +
  grp("base", "바탕 빛", `<div class="row2"><label title="어두운 곳의 바탕 색 (밝기는 그대로, 색만)">바탕 색 <input data-k="tint" type="color" value="${LK.tint}"></label></div>` +
    sl("dark", "바탕", 1) + sl("gain", "빛 세기", 3) + sl("max", "최대", 2) + sl("self", "자기 전등", 1)) +
  grp("emis", "발광", `<div class="row2"><label>모드 <select data-e="mode" style="font-size:11px"><option value="game">게임 따라</option><option value="on">늘 켬</option><option value="off">끔</option></select></label>` +
    `<label><input data-e="shell" type="checkbox" ${EK.shell ? "checked" : ""}> 유리 껍질</label></div>` +
    row(`data-e="gain"`, "data-ev", "세기", "발광 세기", 0, 0.5, 0.01, EK.gain, 2) +
    `<div class="row2"><label title="체크하면 고른 두 색으로 발광, 끄면 파일 원래 색"><input data-c="on" type="checkbox" ${EC.on ? "checked" : ""}> 발광 색</label>` +
    `<label title="전구 가운데 색">가운데 <input data-c="mid" type="color" value="${EC.mid}"></label>` +
    `<label title="전구 테두리 색">테두리 <input data-c="edge" type="color" value="${EC.edge}"></label></div>` +
    row(`data-c="k"`, "data-cv", "밝기", "테두리 밝기 (1 = 원래 그대로)", 0.2, 1.5, 0.05, EC.k, 2) +
    `<div class="row2"><button data-c="reset" title="발광 색을 처음 값으로">처음 값</button></div>`) +
  grp("rig", "리그", row("data-u", "data-uv", "팔 비틀림 빼기", "애니메이션이 준 위팔 · 아래팔의 팔 축 비틀림을 이만큼 뺌", 0, 1, 0.1, UT.k, 1)) +
  grp("glass", "유리", [["rim", "반사", 0, 2, "전구 가장자리 반사 (스치는 각도일수록 밝음)"], ["lampR", "가로등 반사", 0, 20, "가로등 아래서 가장자리 반사에 더해지는 가로등 색 빛 (0 = 더하지 않음)"], ["spec", "반짝임", 0, 2, "시점 따라 움직이는 흰 하이라이트 (늘 있음)"], ["lamp", "가로등 반짝임", 0, 20, "가로등 아래서 반짝임에 더해지는 가로등 색 빛 (0 = 더하지 않음)"], ["op", "불투명", 0.1, 1, "정면에서 본 유리 불투명도 (1 = 그대로, 낮을수록 안쪽이 비침)"]]
    .map(([k, t, a, b, h]) => row(`data-g="${k}"`, `data-gv="${k}"`, t, h, a, b, 0.05, GL[k], 2)).join("") +
    `<div class="row2"><button data-g="reset" title="유리 값을 처음 값으로 (반사 0.25 · 가로등 반사 4.3 · 반짝임 0.45 · 가로등 반짝임 6 · 불투명 0.5)">처음 값</button></div>`, true) +
  `</div>`;
box.querySelector('[data-e="mode"]').value = EK.mode;
const FOLD = Object.assign({ all: false }, JSON.parse(localStorage.getItem("splatkid_fold_v2") || "{}"));
function applyFold() {
  box.classList.toggle("folded", !!FOLD.all);
  box.querySelector("[data-arrow]").textContent = FOLD.all ? "▸" : "▾";
  box.querySelectorAll("[data-grp]").forEach(g => g.classList.toggle("folded", !!FOLD[g.dataset.grp]));
  box.querySelectorAll(".gt").forEach(t => { t.textContent = (FOLD[t.dataset.gt] ? "▸ " : "▾ ") + t.dataset.name; });
  // the debug panel is 460px wide: wider while the shader section is open
  const dbg = document.getElementById("dbg"); if (dbg) dbg.style.width = FOLD.all ? "" : "min(640px, 94vw)";
}
addEventListener("DOMContentLoaded", () => {
  const dbg = document.getElementById("dbg"); if (!dbg) return;
  dbg.appendChild(box); applyFold();
  new MutationObserver(() => { if (!dbg.contains(box)) dbg.appendChild(box); }).observe(dbg, { childList: true });
});
function draw() {
  const s = stats();
  box.querySelectorAll("button[data-m]").forEach(b => b.style.outline = b.dataset.m === MODE ? "1px solid #ffd27a" : "");
  box.querySelector("[data-s]").textContent = `빛 ${s.lights.length}개 · 프레임 ${s.frameMs.toFixed(1)}ms · GPU ${s.gpuMs.toFixed(2)}ms`;
}
box.addEventListener("click", e => {
  const gt = e.target.closest && e.target.closest("[data-gt]");
  if (gt) { const id = gt.dataset.gt; FOLD[id] = !FOLD[id]; localStorage.setItem("splatkid_fold_v2", JSON.stringify(FOLD)); applyFold(); return; }
  const m = e.target.dataset && e.target.dataset.m; if (m) { MODE = m; draw(); }
  if (e.target.dataset && e.target.dataset.c === "reset") { Object.assign(EC, EC0); localStorage.removeItem("splatkid_ec"); syncEC(); }
  if (e.target.dataset && e.target.dataset.g === "reset") { Object.assign(GL, GL0); localStorage.removeItem("splatkid_glass"); syncGL(); }
});
function syncGL() { for (const k of ["rim", "lampR", "spec", "op", "lamp"]) { box.querySelector(`[data-g="${k}"]`).value = GL[k]; box.querySelector(`[data-gv="${k}"]`).textContent = GL[k].toFixed(2); } }
function syncEC() {
  box.querySelector('[data-c="on"]').checked = EC.on; box.querySelector('[data-c="mid"]').value = EC.mid; box.querySelector('[data-c="edge"]').value = EC.edge;
  box.querySelector('[data-c="k"]').value = EC.k; box.querySelector("[data-cv]").textContent = EC.k.toFixed(2);
}
box.addEventListener("input", e => {
  const c = e.target.dataset.c;
  if (c && c !== "reset") {
    EC[c] = c === "on" ? e.target.checked : c === "k" ? +e.target.value : e.target.value;
    if (c === "k") box.querySelector("[data-cv]").textContent = EC.k.toFixed(2);
    localStorage.setItem("splatkid_ec", JSON.stringify(EC)); return;
  }
  const g = e.target.dataset.g;
  if (g && g !== "reset") { GL[g] = +e.target.value; box.querySelector(`[data-gv="${g}"]`).textContent = GL[g].toFixed(2); localStorage.setItem("splatkid_glass", JSON.stringify(GL)); return; }
  if (e.target.dataset.u !== undefined) { UT.k = +e.target.value; UT.last.clear(); box.querySelector("[data-uv]").textContent = UT.k.toFixed(1); return; }
  const ek = e.target.dataset.e;
  if (ek === "mode") EK.mode = e.target.value; else if (ek === "gain") { EK.gain = +e.target.value; box.querySelector("[data-ev]").textContent = EK.gain.toFixed(2); } else if (ek === "shell") EK.shell = e.target.checked;
  const k = e.target.dataset.k; if (!k) return;
  if (k === "on") LK.on = e.target.checked; else if (k === "tint") LK.tint = e.target.value; else { LK[k] = +e.target.value; box.querySelector(`[data-v="${k}"]`).textContent = LK[k].toFixed(2); }
});
setInterval(draw, 500);
function stats() {
  const u = cur && cur.obj.userData.stats || {};
  return { mode: MODE, splats: SS ? SS.N : 0, frameMs: med(st.frames), gpuMs: med(st.gpu), sortMs: u.sortMs || 0, sorts: u.sorts || 0, lights: u.lights || [], boneMs: u.boneMs || 0, attached: !!cur };
}
window.SKH = { stats, LK, EK, EC, GL, UT, setMode(m) { MODE = m; st.gpu.length = 0; st.frames.length = 0; draw(); }, get mode() { return MODE; } };
// ---------- ?bench=tag: headless run. Chapter (?ch=0), stand, then the test bot walks; captures mesh vs splat from the
// game camera, front and side on the same frame, then times mesh vs splat frames. Saves shots/game_*.png, bench_game_<tag>.json
const BENCH = q.get("bench");
const raf = () => new Promise(r => requestAnimationFrame(r));
async function frames(n) { for (let i = 0; i < n; i++) { await raf(); if (window.__story && __story.dlg) __story.skipDlg(); } }
const save = (name, body) => fetch("/save?name=" + encodeURIComponent(name), { method: "POST", body });
async function shots(tag) {
  const rig = V3.dbgO().pl.userData.rig, m = rig.obj.matrixWorld.elements, cv = document.getElementById("gl");
  const p = new THREE.Vector3().setFromMatrixPosition(rig.obj.matrixWorld);
  const fx = new THREE.Vector3(m[0], 0, m[2]).normalize(), sx = new THREE.Vector3(-fx.z, 0, fx.x);
  const at = [p.x, p.y + 0.62, p.z], D = +(q.get("dist") || 2.0);
  const views = { front: p.clone().addScaledVector(fx, D), side: p.clone().addScaledVector(sx, D) };
  const keep = MODE, out = {};   // all in one task, so every picture is the same game frame; save afterwards
  const keepOn = LK.on, keepE = EK.mode, KINDS = [["mesh", "mesh", false, "off"], ["splat", "splat", false, "off"], ["splat", "lit", true, "off"], ["splat", "emis", true, "game"]];
  for (const [md, nm, on, em] of KINDS) { MODE = md; LK.on = on; EK.mode = em; syncSort = true; V3.render(); syncSort = false; out[`game_${tag}_cam_${nm}`] = cv.toDataURL(); }
  for (const v in views) for (const [md, nm, on, em] of KINDS) {
    MODE = md; LK.on = on; EK.mode = em; syncSort = true; V3.dbgShot([views[v].x, p.y + 0.8, views[v].z], at); syncSort = false;
    out[`game_${tag}_${v}_${nm}`] = cv.toDataURL();
  }
  MODE = keep; LK.on = keepOn; EK.mode = keepE;
  for (const k in out) await save(k, out[k]);
}
// the same frame, front view, under several relight settings: shots/lk_<name>.png
async function lkShots() {
  const rig = V3.dbgO().pl.userData.rig, cv = document.getElementById("gl"), m = rig.obj.matrixWorld.elements, p = new THREE.Vector3().setFromMatrixPosition(rig.obj.matrixWorld);
  const fx = new THREE.Vector3(m[0], 0, m[2]).normalize(), from = p.clone().addScaledVector(fx, 2.0), at = [p.x, p.y + 0.62, p.z];
  const keep = { ...LK }, km = MODE, out = {}, pl = V3.dbgO().plight, pi = pl ? pl.intensity : 0;
  const sets = [["mesh", null], ["v0", { on: false }], ["v1", { on: true, dark: 0.35, gain: 0.8, max: 1 }], ["v2", { on: true, dark: 0.2, gain: 0.5, max: 1 }], ["v3", { on: true, dark: 0.1, gain: 0.3, max: 1 }]];
  for (const lamp of ["on", "dim"]) {
    if (pl && lamp === "dim") pl.intensity = 0.55;   // the game's value while the lamp is off
    for (const [n, s] of sets) { MODE = n === "mesh" ? "mesh" : "splat"; if (s) Object.assign(LK, s); syncSort = true; V3.dbgShot([from.x, p.y + 0.8, from.z], at); syncSort = false; out[`lk_${lamp}_${n}`] = cv.toDataURL(); }
  }
  if (pl) pl.intensity = pi;
  Object.assign(LK, keep); MODE = km;
  for (const k in out) await save(k, out[k]);
}
// emission gains on the same frame, front and game camera: shots/em_<view>_<name>.png (relight 0.2 / 0.5 / 1)
async function emShots() {
  const rig = V3.dbgO().pl.userData.rig, cv = document.getElementById("gl"), m = rig.obj.matrixWorld.elements, p = new THREE.Vector3().setFromMatrixPosition(rig.obj.matrixWorld);
  const fx = new THREE.Vector3(m[0], 0, m[2]).normalize(), from = p.clone().addScaledVector(fx, 2.0), at = [p.x, p.y + 0.62, p.z];
  const keep = { ...EK }, km = MODE, kl = { ...LK }, out = {}, ud = V3.dbgO().pl.userData, shV = ud.bulb && ud.bulb.visible;
  Object.assign(LK, { on: true, dark: 0.2, gain: 0.5, max: 1 });
  const sets = [["mesh", null], ["e0", { mode: "off", shell: true }], ["e05", { mode: "game", gain: 0.05, shell: true }], ["e10", { mode: "game", gain: 0.1, shell: true }], ["e20", { mode: "game", gain: 0.2, shell: true }], ["e10ns", { mode: "game", gain: 0.1, shell: false }]];
  for (const [n, s] of sets) {
    MODE = n === "mesh" ? "mesh" : "splat"; if (s) Object.assign(EK, s);
    if (ud.bulb) ud.bulb.visible = shV;
    syncSort = true; V3.dbgShot([from.x, p.y + 0.8, from.z], at); out[`em_front_${n}`] = cv.toDataURL();
    V3.render(); out[`em_cam_${n}`] = cv.toDataURL(); syncSort = false;
  }
  if (ud.bulb) ud.bulb.visible = shV;
  Object.assign(EK, keep); Object.assign(LK, kl); MODE = km;
  res_em = { lampShellVisible: shV, shellEmissive: ud.bulb ? ud.bulb.material.emissiveIntensity : null };
  for (const k in out) await save(k, out[k]);
}
let res_em = null;
// ?cap=prefix: idle frozen at ?t= (0.5 s), front / side / back, colour (scene as is) and kid-only silhouettes on magenta:
// shots/<prefix>col_<view>_<mesh|splat>.png, <prefix>sil_<view>_<mesh|splat>.png; then saves bench_game_<tag>.json and stops
const CAP = q.get("cap");
async function capShots(prefix) {
  const O = V3.dbgO(), rig = O.pl.userData.rig, cv = document.getElementById("gl"); let sc = O.pl; while (sc.parent) sc = sc.parent;
  const T = +(q.get("t") || 0.5), freeze = () => { rig.mixer.setTime(T); sc.updateMatrixWorld(true); };
  freeze();
  const m = rig.obj.matrixWorld.elements, p = new THREE.Vector3().setFromMatrixPosition(rig.obj.matrixWorld);
  const fx = new THREE.Vector3(m[0], 0, m[2]).normalize(), dirs = { front: fx, side: new THREE.Vector3(-fx.z, 0, fx.x), back: fx.clone().negate() };
  const out = {}, km = MODE, kl = { ...LK }, ke = { ...EK };
  const shot = (dir, dist, up) => { const f = p.clone().addScaledVector(dir, dist); freeze(); syncSort = true; V3.dbgShot([f.x, p.y + up, f.z], [p.x, p.y + 0.62, p.z]); syncSort = false; };
  for (const v in dirs) for (const md of ["mesh", "splat"]) { MODE = md; shot(dirs[v], 1.6, 0.75); shot(dirs[v], 1.6, 0.75); out[`${prefix}col_${v}_${md}`] = cv.toDataURL(); }
  const vis = new Map(); sc.children.forEach(c => vis.set(c, c.visible)); const bg = sc.background, fog = sc.fog, kids = new Map();
  sc.children.forEach(c => { c.visible = c === O.pl || c === cur.obj; }); O.pl.children.forEach(c => { kids.set(c, c.visible); c.visible = c === rig.wrap; });
  sc.background = new THREE.Color(1, 0, 1); sc.fog = null; LK.on = false; EK.mode = "off";
  for (const v in dirs) for (const md of ["mesh", "splat"]) { MODE = md; shot(dirs[v], 2.0, 0.8); shot(dirs[v], 2.0, 0.8); out[`${prefix}sil_${v}_${md}`] = cv.toDataURL(); }
  sc.children.forEach(c => c.visible = vis.get(c)); O.pl.children.forEach(c => c.visible = kids.get(c)); sc.background = bg; sc.fog = fog;
  MODE = km; Object.assign(LK, kl); Object.assign(EK, ke);
  for (const k in out) await save(k, out[k]);
  return { clip: rig.cur, t: T, shots: Object.keys(out).length };
}
// ?poses=prefix: every clip of the kid at two moments (1/4 and 2/3 of its length), 3/4 front view, mesh and splat on the
// same pose: shots/<prefix><clip>_<a|b>_<mesh|splat>.png
// twist about the bind axis (degrees) of upperarm / lowerarm, both sides, as posed now
function armTwist() {
  if (!UT.bones) return null; const r = {};
  for (const e of UT.bones.list) {
    const qn = new THREE.Quaternion(); e.b.matrixWorld.decompose(_v, qn, _s);
    const d = qn.multiply(e.qb.clone().invert()), pr = e.ax.x * d.x + e.ax.y * d.y + e.ax.z * d.z;
    let a = 2 * Math.atan2(pr, d.w) * 180 / Math.PI; if (a > 180) a -= 360; if (a < -180) a += 360;
    r[e.b.name] = Math.round(a);
  }
  return r;
}
async function poseShots(prefix) {
  const O = V3.dbgO(), rig = O.pl.userData.rig, cv = document.getElementById("gl"); let sc = O.pl; while (sc.parent) sc = sc.parent;
  const acts = rig.mixer._actions, keepW = acts.map(a => [a.enabled, a.weight, a.isRunning()]);
  const m = rig.obj.matrixWorld.elements, p = new THREE.Vector3().setFromMatrixPosition(rig.obj.matrixWorld);
  const fx = new THREE.Vector3(m[0], 0, m[2]).normalize(), sx = new THREE.Vector3(-fx.z, 0, fx.x);
  const dir = fx.clone().multiplyScalar(0.8).addScaledVector(sx, 0.6).normalize(), f = p.clone().addScaledVector(dir, 1.9);
  const out = {}, km = MODE, list = [], twists = {};
  for (const a of acts) {
    const c = a.getClip();
    for (const [tag, k] of [["a", 0.25], ["b", 0.67]]) {
      acts.forEach(b => { b.stop(); b.enabled = false; });
      a.enabled = true; a.setEffectiveWeight(1); a.play(); a.time = c.duration * k; rig.mixer.update(0);
      sc.updateMatrixWorld(true);
      for (const md of ["mesh", "splat"]) { MODE = md; for (let i = 0; i < 2; i++) { syncSort = true; V3.dbgShot([f.x, p.y + 0.8, f.z], [p.x, p.y + 0.6, p.z]); syncSort = false; } out[`${prefix}${c.name}_${tag}_${md}`] = cv.toDataURL("image/jpeg", 0.9); }
      if (tag === "a") twists[c.name] = armTwist();
    }
    list.push([c.name, +c.duration.toFixed(2), twists[c.name]]);
  }
  acts.forEach((b, i) => { b.stop(); b.enabled = keepW[i][0]; b.setEffectiveWeight(keepW[i][1]); if (keepW[i][2]) b.play(); });
  MODE = km;
  for (const k in out) await save(k, out[k]);
  return list;
}
// ?bakeIdle=k: the idle clip's upperarm / lowerarm rotation tracks with k of the twist taken out, sampled at the clip's own
// key times (parents corrected first), saved as shots/idle_untwist_<k>.json for bake_idle_untwist.py
async function bakeIdle(k) {
  const rig = V3.dbgO().pl.userData.rig, acts = rig.mixer._actions, idle = acts.find(a => a.getClip().name === "idle");
  let sc = rig.obj; while (sc.parent) sc = sc.parent;
  const keep = UT.k, out = { clip: "idle", k, tracks: {} };
  untwist(rig);   // builds the bone list
  for (const e of UT.bones.list) {
    const tr = idle.getClip().tracks.find(t => t.name === e.b.name + ".quaternion");
    if (!tr) { out.tracks[e.b.name] = null; continue; }
    const vals = [];
    for (const t of tr.times) {
      acts.forEach(b => { b.stop(); b.enabled = false; }); idle.enabled = true; idle.setEffectiveWeight(1); idle.play(); idle.time = t; rig.mixer.update(0);
      sc.updateMatrixWorld(true); UT.k = k; UT.last.clear(); untwist(rig);
      vals.push(...e.b.quaternion.toArray().map(x => +x.toFixed(7)));
    }
    out.tracks[e.b.name] = { times: Array.from(tr.times), values: vals };
  }
  UT.k = keep; UT.last.clear();
  await save("idle_untwist_" + k, JSON.stringify(out));
  return Object.fromEntries(Object.entries(out.tracks).map(([n, t]) => [n, t ? t.times.length : 0]));
}
function summ(a) { const b = a.slice().sort((x, y) => x - y), pick = f => +b[Math.min(b.length - 1, Math.floor(b.length * f))].toFixed(3); return { n: b.length, med: pick(0.5), p90: pick(0.9) }; }
async function runBench() {
  while (!(window.__story && SS && window.V3)) await new Promise(r => setTimeout(r, 200));
  const S = __story; S.dbgNoCatch && S.dbgNoCatch(true);
  S.dbgGo(+(q.get("ch") || 0));
  for (let k = 0; k < 900 && !(S.mode === "play" && cur); k++) await frames(1);
  await frames(60);
  const res = { size: [innerWidth, innerHeight], dpr: devicePixelRatio, splats: SS.N, chapter: +(q.get("ch") || 0), runs: [] };
  if (q.get("bakeIdle")) { res.bake = await bakeIdle(+q.get("bakeIdle")); await save("bench_game_" + BENCH, JSON.stringify(res, null, 1)); return; }
  if (q.get("poses")) { res.poses = await poseShots(q.get("poses")); res.bin = q.get("bin") || "rig_splats_sh.bin"; await save("bench_game_" + BENCH, JSON.stringify(res, null, 1)); return; }
  if (CAP) { res.cap = await capShots(CAP); res.bin = q.get("bin") || "rig_splats_sh.bin"; await save("bench_game_" + BENCH, JSON.stringify(res, null, 1)); return; }
  await shots("idle");
  await lkShots();
  await emShots();
  const key = (k, down) => dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { key: k }));
  key("w", true); await frames(90); await shots("walk");
  key("shift", true); await frames(60); await shots("run"); key("shift", false);
  // turn round now and then so the walk keeps going inside the alley
  const turner = setInterval(() => V3.turn(Math.PI), 2500);
  for (const md of ["mesh", "splat", "mesh", "splat"]) {
    MODE = md; await frames(40);
    meas = { draw: [], bone: [] }; st.gpu.length = 0; await frames(240);
    res.runs.push({ mode: md, draw: summ(meas.draw), gpu: st.gpu.length ? summ(st.gpu) : null, bone: summ(meas.bone), sortMs: cur.obj.userData.stats.sortMs });
    meas = null;
  }
  clearInterval(turner); key("w", false);
  res.emission = res_em;
  await save("bench_game_" + BENCH, JSON.stringify(res, null, 1));
}
if (BENCH) runBench();
})();
