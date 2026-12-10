// Level editor (12-03): select the town's Tripo props, move / turn / scale them with a gizmo or by numbers, add and hide
// props, and tune the placement parameters town3d.js lays the town out with. F2 or the button toggles it.
// Edits go to localStorage while working; "파일로 저장" writes town_edits.js, which index.html loads for everyone.
// Hooks into view3d only through V3.build / V3.render (wrapped here) and V3.cam / scene / renderer / dbgO.
(() => {
"use strict";
if (!window.V3 || !window.TOWN) return;
const T = THREE, CDN = "https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/";
const KO = { curb: "연석", drain: "배수구", manhole: "맨홀", patch: "아스팔트 보수", villa: "빌라", cwall: "담", meter: "계량기", truck: "트럭", suv: "SUV",
  basin: "고무 대야", aircon: "실외기", gas: "가스관", elbow: "배수관 꺾임", pipeEnd: "배수관 끝", bracket: "실외기 받침", cable: "케이블함",
  lampPost: "가로등", armLamp: "팔 등", pots: "화분 셋(묶음)", pot1: "화분 1", pot2: "화분 2", pot3: "화분 3", pole: "전봇대" };
const LAMPK = new Set(["lampPost", "armLamp"]);
// placement parameters shown in the panel: key, label, min, max, step
const PARAMS = [
  ["seed", "배치 시드 (0 = 기본 배치)", 0, 999, 1],
  ["poleGap", "전봇대 간격 (cm)", 300, 3000, 50], ["poleMin", "전봇대 최소 거리 (cm)", 200, 3000, 50], ["poleH", "전봇대 높이 (m)", 5, 16, 0.5],
  ["wireReach", "전선 잇는 최대 거리 (cm)", 500, 4000, 100],
  ["fitEvery", "벽 설비 1개당 벽 길이 (cm)", 150, 2000, 50], ["fitMax", "벽면당 설비 최대 개수", 0, 10, 1],
  ["winStep", "창문 간격 (cm)", 150, 800, 10],
  ["curbStep", "연석 간격 (cm)", 50, 300, 5], ["drainEvery", "배수구: 연석 N개마다", 2, 60, 1], ["manholeEvery", "맨홀: 연석 N개마다", 2, 80, 1], ["patchEvery", "보수 자국: 연석 N개마다", 2, 80, 1],
  ["propChance", "집 앞 소품 확률", 0, 1, 0.05], ["clothes", "빨랫줄 수 (-1 = 장 기본값)", -1, 10, 1],
  ["lampPoleH", "높은 등 전봇대 높이 (m)", 8, 16, 0.5], ["lampArmS", "높은 등 팔 등 크기 (m)", 1, 3.5, 0.1], ["lampPoleRot", "높은 등 전봇대 돌림 (rad)", -3.14, 3.14, 0.05],
];

let on = false, ready = null, edCam = null, orbit = null, tc = null, helper = null, work = null, sel = null;
let lastBuild = null, speed0 = 1, fog0 = null, ov = null, pn = null, btn = null, undo = [], saveT = 0, rebuildT = 0, downAt = null;
const keys = {};
let pend = null;   // state from when a transform box got focus; pushed to undo on its first edit
// 12-10 l: several props at once. multi = the selected rows (sel = the last one clicked). With more than one the gizmo sits on
// pivot (an empty at their box centre) and every change of the pivot is applied to all of them (pv0: matrices at the start).
// Groups (chap.<id>.groups: arrays of prop ids) select together on a click; Alt+click takes just the one prop.
let multi = [], pivot = null, pv0 = null, hb = null;
const groups = () => TOWN.chapEd().groups || [];
const groupOf = r => r && groups().find(gr => gr.includes(r.id));
const tgt = () => multi.length > 1 ? pivot : sel && sel.grp;
const $ = id => document.getElementById(id);
const ED = () => TOWN.ED;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(TOWN.EDKEY, JSON.stringify(ED())); } catch (e) {} status(); }, 150); };
const snap = () => { undo.push(JSON.stringify(ED())); if (undo.length > 60) undo.shift(); };
const r3 = v => Math.round(v * 1000) / 1000, deg = r => Math.round(r * 180 / Math.PI * 10) / 10;

// ---------- view3d hooks ----------
const build0 = V3.build;
V3.build = function (...a) {
  lastBuild = a; detach();
  const r = build0.apply(this, a);
  if (on) attach();
  return r;
};
const render0 = V3.render;
V3.render = function () {
  if (!on || !edCam || !V3.scene) return render0.apply(this, arguments);
  const R = V3.renderer, w = innerWidth, h = innerHeight, c = R.domElement;
  if (c.width !== Math.floor(w * R.getPixelRatio()) || c.height !== Math.floor(h * R.getPixelRatio())) R.setSize(w, h, false);
  if (edCam.aspect !== w / h) { edCam.aspect = w / h; edCam.updateProjectionMatrix(); }
  moveCam();
  orbit.update();
  const O = V3.dbgO(); if (O && O.sky) O.sky.position.set(edCam.position.x, 0, edCam.position.z);
  if (helper) helper.update();
  R.render(V3.scene, edCam);
};

// ---------- scene attachments (taken out before every build: view3d's dispose would free the gizmo) ----------
function detach() {
  const S = V3.scene;
  if (tc) { tc.detach(); if (S) S.remove(tc); }
  if (helper && S) S.remove(helper);
  if (work && S) S.remove(work);
  if (pivot && S) S.remove(pivot);
  if (hb && S) S.remove(hb);
  if (S && fog0) { S.fog.near = fog0[0]; S.fog.far = fog0[1]; }
}
function attach() {
  const S = V3.scene; if (!S) return;
  S.add(tc); S.add(helper); S.add(work); S.add(pivot); S.add(hb); helper.visible = hb.visible = false;
  fog0 = [S.fog.near, S.fog.far]; applyLook();
  const id = sel && sel.id, ids = multi.map(r => r.id); sel = null; multi = [];
  if (id) setTimeout(() => { const rows = ids.map(i => TOWN.REG.find(r => r.id === i)).filter(Boolean); selectSet(rows, rows.find(r => r.id === id) || rows[0] || null); }, 0);
  else select(null);
}
function applyLook() {
  const S = V3.scene; if (!S || !fog0) return;
  const nf = $("le-nofog") && $("le-nofog").checked;
  S.fog.near = nf ? 1e4 : fog0[0]; S.fog.far = nf ? 2e4 : fog0[1];
  work.intensity = $("le-work") && $("le-work").checked ? 0.35 : 0;
}
function rebuild() { clearTimeout(rebuildT); rebuildT = setTimeout(() => { if (lastBuild) V3.build(...lastBuild); }, 250); }

// ---------- edits ----------
// write the selected prop's transform into the edit table (an added prop keeps it in its add entry)
function record(r) {
  const g = r.grp, e = { pos: g.position.toArray().map(r3), rot: [g.rotation.x, g.rotation.y, g.rotation.z].map(r3), scl: g.scale.toArray().map(r3) };
  const ce = TOWN.chapEd();
  if (r.added) Object.assign(ce.add[r.ai], e);
  else { const old = ce.set[r.id] || {}; ce.set[r.id] = Object.assign({}, e, old.hide ? { hide: true } : {}); }
  TOWN.syncGlass(g); save();
}
function setHide(r, hide, noSnap) {
  const ce = TOWN.chapEd(); if (!noSnap) snap();
  if (r.added) { ce.add[r.ai].hide = hide || undefined; }
  else if (hide) ce.set[r.id] = Object.assign(ce.set[r.id] || {}, { hide: true });
  else if (ce.set[r.id]) { delete ce.set[r.id].hide; if (!ce.set[r.id].pos) delete ce.set[r.id]; }
  r.grp.visible = !hide; save(); if (hide && multi.includes(r)) selectSet(multi.filter(q => q !== r)); panel();
}
function resetOne(r) {
  if (r.added) return;
  snap(); delete TOWN.chapEd().set[r.id];
  const b = r.grp.userData.base; TOWN.applyEdit(r.grp, b); save(); panel();
}
function addProp(k, pos, rot, scl, quiet) {
  if (!quiet) snap();
  const ce = TOWN.chapEd(), e = { k, pos: pos.map(r3), rot: (rot || [0, 0, 0]).map(r3) }; if (scl) e.scl = scl.map(r3);
  ce.add.push(e); const ai = ce.add.length - 1;
  const add = m => { V3.scene.add(m); return m; }, V0 = () => new T.Vector3();
  TOWN.prop(add, V0, k, 0, 0, 0, 0, 1, { id: "+" + k + "#" + (ai + 1), added: true, ai, edit: e }, g => {});
  save();
  // the file is loaded already for every kind in PROP, so the prop is in REG now
  const r = TOWN.REG.find(q => q.added && q.ai === ai); if (r && !quiet) select(r);
  return r;
}
function removeAdded(r, noSnap) {
  if (!noSnap) snap();
  const ce = TOWN.chapEd(); ce.add.splice(r.ai, 1);
  V3.scene.remove(r.grp); TOWN.REG.splice(TOWN.REG.indexOf(r), 1);
  const ren = {};   // added props after it are renumbered: keep their group entries pointing at them
  for (const q of TOWN.REG) if (q.added && q.ai > r.ai) { const o = q.id; q.ai--; q.id = "+" + q.k + "#" + (q.ai + 1); ren[o] = q.id; }
  if (ce.groups) { ce.groups = ce.groups.map(gr => gr.filter(i => i !== r.id).map(i => ren[i] || i)).filter(gr => gr.length > 1); if (!ce.groups.length) delete ce.groups; }
  selectSet(multi.filter(q => q !== r)); save();
}
// several at once: hide, duplicate, delete (one undo step each)
function eachSel(fn) { const rows = multi.slice(); if (!rows.length) return; snap(); fn(rows); panel(); }
function hideSel() { eachSel(rows => rows.forEach(r => setHide(r, true, true))); }
function dupSel() {
  eachSel(rows => { const out = rows.map(r => { const g = r.grp, d = new T.Vector3(0.6, 0, 0).applyQuaternion(g.quaternion); return addProp(r.k, g.position.clone().add(d).toArray(), [g.rotation.x, g.rotation.y, g.rotation.z], g.scale.toArray(), true); }).filter(Boolean); selectSet(out); });
}
function delSel() { eachSel(rows => { rows.filter(r => r.added).sort((a, b) => b.ai - a.ai).forEach(r => removeAdded(r, true)); rows.filter(r => !r.added).forEach(r => setHide(r, true, true)); }); }
function makeGroup() {
  if (multi.length < 2) return; snap();
  const ce = TOWN.chapEd(), ids = multi.map(r => r.id);
  ce.groups = (ce.groups || []).map(gr => gr.filter(i => !ids.includes(i))).filter(gr => gr.length > 1).concat([ids]);
  save(); panel();
}
function ungroup() {
  const ce = TOWN.chapEd(), ids = multi.map(r => r.id); if (!ce.groups) return; snap();
  ce.groups = ce.groups.filter(gr => !gr.some(i => ids.includes(i))); if (!ce.groups.length) delete ce.groups;
  save(); panel();
}
function doUndo() {
  if (!undo.length) return;
  TOWN.ED = JSON.parse(undo.pop()); save(); rebuild();
}

// ---------- selection ----------
// one prop (a click): its whole group comes along unless alone (Alt+click)
function select(r, alone) {
  const gr = !alone && groupOf(r);
  selectSet(gr ? gr.map(i => TOWN.REG.find(q => q.id === i)).filter(q => q && q.grp.visible) : r ? [r] : [], r);
}
function selectSet(rows, primary) {
  multi = rows.filter(Boolean); sel = primary && multi.includes(primary) ? primary : multi[multi.length - 1] || null; pv0 = null;
  if (!tc) return;
  if (multi.length > 1) {
    const b = selBox(); pivot.position.copy(b.getCenter(new T.Vector3())); pivot.rotation.set(0, 0, 0); pivot.scale.set(1, 1, 1);
    tc.attach(pivot); helper.visible = false; hb.box.copy(b); hb.visible = true;
  } else if (sel) { tc.attach(sel.grp); helper.setFromObject(sel.grp); helper.visible = true; hb.visible = false; }
  else { tc.detach(); helper.visible = hb.visible = false; }
  panel();
}
function selBox() { const b = new T.Box3(); for (const r of multi) b.expandByObject(r.grp); return b; }
// the pivot moved / turned / scaled: the same change goes to every selected prop
function capture() { pivot.updateMatrixWorld(true); pv0 = { inv: pivot.matrixWorld.clone().invert(), m: multi.map(r => { r.grp.updateMatrixWorld(true); return r.grp.matrixWorld.clone(); }) }; }
function applyPivot() {
  if (!pv0) capture();
  pivot.updateMatrixWorld(true); const D = pivot.matrixWorld.clone().multiply(pv0.inv);
  multi.forEach((r, i) => { const g = r.grp, w = D.clone().multiply(pv0.m[i]).premultiply(g.parent.matrixWorld.clone().invert()); w.decompose(g.position, g.quaternion, g.scale); g.updateMatrixWorld(true); record(r); });
  hb.box.copy(selBox());
}
function pick(ev) {
  const rc = new T.Raycaster(), m = new T.Vector2(ev.clientX / innerWidth * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1);
  rc.setFromCamera(m, edCam);
  const vis = TOWN.REG.filter(r => r.grp.visible && r.grp.parent), byObj = new Map(vis.map(r => [r.grp, r]));
  const hits = rc.intersectObjects(vis.map(r => r.grp), true);
  let hit = null; for (const h of hits) { let o = h.object; while (o && !byObj.has(o)) o = o.parent; if (o) { hit = byObj.get(o); break; } }
  if (ev.shiftKey || ev.ctrlKey) {   // add to / take out of the selection (with the group, unless Alt)
    if (!hit) return;
    const gr = !ev.altKey && groupOf(hit), rows = gr ? gr.map(i => TOWN.REG.find(q => q.id === i)).filter(q => q && q.grp.visible) : [hit];
    return multi.includes(hit) ? selectSet(multi.filter(q => !rows.includes(q))) : selectSet(multi.concat(rows.filter(q => !multi.includes(q))), hit);
  }
  select(hit, ev.altKey);
}
function focus() {
  if (!multi.length) return;
  const b = selBox(), c = b.getCenter(new T.Vector3()), rad = Math.max(1.5, b.getSize(new T.Vector3()).length());
  const d = edCam.position.clone().sub(orbit.target).normalize();
  orbit.target.copy(c); edCam.position.copy(c).addScaledVector(d, rad * 1.6);
}
// arrow keys / PageUp / PageDown slide the camera and its target over the ground
function moveCam() {
  const f = (keys.arrowup ? 1 : 0) - (keys.arrowdown ? 1 : 0), s = (keys.arrowright ? 1 : 0) - (keys.arrowleft ? 1 : 0), u = (keys.pageup ? 1 : 0) - (keys.pagedown ? 1 : 0);
  if (!f && !s && !u) return;
  const fw = orbit.target.clone().sub(edCam.position); fw.y = 0; fw.normalize();
  const rt = new T.Vector3(-fw.z, 0, fw.x), k = Math.max(0.05, edCam.position.distanceTo(orbit.target) * 0.02) * (keys.shift ? 3 : 1);
  const mv = fw.multiplyScalar(f * k).add(rt.multiplyScalar(s * k)).add(new T.Vector3(0, u * k, 0));
  edCam.position.add(mv); orbit.target.add(mv);
}

// ---------- panel ----------
function css() {
  const st = document.createElement("style");
  st.textContent = `
  #leBtn { position: fixed; right: 76px; top: 10px; z-index: 30; font-size: 12px; padding: 4px 9px; opacity: .55; }
  #leBtn:hover, #leBtn.on { opacity: 1; } #leBtn.on { outline: 1px solid #7fd0ff; }
  #leOv { position: fixed; inset: 0; z-index: 25; cursor: crosshair; }
  #lePn { position: fixed; left: 10px; top: 10px; z-index: 31; width: 310px; max-height: calc(100vh - 20px); overflow: auto; background: rgba(8,10,16,0.95); border: 1px solid #23405a; border-radius: 8px; padding: 10px; font-size: 12px; color: #dfe6f4; }
  #lePn h4 { margin: 10px 0 5px; font-size: 13px; color: #7fd0ff; font-weight: normal; } #lePn h4:first-child { margin-top: 0; }
  #lePn .dim { color: #8a92a8; font-size: 11px; line-height: 1.5; } #lePn .warn { color: #e8b070; font-size: 11px; margin-top: 4px; }
  #lePn .row { display: flex; gap: 5px; align-items: center; margin: 4px 0; flex-wrap: wrap; }
  #lePn .row > span.l { width: 34px; color: #9aa3b8; }
  #lePn input[type=number] { width: 72px; background: #11151f; color: #e8eefc; border: 1px solid #39405a; border-radius: 4px; padding: 2px 4px; font: inherit; }
  #lePn select { background: #11151f; color: #e8eefc; border: 1px solid #39405a; border-radius: 4px; font: inherit; padding: 2px; }
  #lePn button { font-size: 12px; padding: 3px 8px; } #lePn button.cur { outline: 1px solid #7fd0ff; }
  #lePn .prm { display: grid; grid-template-columns: 1fr 64px; gap: 3px 6px; align-items: center; }
  #lePn .prm input[type=range] { grid-column: 1 / 3; width: 100%; margin: 0 0 4px; }
  #lePn .prm .chg { color: #ffd27a; }
  #lePn details summary { cursor: pointer; color: #7fd0ff; margin: 10px 0 5px; font-size: 13px; }`;
  document.head.appendChild(st);
}
function status() { const el = $("le-st"); if (!el) return; const ce = TOWN.ED.chap && TOWN.ED.chap[TOWN.CHAP] || {}; const n = Object.keys(ce.set || {}).length, a = (ce.add || []).length, p = Object.keys(TOWN.ED.param || {}).length; el.textContent = `장 ${TOWN.CHAP || "-"} · 소품 ${TOWN.REG.length}개 · 고친 것 ${n} · 추가 ${a} · 바꾼 파라미터 ${p}`; }
function panel() {
  if (!pn) return;
  const r = sel, g = tgt(), ce = TOWN.chapEd(), n = multi.length, gr = groupOf(r), inG = n > 1 && gr && gr.length === n && multi.every(q => gr.includes(q.id));
  const hid = TOWN.REG.filter(q => !q.grp.visible);
  const v3 = (pre, a, conv) => ["X", "Y", "Z"].map((ax, i) => `<input type="number" step="${pre === "r" ? 1 : pre === "s" ? 0.01 : 0.05}" data-f="${pre}${i}" value="${conv(a[i])}" title="${ax}">`).join("");
  pn.innerHTML = `
  <h4>레벨 편집 <span class="dim">(F2로 닫기)</span></h4>
  <div class="dim" id="le-st"></div>
  <div class="dim">클릭: 고르기 · Shift/Ctrl+클릭: 더하기·빼기 · Alt+클릭: 그룹에서 하나만 · 왼쪽 끌기: 돌아보기 · 오른쪽 끌기: 옮겨 보기 · 휠: 가까이<br>Ctrl+G 그룹 · Ctrl+Shift+G 그룹 풀기 · W 이동 · E 회전 · R 크기 · Q 월드/로컬 · F 초점 · H 숨기기 · Ctrl+D 복제 · Ctrl+Z 되돌리기 · 방향키/PgUp·PgDn 카메라 이동(Shift 빠르게)</div>
  <div class="row"><label><input type="checkbox" id="le-nofog" ${$("le-nofog") && $("le-nofog").checked ? "checked" : ""}> 안개 끄기</label><label><input type="checkbox" id="le-work" ${$("le-work") && $("le-work").checked ? "checked" : ""}> 작업등</label><label><input type="checkbox" id="le-snap" ${$("le-snap") && $("le-snap").checked ? "checked" : ""}> 스냅</label></div>
  <div class="row"><button id="le-undo" ${undo.length ? "" : "disabled"}>되돌리기 Ctrl+Z (${undo.length})</button></div>
  <h4>선택</h4>
  ${r ? `
    ${n > 1 ? `<div>${n}개 선택 <span class="dim">${inG ? "· 그룹" : ""} · 마지막: ${KO[r.k] || r.k}</span></div>
    <div class="row"><button id="le-grp" ${inG ? "disabled" : ""}>그룹 만들기 Ctrl+G</button><button id="le-ungrp" ${multi.some(q => groupOf(q)) ? "" : "disabled"}>그룹 풀기</button></div>
    <div class="dim">값은 묶음 가운데 기준입니다. 하나만 고치려면 Alt+클릭.</div>`
    : `<div>${KO[r.k] || r.k} <span class="dim">${r.id}${r.added ? " · 추가한 것" : ce.set[r.id] ? " · 고침" : ""}${gr ? " · 그룹 안(Alt+클릭으로 골랐음)" : ""}</span></div>${gr ? `<div class="row"><button id="le-ungrp">그룹 풀기</button></div>` : ""}`}
    <div class="row"><button data-m="translate" class="${tc.mode === "translate" ? "cur" : ""}">이동 W</button><button data-m="rotate" class="${tc.mode === "rotate" ? "cur" : ""}">회전 E</button><button data-m="scale" class="${tc.mode === "scale" ? "cur" : ""}">크기 R</button><button id="le-space">${tc.space === "local" ? "로컬" : "월드"} Q</button></div>
    <div class="row"><span class="l">위치</span>${v3("p", g.position.toArray(), x => r3(x))}</div>
    <div class="row"><span class="l">회전°</span>${v3("r", [g.rotation.x, g.rotation.y, g.rotation.z], deg)}</div>
    <div class="row"><span class="l">크기</span>${v3("s", g.scale.toArray(), x => r3(x))}</div>
    <div class="row"><span class="l">배율</span><input type="number" step="0.05" data-f="u" value="1" title="지금 크기에 곱하기"><button id="le-uni">곱하기</button></div>
    <div class="dim">위치 m (Y = 높이) · 회전 도 · 크기는 파일 대비 배율</div>
    <div class="row"><button id="le-focus">초점 F</button><button id="le-dup">복제</button><button id="le-hide">숨기기 H</button>${n > 1 ? `<button id="le-del">삭제 Del</button>` : r.added ? `<button id="le-del">삭제</button>` : `<button id="le-reset">원래대로</button>`}</div>
    ${LAMPK.has(r.k) || r.k === "pole" ? `<div class="warn">가로등의 빛 · 빛기둥 · 판정 위치는 레벨 데이터(lab)를 따르므로 소품을 옮겨도 함께 움직이지 않습니다.</div>` : ""}
  ` : `<div class="dim">화면의 소품을 클릭하세요. 연석 · 창문 · 집 몸체는 묶음으로 그려서 하나씩 고를 수 없고, 아래 파라미터로 조절합니다.</div>`}
  ${hid.length ? `<div class="row"><span class="dim">숨긴 소품 ${hid.length}개</span><select id="le-hid">${hid.map(q => `<option value="${q.id}">${KO[q.k] || q.k} ${q.id}</option>`).join("")}</select><button id="le-show">보이기</button></div>` : ""}
  <h4>소품 추가</h4>
  <div class="row"><select id="le-kind">${Object.keys(TOWN.PROP).map(k => `<option value="${k}">${KO[k] || k}</option>`).join("")}</select><button id="le-add">화면 가운데에 추가</button></div>
  <details ${pn.dataset.prm ? "open" : ""} id="le-prmd"><summary>배치 파라미터</summary>
    <div class="dim">바꾸면 이 장을 다시 짓습니다. 모든 장에 함께 적용됩니다. 노란 이름 = 기본값과 다름.</div>
    <div class="prm">${PARAMS.map(([k, lb, mn, mx, st]) => { const v = TOWN.PR[k], ch = (TOWN.ED.param || {})[k] !== undefined; return `<span class="${ch ? "chg" : ""}" title="기본 ${TOWN.PARAM_DEF[k]}">${lb}</span><input type="number" data-p="${k}" min="${mn}" max="${mx}" step="${st}" value="${v}"><input type="range" data-p="${k}" min="${mn}" max="${mx}" step="${st}" value="${v}">`; }).join("")}</div>
    <div class="row"><button id="le-prm0">파라미터 모두 기본값</button></div>
  </details>
  <h4>저장</h4>
  <div class="dim">작업은 이 브라우저에 자동으로 남습니다. 다른 사람(공개판)에게 보이려면 파일로 저장해 story/town_edits.js에 덮어쓰세요.</div>
  ${LOCAL ? `<div class="row"><button id="le-apply" title="이 장의 수정 · 추가와 배치 파라미터를 story/town_edits.js에 바로 씁니다. 다른 장은 파일 값 그대로.">장 ${TOWN.CHAP} 바로 적용 (이 PC)</button><span class="dim" id="le-apst"></span></div>` : ""}
  <div class="row"><button id="le-save">파일로 저장</button><button id="le-copy">JSON 복사</button><button id="le-drop">작업본 버리기</button></div>
  <div class="row"><button id="le-chap0">이 장의 소품 수정 모두 지우기</button></div>`;
  status();
}
function onPanel(ev) {
  const t = ev.target, r = sel;
  if (t.dataset.m) { tc.setMode(t.dataset.m); panel(); return; }
  const id = t.id;
  if (id === "le-space") { tc.setSpace(tc.space === "local" ? "world" : "local"); panel(); }
  else if (id === "le-undo") doUndo();
  else if (id === "le-focus") focus();
  else if (id === "le-dup" && r) dupSel();
  else if (id === "le-hide" && r) hideSel();
  else if (id === "le-del" && r) delSel();
  else if (id === "le-reset" && r) resetOne(r);
  else if (id === "le-grp") makeGroup();
  else if (id === "le-ungrp") ungroup();
  else if (id === "le-uni" && r) { const k = +pn.querySelector('[data-f="u"]').value || 1; snap(); if (multi.length > 1) { capture(); pivot.scale.multiplyScalar(k); applyPivot(); pv0 = null; } else { r.grp.scale.multiplyScalar(k); record(r); } panel(); }
  else if (id === "le-show") { const q = TOWN.REG.find(x => x.id === $("le-hid").value); if (q) { setHide(q, false); select(q); } }
  else if (id === "le-add") { const c = orbit.target; addProp($("le-kind").value, [c.x, 0, c.z]); }
  else if (id === "le-prm0") { snap(); TOWN.ED.param = {}; save(); rebuild(); }
  else if (id === "le-save") saveFile();
  else if (id === "le-apply") applyLocal();
  else if (id === "le-copy") { navigator.clipboard && navigator.clipboard.writeText(JSON.stringify(TOWN.ED, null, 1)); t.textContent = "복사함"; }
  else if (id === "le-drop") { if (confirm("이 브라우저의 작업본을 버리고 town_edits.js 값으로 돌아갈까요?")) { snap(); try { localStorage.removeItem(TOWN.EDKEY); } catch (e) {} TOWN.ED = window.TOWN_EDITS ? JSON.parse(JSON.stringify(window.TOWN_EDITS)) : {}; rebuild(); } }
  else if (id === "le-chap0") { if (confirm(`장 ${TOWN.CHAP}의 소품 수정 · 추가를 모두 지울까요? (Ctrl+Z로 되돌릴 수 있음)`)) { snap(); TOWN.ED.chap[TOWN.CHAP] = { set: {}, add: [] }; save(); rebuild(); } }
  else if (id === "le-nofog" || id === "le-work") applyLook();
  else if (id === "le-snap") snapMode();
  else if (t.id === "le-prmd" || t.closest("summary")) setTimeout(() => { pn.dataset.prm = $("le-prmd").open ? "1" : ""; }, 0);
}
function onInput(ev) {
  const t = ev.target, r = sel;
  if (t.dataset.p) {   // a placement parameter: number box and slider move together, then rebuild
    const k = t.dataset.p, v = +t.value; if (!isFinite(v)) return;
    pn.querySelectorAll(`[data-p="${k}"]`).forEach(x => { if (x !== t) x.value = v; });
    if (!rebuildT || !TOWN.ED.param || TOWN.ED.param[k] === undefined) snap();
    TOWN.ED.param = TOWN.ED.param || {};
    if (v === TOWN.PARAM_DEF[k]) delete TOWN.ED.param[k]; else TOWN.ED.param[k] = v;
    save(); rebuild(); return;
  }
  const f = t.dataset.f; if (!f || !r || f === "u") return;
  const v = +t.value; if (!isFinite(v)) return;
  const i = +f[1], g = tgt(), many = multi.length > 1;
  if (pend) { undo.push(pend); if (undo.length > 60) undo.shift(); pend = null; }
  if (many && !pv0) capture();
  if (f[0] === "p") g.position.setComponent(i, v);
  else if (f[0] === "r") g.rotation[["x", "y", "z"][i]] = v * Math.PI / 180;
  else if (f[0] === "s" && v > 0) g.scale.setComponent(i, v);
  if (many) applyPivot(); else { record(r); helper.setFromObject(g); }
}
function dup(r) {
  const g = r.grp, d = new T.Vector3(0.6, 0, 0).applyQuaternion(g.quaternion);
  addProp(r.k, g.position.clone().add(d).toArray(), [g.rotation.x, g.rotation.y, g.rotation.z], g.scale.toArray());
}
function snapMode() {
  const s = $("le-snap") && $("le-snap").checked;
  tc.setTranslationSnap(s ? 0.1 : null); tc.setRotationSnap(s ? Math.PI / 12 : null); tc.setScaleSnap(s ? 0.05 : null);
}
// "바로 적용": only on this PC (page served from localhost). story/tools/edits_server.py on 8814 merges the current chapter
// (and the shared placement parameters) into story/town_edits.js; the published site never shows the button.
const LOCAL = location.hostname === "localhost" || location.hostname === "127.0.0.1";
async function applyLocal() {
  const st = $("le-apst"), ch = TOWN.CHAP, c = (TOWN.ED.chap || {})[ch] || { set: {}, add: [] };
  st.textContent = "쓰는 중…";
  try {
    const res = await fetch("http://127.0.0.1:8814/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chap: ch, data: c, param: TOWN.ED.param || {} }) });
    const j = await res.json(); if (!j.ok) throw new Error(j.error || res.status);
    window.TOWN_EDITS = j.edits;
    st.textContent = `적용함 ${new Date().toLocaleTimeString("ko-KR", { hour12: false })} · 고친 것 ${Object.keys(c.set || {}).length} · 추가 ${(c.add || []).length}`;
  } catch (e) {
    st.textContent = "저장 서버가 꺼져 있습니다: python -I story/tools/edits_server.py";
  }
}
async function saveFile() {
  const txt = "// Level edits from the in-game editor (leveledit.js). param: placement parameters; chap.<id>.set: per-prop transforms\n// (three.js metres / radians) keyed by kind@x,y of the default layout; chap.<id>.add: props added in the editor.\nwindow.TOWN_EDITS = " + JSON.stringify(TOWN.ED, null, 1) + ";\n";
  if (window.showSaveFilePicker) {
    try { const h = await showSaveFilePicker({ suggestedName: "town_edits.js", types: [{ description: "JavaScript", accept: { "text/javascript": [".js"] } }] }); const w = await h.createWritable(); await w.write(txt); await w.close(); $("le-save").textContent = "저장함"; return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/javascript" })); a.download = "town_edits.js"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- open / close ----------
function load(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
// r128's examples/js TransformControls has the gizmo's space test inverted ("mode === 'scale' ? space : 'local'"), so translate and
// rotate handles are always drawn on the prop's own axes while the drag moves along the world ones: a turned prop goes the wrong way.
// Load its text and fix that line before running it.
function loadTC() {
  return fetch(CDN + "TransformControls.js").then(r => r.text()).then(src => {
    const bad = "const space = this.mode === 'scale' ? this.space : 'local';";
    if (src.includes(bad)) src = src.replace(bad, "const space = this.mode === 'scale' ? 'local' : this.space;");
    const s = document.createElement("script"); s.textContent = src; document.head.appendChild(s);
  });
}
// r128's scale gizmo only has tiny white uniform-scale boxes at the axis tips. Add a big yellow cube in the middle (axis "XYZ").
// TC scales "XYZ" by |end|/|start| from the gizmo centre, which explodes when the grab is on the centre itself, so while it is
// dragged the objectChange handler replaces that with a screen drag: right / up grows, left / down shrinks.
let uni = null; const ptr = [0, 0];
function addUniformHandle(tc) {
  const gz = tc.children.find(c => c.gizmo && c.picker); if (!gz) return;
  const vis = new T.Mesh(new T.BoxGeometry(0.2, 0.2, 0.2), new T.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  const hit = new T.Mesh(new T.BoxGeometry(0.34, 0.34, 0.34), new T.MeshBasicMaterial({ visible: false }));
  vis.name = hit.name = "XYZ"; vis.renderOrder = Infinity;
  gz.gizmo.scale.add(vis); gz.picker.scale.add(hit);
}
function init() {
  if (ready) return ready;
  ready = (T.OrbitControls ? Promise.resolve() : load(CDN + "OrbitControls.js")).then(() => T.TransformControls ? 0 : loadTC()).then(() => {
    ov = document.createElement("div"); ov.id = "leOv"; ov.hidden = true; document.body.appendChild(ov);
    pn = document.createElement("div"); pn.id = "lePn"; pn.hidden = true; document.body.appendChild(pn);
    edCam = new T.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 600);
    orbit = new T.OrbitControls(edCam, ov); orbit.screenSpacePanning = false; orbit.enableDamping = false; orbit.maxPolarAngle = Math.PI * 0.495;
    tc = new T.TransformControls(edCam, ov); tc.setSize(0.9); addUniformHandle(tc);
    tc.addEventListener("dragging-changed", e => {
      orbit.enabled = !e.value; uni = e.value && tc.mode === "scale" && tc.axis === "XYZ" && sel ? { x: ptr[0], y: ptr[1], s: tgt().scale.clone() } : null;
      if (e.value) { snap(); if (multi.length > 1) capture(); } else { pv0 = null; panel(); }
    });
    tc.addEventListener("objectChange", () => {
      if (!sel) return;
      const g = tgt();
      if (uni) g.scale.copy(uni.s).multiplyScalar(Math.exp(((ptr[0] - uni.x) - (ptr[1] - uni.y)) * 0.004));
      if (multi.length > 1) applyPivot(); else { record(sel); helper.setFromObject(sel.grp); }
    });
    addEventListener("pointermove", e => { ptr[0] = e.clientX; ptr[1] = e.clientY; }, true);
    helper = new T.BoxHelper(undefined, 0x7fd0ff); helper.visible = false;
    pivot = new T.Object3D(); hb = new T.Box3Helper(new T.Box3(), 0xffd27a); hb.visible = false;
    work = new T.AmbientLight(0xffffff, 0);
    ov.addEventListener("pointerdown", e => { downAt = [e.clientX, e.clientY, tc.axis]; });
    ov.addEventListener("pointerup", e => { if (e.button === 0 && downAt && !downAt[2] && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 5 && !tc.dragging) pick(e); downAt = null; });
    ov.addEventListener("contextmenu", e => e.preventDefault());
    pn.addEventListener("click", onPanel);
    pn.addEventListener("input", onInput); pn.addEventListener("change", onInput);
    // a transform box: keep the state from before the first keystroke, so Ctrl+Z undoes the typed value
    pn.addEventListener("focusin", e => { const f = e.target.dataset && e.target.dataset.f; pend = f && f !== "u" ? JSON.stringify(ED()) : null; });
    pn.addEventListener("focusout", () => { pv0 = null; });
  });
  return ready;
}
async function toggle(want) {
  want = want === undefined ? !on : want;
  if (want === on) return;
  if (want) {
    if (!V3.scene) return;
    await init();
    on = true;
    if (document.pointerLockElement) document.exitPointerLock();
    const st = window.__story; if (st) { speed0 = st.speed; st.speed = -1; }   // speed < 0: the story loop runs no sim steps (paused)
    const gc = V3.cam; edCam.position.copy(gc.position); edCam.quaternion.copy(gc.quaternion);
    const dir = new T.Vector3(0, 0, -1).applyQuaternion(gc.quaternion);
    const t = dir.y < -0.05 ? Math.min(25, gc.position.y / -dir.y) : 8;
    orbit.target.copy(gc.position).addScaledVector(dir, t); orbit.update();
    ov.hidden = pn.hidden = false; btn.classList.add("on");
    attach(); snapMode(); panel();
  } else {
    on = false; detach(); select(null);
    const st = window.__story; if (st) st.speed = speed0;
    ov.hidden = pn.hidden = true; btn.classList.remove("on");
    for (const k in keys) keys[k] = false;
  }
}
// keys: while the editor is open none reach the game (its listener is on window, bubbling)
addEventListener("keydown", e => {
  if (e.key === "F2") { e.preventDefault(); e.stopPropagation(); toggle(); return; }
  if (!on) return;
  e.stopPropagation();
  const typing = e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== "checkbox" && e.target.type !== "range";
  // Ctrl+Z is the editor's undo even inside a number box (the browser's own text undo would only undo the typing)
  if (e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); if (typing) e.target.blur(); doUndo(); return; }
  if (typing) return;
  const k = e.key.toLowerCase(); keys[k] = true;
  if (e.ctrlKey && k === "d") { e.preventDefault(); if (sel) dupSel(); return; }
  if (e.ctrlKey && k === "g") { e.preventDefault(); if (e.shiftKey) ungroup(); else makeGroup(); return; }
  if (k.startsWith("arrow") || k === "pageup" || k === "pagedown" || k === " ") e.preventDefault();
  if (k === "w") { tc.setMode("translate"); panel(); }
  else if (k === "e") { tc.setMode("rotate"); panel(); }
  else if (k === "r") { tc.setMode("scale"); panel(); }
  else if (k === "q") { tc.setSpace(tc.space === "local" ? "world" : "local"); panel(); }
  else if (k === "f") focus();
  else if ((k === "h" || k === "delete") && sel) { if (k === "delete") delSel(); else hideSel(); }
  else if (k === "escape") select(null);
}, true);
addEventListener("keyup", e => { if (!on) return; e.stopPropagation(); keys[e.key.toLowerCase()] = false; }, true);
addEventListener("blur", () => { for (const k in keys) keys[k] = false; });

css();
btn = document.createElement("button"); btn.id = "leBtn"; btn.textContent = "레벨 편집"; btn.title = "F2";
btn.addEventListener("click", () => toggle()); document.body.appendChild(btn);
window.LEVEL_EDIT = { toggle, get on() { return on; }, get sel() { return sel; }, get multi() { return multi; }, select, selectSet, makeGroup, ungroup, PARAMS };
})();
