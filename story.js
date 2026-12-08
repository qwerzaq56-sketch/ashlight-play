// 「전등을 단 아이」 main story player: chapters from data.js in order, the lab sim (lab/sim.js) for movement,
// shadows, lamps and puzzles, a 2D canvas view with a darkness layer, dialogue with 찬성/반대/침묵 choices and
// hidden stats (낙관 · 비관 · 현실감).
(function () {
"use strict";
const L = window.Lab, D = window.STORY, m = D.m;
// plan coordinates (metres) -> the widened map (see WIDEN in lab/levels/34_s4alley.js); m() stays for lengths and radii
const mx = v => g.lv.X(m(v)), my = v => g.lv.Y(m(v));
const LEVELS = window.LAB_LEVELS || [];
L.P.kill = 99; L.P.maxHit = 1; L.P.walk = 200;   // walk 2 m/s here (the lab walks 3 m/s); running stays 4.8 m/s          // the flash never destroys a shadow, one cell per flash
const WEAK = 8;                          // seconds the lamp stays weak after a flash
const $ = id => document.getElementById(id);
const cv = $("cv"), cx = cv.getContext("2d");
const dk = document.createElement("canvas"), dx = dk.getContext("2d");
const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };

// ---------------- run state ----------------
const ST = {
  ci: 0, stats: { opt: 0, pes: 0, real: 0 }, real: {}, log: [],
  unlock: { flash: false, hood: false, throw: false, bear: false },
  m10: null, m13: null, look: "lit",
};
function freshState() { Object.assign(ST, { ci: 0, stats: { opt: 0, pes: 0, real: 0 }, real: {}, log: [], unlock: { flash: false, hood: false, throw: false, bear: false }, m10: null, m10done: 0, m13: null, look: "lit", at: null }); }
// what a chapter starts from: replaying the same chapter (retry, resume) goes back to it, so its choices count once
const RUN_KEYS = ["stats", "real", "log", "unlock", "m10", "m10done", "m13", "look"];
function chapterStartState(i) {
  if (ST.at && ST.at.ci === i) { const a = JSON.parse(JSON.stringify(ST.at.s)); for (const k of RUN_KEYS) ST[k] = a[k]; }
  else { const s = {}; for (const k of RUN_KEYS) s[k] = ST[k]; ST.at = { ci: i, s: JSON.parse(JSON.stringify(s)) }; }
}
function unlockFor(ci) {   // jumping straight into a chapter: what the story has opened by then
  const ix = id => D.CH.findIndex(c => c.id === id);
  ST.unlock.bear = ci > ix("m4"); ST.unlock.flash = ci > ix("m5"); ST.unlock.hood = ci > ix("m7"); ST.unlock.throw = ci > ix("m9");
}
function save() { store("ashlight_story2", { ci: ST.ci, stats: ST.stats, real: ST.real, log: ST.log, unlock: ST.unlock, m10: ST.m10, m10done: ST.m10done, m13: ST.m13, look: ST.look, at: ST.at }); }

// ---------------- chapter runtime ----------------
let ch = null, g = null, cs = null;   // chapter data, sim game, chapter script state
let mode = "title";                    // title | card | play | scene | end
let tip = null, wpPath = null;                        // { text, t0 }: the big hint card
let dlg = null;                        // { items, i, done }
let floats = [];                       // { sp, text, until }
let fx = [];                           // { kind, x, y, t0, dur, r }
let keys = {}, mouse = { x: 0, y: 0, l: false, r: false }, pressed = {};
let showStats = false, botDrive = null, lastT = performance.now(), simT = 0;

const HINTS = {   // puzzle monologues (혼잣말): after some seconds, after being caught, on an event, or at a place
  m4: [{ t: 25, text: "셔터가 내려져 있어. 옆에 배전함이 있는데... 저걸 켜면 열리려나?" }, { t: 50, text: "갈래 골목 안쪽에 뭔가 반짝였는데... 퓨즈?" }, { ev: "fusepick", text: "배전함에 꽂으면 불이 들어올지도 몰라." }, { ev: "put", text: "셔터가 올라갔어. 주차장으로 갈 수 있어." },
        { caught: 2, text: "차 뒤 그림자는 셔터 쪽이랑 길 쪽을 번갈아 봐. 길 쪽을 볼 때 가로등까지 뛰자." }, { caught: 3, text: "계단 위에도 배전함이 있었어. 거기도 퓨즈가 필요해." }],
  m6: [{ t: 6, text: "계단이 깜깜해. 큰 가로등을 켜야 보이겠어. 퓨즈부터 찾자." }, { ev: "fusepick", text: "배전함 A 앞엔 그림자가 셋... 윗길 끝에 배전함이 하나 더 있었지." },
        { caught: 1, text: "섬광은 잠깐뿐이야. 쓰고 나면 한동안 불이 약해져." }, { caught: 2, text: "틈 속 그림자는 고개를 돌릴 때가 있어. 그때 지나가자." }, { t: 90, text: "스위치를 넘기면 전기가 앞 등으로 넘어가. 뒤는 꺼지니까 순서대로 가자." }],
  m8: [{ t: 6, text: "대문 틈마다 뭔가 있어. 후드를 쓰면 가까이 가야 들킬 거야." }, { caught: 1, text: "틈 그림자가 벽 쪽을 볼 때 하나씩 지나가면 돼." }, { ev: "fusepick", text: "이 퓨즈, 놀이 마당 배전함에 꽂아 보자." },
        { x: 160, y: 60, r: 14, text: "작업등 퓨즈가 두 개뿐이야. 뒤 등에서 뽑아서 앞 등에 꽂으면 되겠다." }, { caught: 3, text: "쪽문 안쪽은 밝아. 거기 숨어서 기다리자." }],
  m9: [{ t: 8, text: "꺼진 등은 빛을 던지면 켜져. 오른쪽 버튼이나 G." }, { caught: 1, text: "켜진 등 밑은 안전해. 등과 등을 이어서 가자." }, { x: 132, y: 70, r: 10, text: "물가 등을 켜면 징검다리가 보일 거야." },
        { caught: 2, text: "빛이 터지면 그 근처 그림자가 보러 와. 그림자 가까이엔 던지지 말자." }, { t: 120, text: "켜진 등 밑에 있으면 빛이 다시 차." }],
  m10: [{ t: 12, text: "건널목으로 갈까, 굴다리로 갈까." }, { x: 108, y: 44, r: 9, text: "경고등이 꺼져 있어. 빛을 던져 볼까. 열차가 지나가고, 건너편 길의 그림자가 저쪽으로 갈 때 건너자." },
        { x: 140, y: 44, r: 9, text: "굴다리 벽 틈에 하나 있어... 미리 후드를 쓰고 왼쪽 벽에 붙어 가자. 나가면 바로 계단이야." }, { caught: 1, text: "둑 너머 길에 하나가 오가. 등 밑에서 기다렸다가 멀어지면 계단으로." }],
};

// ---------------- guide: where to go, and a clear hint when the player is stuck or keeps getting caught ----------------
// objective: the next thing to walk to, from the state (fuse chain first, then the goal); null when there is nothing to walk to
function objective() {
  if (!g || !ch) return null;
  const S = g.S, p = S.pl, lv = g.lv, near1 = (list, label) => {
    let b = null, bd = 1e9; for (const o of list) { const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < bd) { bd = d; b = o; } }
    return b && { x: b.x, y: b.y, label: label(b) };
  };
  if (ch.id === "m1" && !cs.lit) {
    if (cs.st >= 8) return null;
    const i = cs.st <= 3 ? 0 : cs.st <= 5 ? 1 : 2, l = (lv.lamps || [])[i];
    return l ? { x: l.x, y: l.y, label: "가로등" } : null;
  }
  if (ch.id === "m12" || (ch.id === "m5" && cs.stage < 4)) return null;
  const empty = (lv.slots || []).filter(o => !S.slots[o.id]);
  if (p.fuse && empty.length) return near1(empty, o => o.name ? "배전함 · " + o.name : "배전함");
  if (!p.fuse && empty.length) {
    const loose = (lv.pickups || []).filter(k => k.kind === "fuse" && S.picks[k.id] > 0);
    if (loose.length) return near1(loose, () => "퓨즈");
  }
  if (!goalAllowed()) return null;
  const G = lv.goal; return { x: G.x, y: G.y, label: G.name || "앞으로", goal: true };
}
const TIPS = {
  run: "뛰면 발소리가 나. 그림자가 소리를 듣고 확인하러 왔다가, 나를 보면 쫓아와.\n그림자 근처에서는 Shift를 떼고 걸어서 가자.",
  watch: "그림자는 한자리에서 앞과 뒤를 번갈아 감시해.\n멀리서 지켜보다가, 내 쪽을 안 볼 때 지나가자. 켜진 가로등 밑은 안전해.",
  flash: "불을 다시 켜는 순간 번쩍해서 가까운 그림자에게 들켜.\n그림자에게서 멀리 떨어진 다음에 켜자.",
};
function showTip(text) { cs.tipT = simT; tip = { text, t0: simT }; }
function guide(dt, evs) {
  const p = g.S.pl, o = objective();
  // progress: getting closer to the objective, or any step of the puzzle
  if (o) { const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < cs.prog.best - 200 || cs.prog.key !== o.label) cs.prog = { best: d, t: cs.t, key: o.label }; else cs.prog.best = Math.min(cs.prog.best, d); }
  if (evs.some(e => ["put", "fusepick", "take", "pull", "checkpoint", "switch", "plant", "shotlamp"].includes(e.type))) cs.prog.t = cs.t;
  if (dlg || simT - cs.tipT < 25) return;
  // caught again and again: name the cause seen most, once per cause (and again after two more catches)
  const top = Object.entries(cs.causes).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 2 && (cs.tipSaid[top[0]] || 0) <= top[1] - 2) { cs.tipSaid[top[0]] = top[1]; showTip(TIPS[top[0]]); return; }
  // no progress for a while: where to go, plus the chapter's own last hint
  if (cs.t - cs.prog.t > 40) {
    cs.prog.t = cs.t;
    const where = !o ? "" : o.goal ? "화면의 노란 표시를 따라가면 돼." : o.label.startsWith("배전함") ? "퓨즈를 " + o.label + "에 꽂자. 노란 표시가 있는 곳이야." : o.label === "퓨즈" ? "퓨즈부터 찾자. 노란 표시가 있는 곳이야." : "노란 표시가 있는 곳으로 가 보자.";
    showTip([where, cs.lastHint].filter(Boolean).join("\n") || TIPS.watch);
  }
}

function setFloat(sp, text, sec, keysTo) { if (sp && window.SFX) SFX.voice(sp, text); floats.push({ sp, text, until: keysTo ? Infinity : simT + (sec || 4.5), keys: keysTo }); if (floats.length > 4) floats.splice(Math.max(0, floats.findIndex(f => !f.keys)), 1); }
// first time a control is taught: the line stays until one of its keys is pressed (pressed[] names: "f", "q", "rclick", ...)
function keyFloat(ks, text) { setFloat("", text, 0, ks); }
function say(lines, done) { if (!lines.length) { if (done) done(); return; } release(); dlg = { items: lines.map(([sp, text]) => ({ sp, text })), i: 0, done }; }
function talk(key, done) {
  const T = D.T[key], items = T.lines.map(([sp, text]) => ({ sp, text }));
  items.push({ choice: T.choices.map(c => c[0]), key, stat: T.stat, who: T.who, replies: T.choices.map(c => c[1]) });
  release(); dlg = { items, i: 0, done };
}
function choose(n) {
  const it = dlg.items[dlg.i]; if (!it || !it.choice) return;
  const delta = n === 0 ? 1 : n === 1 ? -1 : 0;
  ST.stats[it.stat] += delta;
  ST.log.push({ ch: ch.id, key: it.key, pick: ["찬성", "반대", "침묵"][n], line: it.choice[n], stat: it.stat, delta });
  dlg.items.splice(dlg.i + 1, 0, { sp: "나", text: it.choice[n] }, { sp: it.who, text: it.replies[n] });
  dlg.i++;
}
function advance() {
  if (!dlg) return;
  const it = dlg.items[dlg.i]; if (it && (it.choice || it.choice13)) return;
  dlg.i++;
  if (dlg.i >= dlg.items.length) { const d = dlg.done; dlg = null; if (d) d(); }
}

// shadows keep about a body apart (their cloaks are ~1 m wide; the lab sim lets them stack on one path),
// without being pushed through a wall, a closed gate or an obstacle (same solids as lab/sim.js uses for bodies)
const SHADOW_GAP = 100;
function spreadShadows(g) {
  const cs_ = g.S.crs.filter(c => c.mode !== "gone"); if (cs_.length < 2) return;
  for (let it = 0; it < 2; it++) spreadOnce(g, cs_);
}
function spreadOnce(g, cs_) {
  for (let a = 0; a < cs_.length; a++) for (let b = a + 1; b < cs_.length; b++) {
    const A = cs_[a], B = cs_[b]; let dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
    if (d >= SHADOW_GAP) continue;
    if (d < 1e-3) { dx = Math.cos(a + b); dy = Math.sin(a + b); d = 1; }
    const k = (SHADOW_GAP - d) / 2 / d;
    A.x -= dx * k; A.y -= dy * k; B.x += dx * k; B.y += dy * k;
  }
  const off = g.S.pl.off, solid = [];
  for (const w of g.walls) if (!(w.kind === "phantom" && off) && !(w.kind === "shadow" && !off)) solid.push(w);
  for (const o of g.gates) if (!L.gateOpen(g, o)) solid.push(o);
  for (const o of g.obs) if (g.S.obs[o.id].hp > 0) solid.push(o);
  const r = L.P.cr.rad;
  for (const c of cs_) for (const b of solid) {
    const cx = L.clamp(c.x, b.x0, b.x1), cy = L.clamp(c.y, b.y0, b.y1), dx = c.x - cx, dy = c.y - cy, d = Math.hypot(dx, dy);
    if (d >= r) continue;
    if (d < 1e-6) { const o = [[c.x - b.x0, -1, 0], [b.x1 - c.x, 1, 0], [c.y - b.y0, 0, -1], [b.y1 - c.y, 0, 1]].sort((p, q) => p[0] - q[0])[0]; c.x += o[1] * (o[0] + r); c.y += o[2] * (o[0] + r); }
    else { c.x += dx / d * (r - d); c.y += dy / d * (r - d); }
  }
}

function cloneLevel(lv) { return Object.assign({}, lv, { timeLimit: 1e9, creatures: (lv.creatures || []).map(c => Object.assign({}, c, { path: c.path && c.path.map(w => w.slice()) })) }); }
function startChapter(i) {
  ST.ci = i; chapterStartState(i); ch = D.CH[i]; g = null; cs = { t: 0, caught: 0, hintDone: {}, rlT: {}, gazeT: 0, stage: 0, evSeen: {}, causes: {}, tipT: -99, tipSaid: {}, prog: { best: 1e9, t: 0 } };
  floats = []; fx = []; dlg = null; botDrive = null; save(); $("resume").hidden = true;
  mode = "card"; cardT = 0;
}
let cardT = 0;
// 12-08: from the card, go through the loading screen (loading.js) so play fades in instead of popping in after the stall
function goChapter() { if (window.LOAD) LOAD.run(beginChapter); else beginChapter(); }
function beginChapter() {
  if (ch.scene) { mode = "scene"; startScene(ch.scene); return; }
  let lv;
  if (ch.lab) { const src = LEVELS.find(l => l.id === ch.lab); lv = cloneLevel(src); }
  else lv = cloneLevel(ch.level);
  // parked cars (story decor with a real car's footprint): {x, y} plan point on the wall face, along "x" | "y", side +1 | -1 = which way it sticks out
  if (ch.cars) lv.walls = lv.walls.concat(ch.cars.map(c => {
    const x = lv.X ? lv.X(c.x * 30) : c.x * 30, y = lv.Y ? lv.Y(c.y * 30) : c.y * 30, L = 410, W = 165, s = c.side || 1;
    const b = c.along === "y" ? [x, y - L / 2, x + s * W, y + L / 2] : [x - L / 2, y, x + L / 2, y + s * W];
    return [Math.min(b[0], b[2]), Math.min(b[1], b[3]), Math.max(b[0], b[2]), Math.max(b[1], b[3])].map(Math.round).concat(["wall", 145, "car", c.col]);
  }));
  if (window.TOWN && TOWN.parkSlots) lv.walls = TOWN.parkSlots(lv.walls);   // 12-08: parking slots -> real-sized car blocks (town3d.js)
  g = L.create(lv, { d: (window.LAB_TUNED && LAB_TUNED[lv.id] && LAB_TUNED[lv.id].d) || 1, seed: (Date.now() & 0xffff) + 1, mode: "game" }); dbgApply();
  cs.lv = lv; mode = "play"; V3.build(g, ch, API3);
  if (ch.repeat) cs.loops = 0;
  if (ch.id === "m14") { g.S.pl.cover = false; }
  const lines = (ch.start || []).slice();
  if (ch.lab && lv.intro) for (const t of lv.intro) lines.push(["", t]);
  const after = () => chapterStarted();
  if (lines.length) say(lines, after); else after();
}
function chapterStarted() {
  if (ch.id === "m9") talk("m9a", () => { ST.unlock.throw = true; keyFloat(["g", "rclick"], "(빛 구슬을 받았다. 오른쪽 버튼 또는 G: 빛 던지기 — 꺼진 등을 켜거나 그림자를 잠깐 멈춘다. 한 번에 빛 1칸.)"); save(); });
  if (ch.id === "m10") talk("m10g", () => setFloat("", "(감시카메라는 주차장 반대쪽 벽 위에 있다.)", 4));
  if (ch.id === "m14") say([["나", "...가만히 있어 보자."]]);
  if (ch.id === "m12") say([["", "어둡다. 내 머리의 불은 꺼져 있다. 불이 없으니, 그림자도 보이지 않는다."], ["감시카메라", "봤지. 밝으면, 이렇게 돼."], ["", "(대답하지 않았다.)"]],
    () => { keyFloat(["f"], "(F: 머리의 불 다시 켜기)"); setFloat("나", "...불, 다시 켤 수 있을까.", 6); });
}
function nextChapter() {
  if (ST.ci + 1 >= D.CH.length) { mode = "end"; return; }
  startChapter(ST.ci + 1);
}
function finishChapter() {
  const lines = (ch.lab && cs.lv.ending) ? cs.lv.ending.map(t => ["", t]) : (END[ch.id] || []).slice();
  if (ch.id === "m10") lines.unshift(...m10After());
  if (lines.length) say(lines, nextChapter); else nextChapter();
}

// ---------------- the per-chapter script ----------------
function lit() {   // is the player's head lamp on (story sense)
  if (ch.id === "m1") return !!cs.lit;
  if (ch.id === "m12") return !!cs.lit;
  if (ch.id === "m14") return ST.look !== "off";
  return true;
}
function lightR() {
  const p = g.S.pl;
  let r = ch.id === "m1" && !cs.lit ? (cs.st >= 8 ? 55 : 150 - 40 * (cs.dk || 0)) : ch.id === "m14" ? 160 : lit() ? 340 : 55;
  if (p.cover) r *= 0.55;
  if (cs.weakT > 0) r *= 0.42;
  if (cs.gazeT > 0.4) r *= 0.65;
  return r;
}
function goalLock() {   // returns a line when the goal may not be used yet
  if (ch.id === "m1" && !cs.lit) return cs.st >= 8 ? "깜깜해서 더 못 가겠어." : null;
  if (ch.id === "m5" && cs.stage < 4) return null;
  if (ch.id === "m10" && !cs.camTalked) return null;
  if (ch.id === "m12") return cs.lit ? null : "...";
  return null;
}
function goalAllowed() {
  if (ch.id === "m1") return !!cs.lit;
  if (ch.id === "m5") return cs.stage >= 4;
  if (ch.id === "m12") return false;
  return true;
}
function near(x, y, rM) { const p = g.S.pl; return Math.hypot(p.x - mx(x), p.y - my(y)) < m(rM); }

// A checkpoint saves the whole state, shadows included, so reaching one while chased saved a shadow right at the
// respawn point and every rewind was caught again. After a catch the shadows go back to their starting patrol.
function resetShadows() {
  const fresh = L.create(g.lv, { d: g.d, seed: 1, mode: "game" }).S.crs;
  g.S.crs.forEach((c, i) => { if (c.mode !== "gone" && fresh[i]) g.S.crs[i] = fresh[i]; });
  g.S.navVer++;
}
function script(dt, evs) {
  const S = g.S, p = S.pl;
  cs.t += dt;
  for (const e of evs) {
    cs.evSeen[e.type] = (cs.evSeen[e.type] || 0) + 1;
    if (e.type === "heard") cs.heardT = simT;
    if (e.type === "relight") cs.relightT = simT;
    if (e.type === "spotted") cs.alert = p.running || simT - (cs.heardT || -99) < 8 ? "run" : simT - (cs.relightT || -99) < 1 ? "flash" : "watch";
    if (e.type === "caught") {
      const why = cs.alert || "watch"; cs.causes[why] = (cs.causes[why] || 0) + 1; cs.alert = null; cs.prog = { best: 1e9, t: cs.t };
      cs.caught++;
      // m7: a catch rewinds to the checkpoint and the gap shadows go back to sleep in their gaps
      if (ch.lab || ch.id === "m7") resetShadows();
    }
    if (e.type === "hit") { cs.weakT = WEAK; setFloat("", "섬광! ...불이 꺼질 듯 약해졌다. 앞이 잘 안 보인다.", 3.5); fx.push({ kind: "flash", x: p.x, y: p.y, t0: simT, dur: 0.45, r: 520 }, { kind: "flash", x: p.x, y: p.y, t0: simT, dur: 0.6, boost: 3.2, lr: 1100 }); if (window.FXF) FXF.flash(p.x, p.y); }
    if (e.type === "stun") { fx.push({ kind: "stun", x: e.x, y: e.y, t0: simT, dur: 0.6, r: 90 }); if (window.FXF) FXF.stun(e.x, e.y); }
    if (e.type === "shotlamp") fx.push({ kind: "pop", x: e.x, y: e.y, t0: simT, dur: 0.6, r: 220 });
  }
  if (cs.weakT > 0) { cs.weakT -= dt; if (cs.weakT <= 0) { cs.weakT = 0; if (p.cells < 1 && p.max >= 1) p.cells = 1; setFloat("", "불이 다시 또렷해졌다.", 2.5); } }
  // hints
  for (const [i, h] of (HINTS[ch.id] || []).entries()) {
    if (cs.hintDone[i]) continue;
    const hit = (h.t && cs.t > h.t && !h.caught && !h.ev && h.x === undefined) || (h.caught && cs.caught >= h.caught) || (h.ev && cs.evSeen[h.ev]) || (h.x !== undefined && near(h.x, h.y, h.r));
    if (hit) { cs.hintDone[i] = 1; cs.lastHint = h.text; setFloat("나", h.text, 5.5); }
  }
  // realism landmarks: stand still near one for a moment (RL09 fires on stepping in)
  for (const r of ch.rl || []) {
    if (cs.rlT[r.id] === -1) continue;
    const info = D.RL[r.id], close = near(r.x, r.y, 6.5);
    if (close && (info.onEnter || !p.moving)) cs.rlT[r.id] = (cs.rlT[r.id] || 0) + dt; else if (!close) cs.rlT[r.id] = 0;
    if (close && cs.rlT[r.id] > 0 && cs.rlT[r.id] >= (info.onEnter ? 0 : 2.4)) {
      cs.rlT[r.id] = -1;
      setFloat("", info.see, 6); setFloat("나", info.line, 6);
      if (!ST.real[ch.id]) { ST.real[ch.id] = r.id; ST.stats.real++; }
    }
  }
  cs.gazeT = (ch.rl || []).some(r => cs.rlT[r.id] > 0) ? Math.max(cs.gazeT, 0) + dt : 0;
  // bear (B), from map 4 on
  if (ch.bear && !ST.unlock.bear && near(ch.bear.x, ch.bear.y, 3)) { ST.unlock.bear = true; setFloat("", "주차된 차 옆에 곰인형이 떨어져 있다. 내 거다.", 6); keyFloat(["b"], "(B: 곰인형 안기)"); save(); }
  if (pressed.b && ST.unlock.bear && D.MEMORY[ch.id] && !cs.bearDone) { cs.bearDone = 1; setFloat("", D.MEMORY[ch.id], 6); }

  guide(dt, evs);
  const fn = CHS[ch.id]; if (fn) fn(dt, evs);
  // every map: a shadow that gave up at a lamp's rim stays away for as long as the child keeps to the light (the lab's
  // 5 s grace runs out under a lamp and it would charge again and again); stepping out ends it a moment later
  if (L.inZone(g, S.pl.x, S.pl.y, 40)) for (const c of S.crs) if (c.ignoreT > 0) c.ignoreT = Math.max(c.ignoreT, 0.6);
  // goal
  if (S.result === "win") {
    if (!goalAllowed()) { S.result = null; const w = goalLock(); if (w && simT - (cs.lockT || -9) > 4) { cs.lockT = simT; setFloat("나", w, 3); } pushBack(); return; }
    finishChapter(); return "done";
  }
}
function pushBack() { const p = g.S.pl, G = g.lv.goal, d = Math.hypot(p.x - G.x, p.y - G.y) || 1; p.x -= (G.x - p.x) / d * 40; p.y -= (G.y - p.y) / d * 40; }

const CHS = {
  // m1 (the old maps 1-3 as one road): the town goes dark as you walk (house windows go out one by one, the moon fades);
  // the one streetlamp ahead dies when you reach it and a farther one is on; that one dies too; then only the head lamp (F)
  m1() {
    const S = g.S, p = S.pl, lamps = ["L1", "L2", "L3"].map(id => S.lamps[id]), lampX = [137, 197, 257];
    // all three lamps are on from the start; each dies as you reach it.
    // st 1 walking into the dark, 2 talking under the first lamp, 3 + 2i lamp i dying, 4 + 2i walking to lamp i + 1, 8 dark, 9 F
    if (!cs.st) { cs.st = 1; cs.dk = 0; }
    if (cs.st === 1) {   // darkness follows how far you have come, never back: 0 at the start, 1 a little before the lamp
      cs.dk = Math.max(cs.dk, Math.min(1, Math.max(0, (p.x - mx(22)) / (mx(118) - mx(22)))));
      if (cs.dk > 0.12 && !cs.n1) { cs.n1 = 1; setFloat("", "불 켠 집이 하나둘 사라진다.", 4); }
      if (cs.dk > 0.55 && !cs.n2) { cs.n2 = 1; setFloat("", "달도 구름에 가렸다. 저 멀리 가로등 불빛만 남았다.", 5); }
      if (cs.dk > 0.85 && !cs.n3) { cs.n3 = 1; setFloat("나", "...저 가로등까지만 가자.", 3.5); }
      if (p.x > mx(lampX[0] - 8)) { cs.st = 2; say([["나", "휴... 밝다."], ["나", "다들 벌써 자나? 불 켠 집이 하나도 없어."], ["나", "엄마..."]], () => { cs.st = 3; cs.offT = cs.t; }); }
    }
    for (let i = 0; i < 3; i++) {
      if (cs.st === 4 + 2 * (i - 1) && i > 0 && p.x > mx(lampX[i] - 8)) { cs.st = 3 + 2 * i; cs.offT = cs.t; }
      if (cs.st !== 3 + 2 * i) continue;
      // lamp i crackles and dies (shorter each time); the next one is on
      const dur = [1.4, 1.1, 0.9][i], k = cs.t - cs.offT, on = k < dur && Math.floor(k * 10) % 3 !== 0;
      if (lamps[i].on !== on) { lamps[i].on = on; S.navVer++; }
      if (k < dur) continue;
      if (i < 2) {
        cs.st = 4 + 2 * i;
        if (i === 0) { setFloat("", "지지직— 가로등이 꺼졌다. 다음 가로등은 아직 켜져 있다.", 5); setFloat("나", "...저기까지만.", 4); }
        else { setFloat("", "또 꺼졌다. 이제 하나 남았다.", 5); setFloat("나", "...왜 내가 가면 꺼져?", 4); }
      } else {
        cs.st = 8; say([["", "마지막 가로등마저 툭 꺼졌다. 아무것도 보이지 않는다."], ["", "어둠 속. 내 모습만 겨우 보인다."], ["나", "...아무도 없어?"], ["나", "엄마...?"], ["", "(F: 머리의 불 켜기)"]], () => { cs.st = 9; keyFloat(["f"], "(F: 머리의 불 켜기)"); });
      }
    }
    if (cs.st === 9 && pressed.f && !cs.lit) { cs.lit = 1; p.cells = p.max = 1; fx.push({ kind: "flash", x: p.x, y: p.y, t0: simT, dur: 0.6, r: 400 }); say(ch.onLight); }
  },
  // m4: the stair alley is lit when you first see it (its box s2 starts fed); stepping into it the lamps crackle and die,
  // so the second fuse (up the side branch) has to go back into the stair box
  m4(dt, evs) {
    const S = g.S, p = S.pl;
    // a catch rewinds to the last rest spot (its snapshot may be from before the shutter fuse went in): keep what the child already did
    cs.took = cs.took || {}; cs.putIds = cs.putIds || {};
    for (const k of g.lv.pickups || []) if (k.kind === "fuse" && S.picks[k.id] === 0) cs.took[k.id] = 1;
    for (const e of evs) if (e.type === "put") cs.putIds[e.id] = 1;
    if (evs.some(e => e.type === "caught")) {
      for (const id in cs.took) S.picks[id] = 0;
      for (const id in cs.putIds) S.slots[id] = true;
      p.fuse = Object.keys(cs.took).length > Object.keys(cs.putIds).length ? 1 : 0; S.navVer++;
    }
    // first encounter: the first time the child comes through the shutter, the shadow behind the parked car stands up and charges
    // (faster than usual, so the first try nearly always ends in a catch: that is how the rules are learned)
    const c0 = S.crs[0];
    // until then the shadow behind the car stays put (it would otherwise see the child through the open shutter and come at once)
    if (!cs.enc && c0) { c0.sleep = 1; c0.mode = "patrol"; }
    if (!cs.enc && S.slots.s1 && p.x > mx(90)) {
      cs.enc = 1; cs.chase0 = g.C.chase;
      say([["", "주차된 차 뒤에서 무언가 일어선다. 사람 모양인데... 얼굴이 없다."], ["나", "...저기요?"]], () => {
        Object.assign(c0, { mode: "chase", seeT: 1, lostT: 0, zoneT: 0, lastSeen: [p.x, p.y], path: null, sleep: 0 });
        g.C.chase = cs.chase0 * 1.35; cs.enc = 2; setFloat("나", "...으악! 저 앞 가로등까지!", 3);
      });
    }
    if (cs.enc === 2 && evs.some(e => e.type === "caught")) {
      cs.enc = 3; g.C.chase = cs.chase0;
      say([["", "눈앞이 깜깜해졌다가..."], ["나", "...헉. 셔터 앞이다."], ["나", "꿈 아니야. 저거, 진짜야. 잡히면 다시 여기서부터야."]]);
    }
    if (cs.enc === 2 && L.inZone(g, p.x, p.y)) { cs.enc = 3; g.C.chase = cs.chase0; }
    // the rim of the light: a shadow does not step into the car-park lamps' circles, it paces at the edge
    for (const id of ["z1", "z2"]) {
      const l = g.byId[id]; if (!l || !L.lampOn(g, l)) continue;
      for (const c of S.crs) {
        if (c.mode === "gone") continue;
        const dx = c.x - l.x, dy = c.y - l.y, d = Math.hypot(dx, dy) || 1, rim = l.r + 25;
        if (d < rim) { c.x = l.x + dx / d * rim; c.y = l.y + dy / d * rim; }
        if (!cs.rimSaid && c.mode === "chase" && d < rim + 60 && Math.hypot(p.x - l.x, p.y - l.y) < l.r) {
          cs.rimSaid = 1; setFloat("", "그림자가 불빛 가장자리에서 멈췄다. 들어오지 못하고 서성인다.", 5); setFloat("나", "...불빛 안으로는 못 들어오나 봐.", 5);
        }
      }
    }
    // once they died, they stay dead until the child puts the fuse in (a catch restores the checkpoint snapshot, taken while they were lit)
    if (evs.some(e => e.type === "put" && e.id === "s2")) cs.stair = 4;
    if (cs.stair === 3 && S.slots.s2) { S.slots.s2 = false; S.navVer++; }
    if (!cs.stair) { cs.stair = 1; S.slots.s2 = true; S.navVer++; }
    if (cs.stair === 1 && p.x > mx(158) && p.x < mx(170) && p.y < my(82)) { cs.stair = 2; cs.offT = cs.t; setFloat("", "지지직... 계단 등이 떨린다.", 2.5); }
    if (cs.stair === 2) {
      const k = cs.t - cs.offT, on = k < 1.3 && Math.floor(k * 10) % 3 !== 0;
      if (S.slots.s2 !== on) { S.slots.s2 = on; S.navVer++; }
      if (k >= 1.3) { cs.stair = 3; setFloat("", "계단 등도, 꼭대기 큰 가로등도 한꺼번에 꺼졌다. 골목 모퉁이에서 무언가 고개를 내민다.", 5.5); setFloat("나", "...방금까지 켜져 있었는데. 배전함 퓨즈가 나갔나 봐.", 5); }
    }
  },
  m5(dt, evs) {
    const S = g.S, p = S.pl, c = S.crs[0], cd = g.lv.creatures[0];
    if (cs.stage === 0) { c.sleep = 1; if (p.x > mx(17)) { cs.stage = 1; say([["", "그림자 하나가 불빛 가장자리까지 기어 온다."], ["소녀", "저리 가! ...팡!"]], () => {
      fx.push({ kind: "flash", x: mx(30), y: my(16), t0: simT, dur: 0.6, r: 600 }); c.sleep = 0; c.x = mx(46); c.y = my(16); c.mode = "stun"; c.stunT = 3; cd.path = [[mx(45.5), my(16), 180]];
      say([["", "소녀의 불이 확 밝아지자 그림자가 움찔 물러났다. 사라지지는 않았다. 소녀의 불이 잠깐 가물거린다."], ["", "(Q: 섬광 — 가까이 온 그림자를 잠깐 밀어낸다. 없애지는 못하고, 쓰고 나면 한동안 불이 약해진다.)"]],
        () => { ST.unlock.flash = true; cs.stage = 2; cs.s2 = cs.t; save(); keyFloat(["q"], "(Q: 섬광 — 가까이 온 그림자를 잠깐 밀어낸다.)"); });
    }); } }
    if (cs.stage === 2 && (evs.some(e => e.type === "stun") || cs.t - cs.s2 > 25)) { cs.stage = 3; const hitIt = evs.some(e => e.type === "stun");
      setTimeout(() => say(hitIt ? [["나", "...물러났다. 그런데 불이 약해졌어."]] : [], () => talk("m5", () => { cs.stage = 4; setFloat("", "(소녀 너머 골목으로 가면 된다.)", 4); })), hitIt ? 900 : 0); }
  },
  m7() {
    const S = g.S, p = S.pl;
    if (!cs.talked && p.x > mx(27)) { cs.talked = 1; talk("m7", () => { ST.unlock.hood = true; save(); keyFloat(["c"], "(C: 후드 쓰기 · 벗기 — 빛이 덜 새서 가까이 와야 들킨다. 대신 느려지고 뛸 수 없다.)"); }); }
    // gap shadows: walking past a gap with the light showing (no hood) wakes the ones in it, and they burst out after the child
    let woke = 0;
    S.crs.forEach(c => { if (c.sleep > 0 && c.mode !== "gone" && !p.cover && Math.hypot(c.x - p.x, c.y - p.y) < m(12)) { c.sleep = 0; c.mode = "chase"; c.seeT = 1; c.lostT = 0; c.lastSeen = [p.x, p.y]; c.path = null; woke++; } });
    if (woke) { setFloat("", "벽 틈에서 그림자가 튀어나왔다!", 3); if (!cs.wokeOnce) { cs.wokeOnce = 1; setFloat("감시카메라", "빛이 새잖아. 덮어.", 4); } }
    if (!cs.hoodPass && p.cover && p.x > mx(48)) { cs.hoodPass = 1; setFloat("감시카메라", "...그래. 그렇게.", 4); }
  },
  m8(dt, evs) {
    if (evs.some(e => e.type === "put") && !cs.a) { cs.a = 1; cs.aT = cs.t; fx.push({ kind: "flash", x: mx(124), y: my(55), t0: simT, dur: 1.2, r: 900 }); setFloat("", "골목 가로등이 확 켜졌다가... 툭 꺼졌다.", 4); }
    if (cs.a === 1 && cs.t - cs.aT > 1.4) { cs.a = 2; talk("m8a"); }
    if (!cs.b && (near(175, 56, 8) || (cs.evSeen.take && g.S.pl.x > mx(150)))) { cs.b = 1; talk("m8b"); }
  },
  m9(dt) {
    const S = g.S, p = S.pl;
    // the girl hops along the lane lamps that are lit, ahead of the player
    const lane = ["g0", "d1", "d2", "d3", "h0"]; let tgt = "g0";   // 12-03: three lane lamps, as many as the light cells
    for (const id of lane) { const l = g.byId[id]; if (L.lampOn(g, l) && l.x <= p.x + m(16)) tgt = id; }
    if (!cs.road) girlFollow(dt, p);   // 12-08: she follows the player instead of hopping to the farthest lit lane lamp (tgt)
    if (p.x < mx(90) && p.y > my(70) && p.x > mx(9) && !L.inZone(g, p.x, p.y) && simT - (cs.lavaT || -99) > 25) { cs.lavaT = simT; setFloat("소녀", ["용암 밟았다~! 아웃!", "거긴 용암이야! 빨리 불 있는 데로!", "에이, 또 밟았지?"][cs.lavaN = ((cs.lavaN || 0) + 1) % 3], 3); }
    if (!cs.road && (L.lampOn(g, g.byId.r4) || p.x > mx(236))) { cs.road = 1; cs.girl = { x: mx(232), y: my(9) }; talk("m9b"); }
  },
  m10(dt) {
    const S = g.S, p = S.pl;
    if (!cs.camTalked && (near(20, 55, 7) || p.y < my(62) || p.x > mx(42))) { cs.camTalked = 1; talk("m10c"); }
    const inCross = p.x > mx(103) && p.x < mx(113) && p.y > my(21) && p.y < my(41), inTun = p.x > mx(143) && p.x < mx(153) && p.y > my(21) && p.y < my(41);
    if (inCross || inTun) { cs.via = inCross ? "건널목" : "굴다리"; if (p.cover) cs.hooded = 1; }
    if (!ST.m10done && p.y < my(21) && cs.via) {
      ST.m10done = 1; const how = cs.hooded ? "hood" : "light"; ST.m10 = { via: cs.via, how };
      if (how === "hood") ST.stats.pes++; else ST.stats.opt++;
      ST.log.push({ ch: "m10", key: "puzzle", pick: how === "hood" ? "후드로 풂" : "빛으로 풂", line: cs.via, stat: how === "hood" ? "pes" : "opt", delta: 1 });
      setFloat("소녀", how === "hood" ? "(멀리서) ...또 숨었어? 재미없게!" : "(멀리서) 봤지? 켜니까 길이 생기잖아!", 5);
      save();
    }
  },
  m12() {
    const S = g.S;
    if (pressed.f && !cs.lit && !dlg) {
      cs.lit = 1; fx.push({ kind: "flash", x: S.pl.x, y: S.pl.y, t0: simT, dur: 0.7, r: 500 });
      say([["", "딸깍. 머리의 불이 다시 켜졌다."], ["", "불을 켜는 순간, 빛이 닿는 가장자리마다 그림자들이 다시 드러난다."], ["", "그림자들이 꺼진 소녀 곁으로 다시 모여든다."]], () => nextChapter());
    }
    const gd = ch.girlDown;
    if (pressed.e && near(gd.x, gd.y, 3.5) && !dlg) say([["불 켜졌던 소녀", "......"], ["", "대답이 없다."]]);
  },
  m14(dt) {
    const p = g.S.pl;
    cs.still = p.moving ? 0 : (cs.still || 0) + dt;
    cs.n = cs.n || 0;
    if (cs.n < D.NIGHT14.length && cs.still > (cs.n === 0 ? 2.5 : 3)) {
      cs.still = 0; const ln = D.NIGHT14[cs.n++];
      setFloat("", ln[0], 6); if (ln[1]) setFloat("나", ln[1], 6);
      ST.stats.real++;
      if (cs.n === D.NIGHT14.length) setTimeout(() => setFloat("", "(이제 걸어가도 된다.)", 5), 2500);
    }
    if (p.moving && cs.n > 0 && cs.n < D.NIGHT14.length && !cs.movedHint) { cs.movedHint = 1; setFloat("나", "...움직이면 안 들려.", 3); }
  },
};
const END = {
  m1: [["", "언덕 골목으로 올라가는 계단. 계단 위 집들도 다 꺼져 있다."]],
  m5: [["", "뒤를 돌아보니 소녀는 여전히 가로등 밑에서 손을 흔들고 있다."]],
  m7: [["감시카메라", "(뒤에서) 빛이 새면, 틈에 있는 것들이 튀어나와."]],
  m14: [["", "언덕 골목 끝이 보인다."]],
};
function m10After() {
  const out = [];
  if (ST.m10) out.push(["", ST.m10.how === "hood" ? "후드를 쓴 채 둑을 넘었다." : "불을 켠 채 둑을 넘었다."]);
  out.push(["소녀", "(멀리서) 다음 가로등에서 기다릴게! 거긴 진짜 밝아!"]);
  return out;
}

// ---------------- scenes (11 · 13 · 15) ----------------
let scn = null;   // { kind, t, fx }
function startScene(kind) {
  scn = { kind, t: 0, look: "plaza" };
  if (kind === "battery") {
    const pg = [
      ["plaza", "", "마을회관 앞 광장. 커다란 축전지가 웅웅 울린다. 광장의 등이 전부 켜져 있다."],
      ["plaza", "소녀", "봤지? 여기가 제일 밝은 데야!"],
      ["swarm", "", "빛 가장자리마다 그림자들이 몰려든다. 섬광을 터뜨려도 잠깐 물러났다가 끝없이 다시 메운다."],
      ["swarm", "나", "안 돼... 너무 많아."],
      ["swarm", "소녀", "......무서워. 그러니까, 더 밝게 해야 돼."],
      ["swarm", "", "소녀가 내 손의 빛 구슬을 돌려받아 축전지로 달려가 손을 댄다."],
      ["bright", "", "소녀의 머리가 점점 밝아진다. 구슬의 빛이 사방으로 날아가며 날카로운 파열음을 낸다."],
      ["flicker", "", "가로등이 빠르게 깜빡인다. 경적 소리, 가로등 깨지는 소리가 겹친다."],
      ["swarm2", "", "그림자들이 소녀에게 몰려든다. 하나가 사라지면 다른 하나가 메운다."],
      ["dark", "", "모든 빛이 꺼졌다. 내 머리의 불도 꺼졌다."],
      ["fallen", "", "그림자가 걷히자, 소녀가 불이 꺼진 채 쓰러져 있다."],
    ];
    dlg = { items: pg.map(([look, sp, text]) => ({ sp, text, look })), i: 0, done: nextChapter };
  }
  if (kind === "after") { /* map 12 is a walk map */ }
  if (kind === "choice") {
    scn.look = "ring";
    dlg = { items: [{ sp: "", text: "그림자들이 쓰러진 소녀를 둘러싸고 있다. 내 불빛이 닿는 데까지, 빙 둘러." }, { choice13: true }], i: 0, done: nextChapter };
  }
  if (kind === "ending") { scn.look = "end"; endingScene(); }
}
const C13 = [
  { k: "a", label: "후드를 쓰고 떠난다", tie: "pes", look: "hood",
    lines: [["", "후드를 눌러쓰고 등을 돌린다."], ["", "배회하는 그림자들 사이를 도망치듯 빠져나간다. 그림자는 따라오지 않는다."]] },
  { k: "b", label: "소녀의 구슬로 빛을 키운다", tie: "opt", look: "off",
    lines: [["", "소녀 곁에 떨어진 구슬을 머리 불에 댄다. 빛이 점점 커진다. 너무 밝아서 눈이 아프다."], ["", "퍽. 과부하로 불이 꺼졌다."], ["나", "...꺼졌다. ...그림자도, 없어."], ["", "구슬을 주워 들고 일어선다."]] },
  { k: "c-1", label: "불을 끄고, 구슬을 남기고 떠난다", tie: "pes", look: "off",
    lines: [["", "처음으로, 내 손으로 불을 끈다."], ["", "빛이 사라지자 그림자들도 사라진다."], ["", "구슬을 소녀 곁에 내려놓고 일어선다."]] },
  { k: "c-2", label: "불을 끄고, 구슬을 들고 떠난다", tie: "opt", look: "off",
    lines: [["", "처음으로, 내 손으로 불을 끈다."], ["", "빛이 사라지자 그림자들도 사라진다."], ["", "구슬을 주머니에 넣고 일어선다."]] },
];
function choose13(n) {
  const c = C13[n], tie = ST.stats.opt === ST.stats.pes;
  if (tie) ST.stats[c.tie]++;
  ST.m13 = c.k; ST.look = c.look;
  ST.log.push({ ch: "m13", key: "choice", pick: c.k, line: c.label, stat: tie ? c.tie : "", delta: tie ? 1 : 0 });
  scn.look = c.look === "hood" ? "ringHood" : "ringOff";
  dlg.items.splice(dlg.i + 1, 0, ...c.lines.map(([sp, text]) => ({ sp, text })));
  dlg.i++; save();
}
function endingKey() { const home = ST.stats.real >= 12, opt = ST.stats.opt >= ST.stats.pes; return (home ? "home" : "lamp") + "_" + (opt ? "opt" : "pes"); }
const ENDS = {
  home_opt: { name: "집으로 · 낙관", lines: [["", "후드를 벗는다. 불을 끈 채, 고개를 들고 집으로 걷는다."], ["", "대문 위 현관등이 켜져 있다."], ["나", "조용해. ...좋아. 내일 또 켜 보자."]] },
  home_pes: { name: "집으로 · 비관", lines: [["", "불을 끈 채 집으로 걷는다."], ["", "대문 앞에서, 한 번 뒤를 돌아 어둠을 본다."], ["나", "조용해. ...켜면, 또 오겠지."]] },
  lamp_opt: { name: "불 켜진 가로등 · 낙관", lines: [["", "머리의 불을 최대로 켠다. 집 쪽 골목이 아니라, 불 켜진 가로등 길로 걸어간다."], ["나", "저기는 되게 밝아!"]] },
  lamp_pes: { name: "불 켜진 가로등 · 비관", lines: [["", "후드를 눌러쓰고 고개를 숙인 채, 불 켜진 가로등 쪽으로 걸어간다."], ["나", "...안 보이게."]] },
};
function endingScene() {
  const k = endingKey(); scn.end = k;
  dlg = { items: [{ sp: "", text: "언덕 골목 끝. 왼쪽은 우리 집 골목, 오른쪽은 불 켜진 가로등 길." }].concat(ENDS[k].lines.map(([sp, text]) => ({ sp, text: ST.look === "hood" ? text : text.replace("후드를 벗는다. ", "") }))), i: 0, done: () => { mode = "end"; } };
}

// ---------------- input ----------------
addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  if (["tab", " ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
  if (!keys[k]) pressed[k] = true;
  keys[k] = true;
  if (k === "tab") showStats = !showStats;
  if (k === "escape") toggleMenu();
  if (k === "`") window.__story.dbgToggle();
  if (mode === "title" && (k === " " || k === "enter")) titleNext();
  else if (mode === "card" && (k === " " || k === "enter") && cardT > 0.4) goChapter();
  else if (dlg) {
    const it = dlg.items[dlg.i];
    if (it && it.choice && "123".includes(k)) choose(+k - 1);
    else if (it && it.choice13 && "1234".includes(k)) choose13(+k - 1);
    else if (k === " " || k === "enter") advance();
  }
});
addEventListener("keyup", e => { keys[e.key.toLowerCase()] = false; });
const locked = () => document.pointerLockElement === cv;
// look: with pointer lock, plain mouse movement; where the lock is refused (embedded browsers), drag with the left button
let dragLook = false;
cv.addEventListener("mousemove", e => { mouse.x = e.offsetX; mouse.y = e.offsetY; if (locked() || (dragLook && (e.buttons & 1))) V3.look(e.movementX, e.movementY); });
function grab() { if (!locked() && cv.requestPointerLock) { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (er) {} } }
function release() { if (locked()) document.exitPointerLock(); }
addEventListener("mouseup", e => { if (e.button === 0) dragLook = false; });
cv.addEventListener("mousedown", e => { if (mode === "play" && !dlg && !menuOpen && !locked() && e.button === 0) { dragLook = true; grab(); return; } if (e.button === 0) { mouse.l = true; if (dlg && !dlg.items[dlg.i].choice && !dlg.items[dlg.i].choice13) advance(); else if (mode === "title") titleNext(); else if (mode === "card" && cardT > 0.4) goChapter(); } if (e.button === 2) { mouse.r = true; pressed.rclick = true; } });
cv.addEventListener("mouseup", e => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
cv.addEventListener("contextmenu", e => e.preventDefault());
$("dlg").addEventListener("click", e => { const b = e.target.closest("[data-c]"); if (b) { const n = +b.dataset.c; if (dlg.items[dlg.i].choice13) choose13(n); else choose(n); } else advance(); });

function readInput() {
  const p = g.S.pl, inp = {};
  const f = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0), sd = (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
  const c = Math.cos(V3.yaw), sn = Math.sin(V3.yaw);
  let mx = c * f - sn * sd, my = sn * f + c * sd; if (Math.abs(mx) < 1e-6) mx = 0; if (Math.abs(my) < 1e-6) my = 0;
  inp.mx = mx; inp.my = my; inp.run = !!keys.shift; inp.use = !!keys.e;
  const aim = locked() ? V3.aim() : V3.aim(mouse.x / cv.clientWidth * 2 - 1, 1 - mouse.y / cv.clientHeight * 2); inp.aim = aim;   // unlocked: aim at the cursor
  if (ST.unlock.flash && !(cs.weakT > 0)) inp.hit = !!keys.q;   // Q only: a left click is for looking around and kept firing the flash by accident
  if (pressed.c && ST.unlock.hood && g.lv.allowCover) cs.hood = !cs.hood;
  inp.cover = !!cs.hood;
  if ((pressed.g || pressed.rclick) && ST.unlock.throw && g.lv.allowShoot) inp.shootAt = aim;
  return inp;
}

// ---------------- loop ----------------
let view = { x: 0, y: 0, sc: 1 };
function screenToWorld(sx, sy) { return [(sx - cv.width / 2) / view.sc + view.x, (sy - cv.height / 2) / view.sc + view.y]; }
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  if (!dlg && floats.some(f => f.keys)) floats = floats.filter(f => !(f.keys && f.keys.some(k => pressed[k])));
  cv.width = innerWidth; cv.height = innerHeight; dk.width = cv.width; dk.height = cv.height;
  if (mode === "card") cardT += dt;
  if (mode === "play" && !dlg && !menuOpen && !(window.LOAD && LOAD.busy)) {
    V3.turn(((keys.arrowright ? 1 : 0) - (keys.arrowleft ? 1 : 0)) * 2.4 * dt);
    if (botDrive) V3.turn(L.angDiff(g.S.pl.face, V3.yaw) * Math.min(1, dt * 2.5));
    const sub = 2 * (window.__story.speed || 1), h = dt / 2;
    for (let s = 0; s < sub; s++) {
      const inp = botDrive ? botDrive(h) : readInput();
      if (s > 0 && !botDrive) { inp.shootAt = null; }   // a human click throws once per frame; the bot decides every sub-step
      L.step(g, inp, h); simT += h; spreadShadows(g);
      const evs = g.ev.slice();
      SFX.events(g, evs);
      if (script(h, evs) === "done") break;
      if (s === 0) pressed = {};
      if (mode !== "play" || dlg) break;
    }
  } else { simT += dt; if (mode === "play" && dlg) { /* paused */ } pressed = {}; }
  if (scn) scn.t += dt;
  draw(dt);
  drawUI();
  requestAnimationFrame(frame);
}

// waypoint: a marker over the objective; off screen it sits on the edge as an arrow pointing toward it
function drawWaypoint(W, H) {
  const o = !dlg && objective(); if (!o) return;
  const p = g.S.pl;
  // follow the walkable route: the marker sits on the next corner of the path, the distance is the route length
  const key = o.label + "|" + Math.round(o.x) + "," + Math.round(o.y);
  if (!wpPath || wpPath.key !== key || simT - wpPath.t > 0.5) wpPath = { key, t: simT, pts: L.findPath(g, "pl", p.x, p.y, o.x, o.y) };
  let wx = o.x, wy = o.y, d = Math.hypot(o.x - p.x, o.y - p.y);
  const pts = wpPath.pts;
  if (pts && pts.length) {
    d = 0; let cx0 = p.x, cy0 = p.y; for (const q of pts) { d += Math.hypot(q[0] - cx0, q[1] - cy0); cx0 = q[0]; cy0 = q[1]; }
    const q = pts.find(q => Math.hypot(q[0] - p.x, q[1] - p.y) > 250) || pts[pts.length - 1]; wx = q[0]; wy = q[1];
  }
  if (d < 150) return;
  const sp = V3.toScreen(wx, wy, 230); let x = sp.x * W, y = sp.y * H;
  const m = 46, off = sp.behind || x < m || x > W - m || y < m || y > H - m;
  if (off) {   // direction from the screen centre, flipped when behind the camera, pushed to the edge
    let dx = x - W / 2, dy = y - H / 2; if (sp.behind) { dx = -dx; dy = -dy; }
    const k = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m) / Math.abs(dy || 1e-6)); x = W / 2 + dx * k; y = H / 2 + dy * k;
  }
  const pulse = tip && simT - tip.t0 < 9 ? 1 + 0.25 * Math.sin(simT * 8) : 1, a = Math.atan2(y - H / 2, x - W / 2);
  cx.save(); cx.translate(x, y); cx.globalAlpha = 0.92;
  cx.fillStyle = "#ffd27a"; cx.strokeStyle = "rgba(0,0,0,0.6)"; cx.lineWidth = 2;
  if (off) { cx.rotate(a); cx.beginPath(); cx.moveTo(16 * pulse, 0); cx.lineTo(-8, -11 * pulse); cx.lineTo(-8, 11 * pulse); cx.closePath(); cx.fill(); cx.stroke(); cx.rotate(-a); }
  else { cx.beginPath(); cx.moveTo(0, -12 * pulse); cx.lineTo(9 * pulse, 0); cx.lineTo(0, 12 * pulse); cx.lineTo(-9 * pulse, 0); cx.closePath(); cx.fill(); cx.stroke(); }
  cx.font = "bold 16px 'Malgun Gothic', sans-serif"; cx.textAlign = "center"; cx.fillStyle = "#ffe9b8"; cx.shadowColor = "#000"; cx.shadowBlur = 4;
  const ty = off && y > H / 2 ? -22 : 28; cx.fillText(`${o.label} · ${Math.round(d / 100)}m`, 0, ty);
  cx.restore();
}
function drawTip() {
  const el = $("tip"); if (!el) return;
  const on = tip && simT - tip.t0 < 9 && !dlg;
  if (on && el.dataset.t !== tip.text) { el.innerHTML = `<div class="h">힌트</div>` + tip.text.split("\n").map(l => `<div>${l}</div>`).join(""); el.dataset.t = tip.text; }
  el.hidden = !on; if (on) el.style.opacity = Math.min(1, (9 - (simT - tip.t0)) / 1.2).toFixed(2);
}

// ---------------- drawing ----------------
const COL = { wall: "#262a35", hedge: "#1d3022", phantom: "#262a35", fence: "#4a5060", low: "#343846", water: "#0f2a40", glass: "#2c3f4a", shadow: "#111" };
function draw(dt) {
  const W = cv.width, H = cv.height;
  V3.show(mode === "play"); if (mode !== "play") { $("prompt").hidden = true; $("cross").hidden = true; }
  cx.fillStyle = "#07080c"; if (mode !== "play") cx.fillRect(0, 0, W, H);
  if (mode === "title" || mode === "card" || mode === "end") { drawBackdrop(); return; }
  if (mode !== "play") SFX.frame(null, dt, false);
  if (mode === "scene") { drawScene(); return; }
  if (!g) return;
  cx.clearRect(0, 0, W, H); V3.sync(API3, dt); V3.render(); SFX.frame(g, dt, !menuOpen);
  drawWaypoint(W, H); drawTip();
  const fo = L.findFocus(g), pr = $("prompt");
  if (fo && !dlg) {
    // hold-E gauge: fills with the sim's hold time toward the action's seconds
    const k = fo.ok && g.S.pl.focus === fo.id ? Math.min(1, (g.S.pl.useT || 0) / (fo.sec || 1)) : 0;
    pr.hidden = false; pr.innerHTML = fo.ok ? `<b>E</b> 누르고 있기 · ${fo.label}<div class="hold"><span style="width:${(k * 100).toFixed(1)}%"></span></div>` : `${fo.label} — ${fo.why || "지금은 못 함"}`;
  } else pr.hidden = true;
  if (ch.girlDown && near(ch.girlDown.x, ch.girlDown.y, 3.5) && !dlg) { pr.hidden = false; pr.innerHTML = "<b>E</b> 말 걸기 · 불 켜졌던 소녀"; }
  $("cross").hidden = !!dlg;
  fx = fx.filter(q => simT - q.t0 < q.dur);
  return;
  const p = g.S.pl, lv = g.lv;
  view.sc = Math.min(W, H * 1.7) / 1900;
  view.x += (p.x - view.x) * Math.min(1, dt * 6); view.y += (p.y - view.y) * Math.min(1, dt * 6);
  if (!view.init || view.ch !== ch.id) { view.x = p.x; view.y = p.y; view.init = 1; view.ch = ch.id; }
  const sc = view.sc, X = x => (x - view.x) * sc + W / 2, Y = y => (y - view.y) * sc + H / 2;
  // ground
  cx.fillStyle = ch.moon ? "#20242e" : "#171a22"; cx.fillRect(X(0), Y(0), lv.size[0] * sc, lv.size[1] * sc);
  // windows of houses (decor)
  for (const [wx, wy] of ch.windows || []) { if (!API3.windowOn(wx)) continue; cx.fillStyle = "#e8c070"; cx.fillRect(X(mx(wx)), Y(my(wy) - 40), 2.2 * 30 * sc, 30 * sc); }
  // walls
  for (const w of g.walls) {
    cx.fillStyle = COL[w.kind] || COL.wall;
    if (w.kind === "fence") { cx.strokeStyle = COL.fence; cx.lineWidth = 2; cx.strokeRect(X(w.x0), Y(w.y0), (w.x1 - w.x0) * sc, (w.y1 - w.y0) * sc); continue; }
    cx.fillRect(X(w.x0), Y(w.y0), (w.x1 - w.x0) * sc, (w.y1 - w.y0) * sc);
  }
  // trains
  for (const o of g.trains) { if (g.S.trainOn[o.id]) { cx.fillStyle = "#566078"; cx.fillRect(X(o.x0 - 2000), Y(o.y0), (o.x1 - o.x0 + 4000) * sc, (o.y1 - o.y0) * sc); } else { cx.strokeStyle = "#3a3f4c"; cx.setLineDash([6, 6]); cx.strokeRect(X(o.x0 - 2000), Y(o.y0), (o.x1 - o.x0 + 4000) * sc, (o.y1 - o.y0) * sc); cx.setLineDash([]); } }
  // gates
  for (const o of g.gates) { const open = L.gateOpen(g, o); cx.fillStyle = open ? "rgba(140,120,80,0.15)" : "#7a5228"; cx.fillRect(X(o.x0), Y(o.y0), (o.x1 - o.x0) * sc, (o.y1 - o.y0) * sc); }
  // chargers, slots, switches, pickups
  for (const c of lv.chargers || []) { cx.strokeStyle = "rgba(120,200,230,0.25)"; cx.beginPath(); cx.arc(X(c.x), Y(c.y), (c.r || 150) * sc, 0, 7); cx.stroke(); }
  for (const s of lv.slots || []) { const f = g.S.slots[s.id]; cx.fillStyle = "#555c6b"; cx.fillRect(X(s.x) - 9, Y(s.y) - 11, 18, 22); cx.fillStyle = f ? "#9fe07a" : "#20242c"; cx.fillRect(X(s.x) - 4, Y(s.y) - 4, 8, 8); }
  for (const s of lv.switches || []) { cx.fillStyle = "#6b6f7c"; cx.fillRect(X(s.x) - 6, Y(s.y) - 10, 12, 20); cx.fillStyle = g.S.sw[s.id] ? "#e0c060" : "#999"; cx.fillRect(X(s.x) - 2, Y(s.y) - (g.S.sw[s.id] ? 2 : 14), 4, 12); }
  for (const k of lv.pickups || []) if (g.S.picks[k.id] > 0) { cx.fillStyle = k.kind === "fuse" ? "#f0d060" : "#aaa"; cx.fillRect(X(k.x) - 5, Y(k.y) - 8, 10, 16); }
  // realism landmarks (faint until seen)
  for (const r of ch.rl || []) { if (cs.rlT[r.id] === -1) continue; const a = 0.25 + 0.2 * Math.sin(simT * 2 + r.x); cx.fillStyle = `rgba(200,220,255,${a})`; cx.beginPath(); cx.arc(X(mx(r.x)), Y(my(r.y)), 4, 0, 7); cx.fill(); }
  if (ch.bear && !ST.unlock.bear) { cx.fillStyle = "#b08860"; cx.beginPath(); cx.arc(X(mx(ch.bear.x)), Y(my(ch.bear.y)), 7, 0, 7); cx.fill(); }
  // goal
  const G = lv.goal; if (goalAllowed()) { cx.strokeStyle = "rgba(255,230,160,0.35)"; cx.beginPath(); cx.arc(X(G.x), Y(G.y), (G.r || 120) * sc, 0, 7); cx.stroke(); }
  // creatures (under the darkness: you only see them where there is light)
  for (let i = 0; i < g.S.crs.length; i++) {
    const c = g.S.crs[i]; if (c.mode === "gone") continue;
    if (ch.id === "m12" && !cs.lit) continue;
    const x = X(c.x), y = Y(c.y), r = 34 * sc * 1.4, wob = Math.sin(simT * 3 + i) * 2;
    cx.fillStyle = "rgba(0,0,0,0.92)"; cx.beginPath(); cx.ellipse(x, y + wob, r, r * 1.15, 0, 0, 7); cx.fill();
    const ex = Math.cos(c.face) * r * 0.45, ey = Math.sin(c.face) * r * 0.45;
    cx.fillStyle = c.mode === "chase" ? "#ff5040" : c.mode === "search" ? "#f0c040" : c.mode === "stun" ? "#777" : "#dfe6ff";
    cx.beginPath(); cx.arc(x + ex - ey * 0.35, y + ey + ex * 0.35 + wob, 2.6, 0, 7); cx.arc(x + ex + ey * 0.35, y + ey - ex * 0.35 + wob, 2.6, 0, 7); cx.fill();
  }
  // darkness layer
  const dark = ch.id === "m1" ? (cs.st >= 8 ? 0.93 : cs.st >= 3 ? 0.9 : 0.55 + 0.33 * (cs.dk || 0)) : ch.moon ? 0.62 : 0.93;
  dx.globalCompositeOperation = "source-over"; dx.fillStyle = `rgba(3,4,10,${dark})`; dx.fillRect(0, 0, W, H);
  dx.globalCompositeOperation = "destination-out";
  const hole = (x, y, r, a) => { const gr = dx.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), r * sc); gr.addColorStop(0, `rgba(0,0,0,${a || 1})`); gr.addColorStop(0.6, `rgba(0,0,0,${(a || 1) * 0.75})`); gr.addColorStop(1, "rgba(0,0,0,0)"); dx.fillStyle = gr; dx.beginPath(); dx.arc(X(x), Y(y), r * sc, 0, 7); dx.fill(); };
  for (const l of lv.lamps || []) if (L.lampOn(g, l)) hole(l.x, l.y, (l.r || 240) * 1.3);
  hole(p.x, p.y, lightR());
  if (lit() && !p.cover) hole(p.x + Math.cos(p.face) * 180, p.y + Math.sin(p.face) * 180, lightR() * 0.8, 0.7);
  const gp = girlPos(); if (gp) hole(gp.x, gp.y, 230);
  for (const b of g.S.bolts) hole(b.x, b.y, 120);
  for (const f of fx) { const k = (simT - f.t0) / f.dur; if (k < 1 && f.r) hole(f.x, f.y, f.r * (f.kind === "flash" ? 1 : 0.6), 1 - k); }
  cx.drawImage(dk, 0, 0);
  // lamp glow
  cx.globalCompositeOperation = "lighter";
  for (const l of lv.lamps || []) if (L.lampOn(g, l)) { const gr = cx.createRadialGradient(X(l.x), Y(l.y), 0, X(l.x), Y(l.y), (l.r || 240) * sc); gr.addColorStop(0, "rgba(255,200,120,0.22)"); gr.addColorStop(1, "rgba(255,200,120,0)"); cx.fillStyle = gr; cx.beginPath(); cx.arc(X(l.x), Y(l.y), (l.r || 240) * sc, 0, 7); cx.fill(); }
  for (const f of fx) { const k = (simT - f.t0) / f.dur; if (k >= 1 || !f.r) continue; const gr = cx.createRadialGradient(X(f.x), Y(f.y), 0, X(f.x), Y(f.y), f.r * sc); gr.addColorStop(0, `rgba(255,245,210,${0.5 * (1 - k)})`); gr.addColorStop(1, "rgba(255,245,210,0)"); cx.fillStyle = gr; cx.beginPath(); cx.arc(X(f.x), Y(f.y), f.r * sc, 0, 7); cx.fill(); }
  cx.globalCompositeOperation = "source-over";
  fx = fx.filter(f => simT - f.t0 < f.dur);
  // lamp posts (dead or lit)
  for (const l of lv.lamps || []) { const on = L.lampOn(g, l); cx.fillStyle = on ? "#ffe2a0" : "#4a4f5c"; cx.beginPath(); cx.arc(X(l.x), Y(l.y), 5, 0, 7); cx.fill(); }
  for (const b of g.S.bolts) { cx.fillStyle = "#fff2b0"; cx.beginPath(); cx.arc(X(b.x), Y(b.y), 5, 0, 7); cx.fill(); }
  // NPCs
  if (gp) drawKid(X(gp.x), Y(gp.y), sc, "#f5d6a0", true, false, "소녀");
  const cam = camPos(); if (cam) { cx.fillStyle = "#3a3f4c"; cx.fillRect(X(cam.x) - 12, Y(cam.y) - 7, 24, 14); cx.fillStyle = Math.sin(simT * 4) > 0 ? "#ff3030" : "#701010"; cx.beginPath(); cx.arc(X(cam.x) + 6, Y(cam.y), 3, 0, 7); cx.fill(); label("감시카메라", X(cam.x), Y(cam.y) - 14, "#ff9090"); }
  if (ch.girlDown) { cx.fillStyle = "#6b6258"; cx.beginPath(); cx.ellipse(X(mx(ch.girlDown.x)), Y(my(ch.girlDown.y)), 24 * sc * 1.4, 12 * sc * 1.4, 0.3, 0, 7); cx.fill(); if (near(ch.girlDown.x, ch.girlDown.y, 4)) label("불 켜졌던 소녀  (E)", X(mx(ch.girlDown.x)), Y(my(ch.girlDown.y)) - 18, "#bbb"); }
  // player
  drawKid(X(p.x), Y(p.y), sc, "#f2e6d0", lit() && !p.cover, p.cover || (ch.id === "m14" && ST.look === "hood"), null, p.face);
  // labels: focus, tips near
  const f = L.findFocus(g); if (f && !dlg) label("E 누르고 있기: " + f.label + (f.ok ? "" : " — " + (f.why || "")), X(f.x), Y(f.y) - 22, f.ok ? "#fff" : "#999");
  for (const t of lv.tips || []) if (Math.hypot(t[0] - p.x, t[1] - p.y) < 420) label(t[2], X(t[0]), Y(t[1]), "rgba(220,225,240,0.6)");
  if (Math.hypot(G.x - p.x, G.y - p.y) < 600 && goalAllowed()) label(G.name || "앞으로", X(G.x), Y(G.y) - 20, "rgba(255,230,160,0.8)");
}
// 12-08 m9 "unlit ground is lava": the girl follows the player, GJ.follow short of them, but keeps to lit ground.
// When her next step would leave her light she looks along the way for the next lit ground past the dark gap; if it is
// within GJ.max and brings her closer she jumps there (x, y move straight, h is a parabola, ju = progress 0..1 for the
// jump clip), else she waits at the edge. Off lit ground already (a lamp went out under her) she just walks.
// Units are the sim's (cm). The same rule runs in anim_review.html's lava demo.
const GJ = { follow: 150, near: 50, walk: 190, run: 400, far: 500, max: 380, minGain: 40, inset: 25, prep: 0.12, h: 45 };
function girlFollow(dt, p) {
  const gl = cs.girl = cs.girl || { x: mx(7), y: my(77), h: 0 };
  if (gl.jump) {
    const j = gl.jump; j.t += dt; const u = Math.max(0, Math.min(1, (j.t - GJ.prep) / j.dur));
    gl.x = j.x0 + (j.x1 - j.x0) * u; gl.y = j.y0 + (j.y1 - j.y0) * u; gl.h = 4 * j.top * u * (1 - u);
    gl.ju = Math.min(1, j.t / (j.dur + GJ.prep));
    if (j.t >= j.dur + GJ.prep + 0.1) { gl.jump = null; gl.h = 0; gl.ju = null; }
    return;
  }
  const dx = gl.x - p.x, dy = gl.y - p.y, d = Math.hypot(dx, dy) || 1;
  const tx = p.x + dx / d * GJ.follow, ty = p.y + dy / d * GJ.follow, gx = tx - gl.x, gy = ty - gl.y, gd = Math.hypot(gx, gy);
  gl.wait = false;
  if (gd < GJ.near) return;
  const ux = gx / gd, uy = gy / gd, step = Math.min(gd, (d > GJ.far ? GJ.run : GJ.walk) * dt);
  const nx = gl.x + ux * step, ny = gl.y + uy * step;
  if (!L.inZone(g, gl.x, gl.y) || L.inZone(g, nx, ny)) { gl.x = nx; gl.y = ny; return; }
  let gap = false;
  for (let s = 10; s <= GJ.max; s += 10) {
    const lx = gl.x + ux * s, ly = gl.y + uy * s;
    if (!L.inZone(g, lx, ly)) { gap = true; continue; }
    if (gap && L.inZone(g, lx, ly, -GJ.inset)) {
      if (Math.hypot(tx - lx, ty - ly) < gd - GJ.minGain) gl.jump = { x0: gl.x, y0: gl.y, x1: lx, y1: ly, t: 0, dur: 0.4 + s / 1000, top: GJ.h + s * 0.06 };
      break;
    }
  }
  if (!gl.jump) gl.wait = true;   // no lit ground within a jump: she waits at the edge (view3d waves the player over)
}
function girlPos() {
  if (!ch || !ch.girl || ch.id === "m11") return null;
  if (ch.id === "m9") return cs.girl || { x: mx(ch.girl.x), y: my(ch.girl.y) };
  if (ch.id === "m10" && ST.m10done) return null;
  return { x: mx(ch.girl.x), y: my(ch.girl.y) };
}
function camPos() {
  if (!ch) return null;
  if (ch.id === "m8") { if (cs.a >= 2 && !cs.b) return { x: mx(124), y: my(52.5) }; if (cs.b) return { x: mx(175), y: my(52.5) }; return null; }
  return ch.camera ? { x: mx(ch.camera.x), y: my(ch.camera.y) } : null;
}
function drawKid(x, y, sc, col, lamp, hood, name, face) {
  const r = 26 * sc * 1.4;
  cx.fillStyle = hood ? "#2a3550" : col; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill();
  if (lamp) { cx.fillStyle = "#fff8d0"; cx.beginPath(); cx.arc(x + Math.cos(face || 0) * r * 0.5, y + Math.sin(face || 0) * r * 0.5, 3.5, 0, 7); cx.fill(); }
  if (name) label(name, x, y - r - 6, "#f5d6a0");
}
function label(t, x, y, col) { cx.font = "13px 'Malgun Gothic', sans-serif"; cx.textAlign = "center"; cx.fillStyle = "rgba(0,0,0,0.55)"; const w = cx.measureText(t).width; cx.fillRect(x - w / 2 - 4, y - 13, w + 8, 18); cx.fillStyle = col; cx.fillText(t, x, y); }

function drawBackdrop() {
  const W = cv.width, H = cv.height;
  const gr = cx.createRadialGradient(W / 2, H * 0.55, 10, W / 2, H * 0.55, H * 0.7); gr.addColorStop(0, "#1c2030"); gr.addColorStop(1, "#05060a"); cx.fillStyle = gr; cx.fillRect(0, 0, W, H);
  cx.fillStyle = "#ffe8b0"; cx.beginPath(); cx.arc(W / 2, H * 0.36, 6 + Math.sin(performance.now() / 600) * 1.5, 0, 7); cx.fill();
}
function drawScene() {
  const W = cv.width, H = cv.height, t = scn.t;
  const look = (dlg && dlg.items[dlg.i] && dlg.items[dlg.i].look) || scn.look;
  cx.fillStyle = "#06070b"; cx.fillRect(0, 0, W, H);
  const cxm = W / 2, cym = H * 0.42, R = Math.min(W, H) * 0.32;
  const bright = { plaza: 0.6, swarm: 0.55, bright: 0.95, flicker: Math.random() > 0.5 ? 0.9 : 0.1, swarm2: 0.4, dark: 0, fallen: 0, ring: 0.45, ringHood: 0.25, ringOff: 0, end: 0.3 }[look] || 0;
  if (bright > 0) { const gr = cx.createRadialGradient(cxm, cym, 0, cxm, cym, R * 1.6); gr.addColorStop(0, `rgba(255,220,150,${bright})`); gr.addColorStop(1, "rgba(0,0,0,0)"); cx.fillStyle = gr; cx.fillRect(0, 0, W, H); }
  if (["plaza", "swarm", "bright", "flicker", "swarm2"].includes(look)) { cx.fillStyle = "#3a4050"; cx.fillRect(cxm - 50, cym - R * 0.9, 100, 60); cx.fillStyle = look === "bright" ? "#fff" : "#9fe0ff"; cx.fillRect(cxm - 30, cym - R * 0.9 + 15, 60, 30); }
  const n = { swarm: 18, swarm2: 30, ring: 14, ringHood: 14, flicker: 22, bright: 16 }[look] || 0;
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.283 + t * 0.1, rr = (look === "swarm2" ? R * (0.45 + 0.1 * Math.sin(t * 2 + i)) : R * (0.8 + 0.08 * Math.sin(t + i)));
    const x = cxm + Math.cos(a) * rr, y = cym + Math.sin(a) * rr * 0.6;
    cx.fillStyle = "rgba(0,0,0,0.95)"; cx.beginPath(); cx.ellipse(x, y, 22, 26, 0, 0, 7); cx.fill(); cx.fillStyle = "#dfe6ff"; cx.fillRect(x - 6, y - 4, 3, 3); cx.fillRect(x + 3, y - 4, 3, 3);
  }
  if (!["dark"].includes(look)) {
    if (["fallen", "ring", "ringHood", "ringOff"].includes(look)) { cx.fillStyle = "#6b6258"; cx.beginPath(); cx.ellipse(cxm, cym + 10, 28, 12, 0.2, 0, 7); cx.fill(); }
    else if (look !== "end") { cx.fillStyle = "#f5d6a0"; cx.beginPath(); cx.arc(cxm + (look === "plaza" ? -60 : 0), cym + (look === "plaza" ? 20 : -R * 0.3), 13, 0, 7); cx.fill(); }
    if (look !== "end") { cx.fillStyle = look === "ringHood" ? "#2a3550" : "#f2e6d0"; cx.beginPath(); cx.arc(cxm - 40, cym + R * 0.55, 12, 0, 7); cx.fill(); }
  }
  if (look === "end") {
    const e = scn.end || "";
    cx.fillStyle = "#e8c070"; cx.fillRect(W * 0.22, H * 0.3, 26, 18); cx.fillStyle = "#2a2d38"; cx.fillRect(W * 0.18, H * 0.34, 90, 70);
    for (let i = 0; i < 4; i++) { const x = W * 0.62 + i * 70; const gr = cx.createRadialGradient(x, H * 0.4, 0, x, H * 0.4, 90); gr.addColorStop(0, "rgba(255,210,140,0.5)"); gr.addColorStop(1, "rgba(0,0,0,0)"); cx.fillStyle = gr; cx.fillRect(x - 90, H * 0.4 - 90, 180, 180); }
    const tx = e.startsWith("home") ? W * 0.3 : W * 0.6, k = Math.min(1, t / 8);
    cx.fillStyle = e === "lamp_pes" ? "#2a3550" : "#f2e6d0"; cx.beginPath(); cx.arc(W / 2 + (tx - W / 2) * k, H * 0.62 - k * H * 0.1, 12, 0, 7); cx.fill();
  }
}

// M1T: temporary tuning panel for map 1's starting light (12-03). Values are kept in localStorage; fog(k) scales the
// street fog's near/far from whatever view3d set (wide/near/tight), remembering that base so it never compounds.
const M1T = (() => {
  const DEF = { hemi: 0.2, moon: 0.34, sky: 0.4, fog: 2.35 };   // picked by the user 12-03
  const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);   // the panel and saved values are for the work PC only
  const KEY = "ashlight_m1tune", v = Object.assign({}, DEF, LOCAL ? JSON.parse(localStorage.getItem(KEY) || "{}") : {});
  let base = null, last = null;
  const fog = k => {
    const f = V3.scene && V3.scene.fog; if (!f) return;
    if (!last || f.near !== last[0] || f.far !== last[1]) base = [f.near, f.far];   // view3d changed it: take the new base
    f.near = base[0] * k; f.far = base[1] * k; last = [f.near, f.far];
  };
  const ROWS = [["hemi", "주변광(인공광 번짐)", 0, 1.6, 0.02], ["moon", "달빛", 0, 1.5, 0.02], ["sky", "하늘·안개 밝기", 0.2, 1.5, 0.02], ["fog", "안개 거리 배율", 0.6, 3, 0.05]];
  let el = null;
  const save = () => localStorage.setItem(KEY, JSON.stringify(v));
  const draw = () => {
    if (!el) {
      el = document.createElement("div"); el.id = "m1tune";
      el.style.cssText = "position:fixed;right:12px;top:44px;z-index:50;background:rgba(8,10,16,.82);border:1px solid #2a3040;border-radius:6px;padding:8px 10px;font-size:12px;color:#dfe6f5;display:grid;grid-template-columns:auto 120px 34px;gap:4px 8px;align-items:center";
      el.addEventListener("keydown", e => e.stopPropagation(), true);
      document.body.appendChild(el);
    }
    el.innerHTML = `<b style="grid-column:1/4;color:#c9b27a">맵 1 시작 빛 (임시)</b>` +
      ROWS.map(([k, t, a, b, s]) => `<span>${t}</span><input type="range" min="${a}" max="${b}" step="${s}" value="${v[k]}" data-k="${k}"><span id="m1v_${k}">${(+v[k]).toFixed(2)}</span>`).join("") +
      `<span style="grid-column:1/4;display:flex;gap:6px;margin-top:4px"><button data-a="def">기본값</button><button data-a="copy">값 복사</button><span style="color:#8a93a8">걸을수록 원래 어둠으로 내려감</span></span>`;
    el.querySelectorAll("input").forEach(i => i.oninput = () => { v[i.dataset.k] = +i.value; $("m1v_" + i.dataset.k).textContent = (+i.value).toFixed(2); save(); });
    el.querySelector('[data-a="def"]').onclick = () => { Object.assign(v, DEF); save(); draw(); };
    el.querySelector('[data-a="copy"]').onclick = e => { navigator.clipboard.writeText(JSON.stringify(v)); e.target.textContent = "복사됨"; };
  };
  const show = on => { if (!LOCAL) return; if (on && !el) draw(); if (el) el.hidden = !on; };
  return { v, fog, show };
})();

const API3 = {
  look() {
    const id = ch.id;
    M1T.show(id === "m1" && mode === "play");
    if (id !== "m1") M1T.fog(1);
    if (id === "m1") {   // the road home darkens with cs.dk (0..1), then the lamps go, then the head lamp
      if (cs.st >= 8) { M1T.fog(1); return { bg: 0x040508, hemi: cs.lit ? 0.24 : 0.05, ground: 0x2a2e38, moon: 0 }; }
      const k = cs.st >= 3 ? 1 : cs.dk || 0, mix = (a, b) => Math.round(a + (b - a) * k);
      // 12-03: the start is an ordinary evening street (dusk-blue sky and haze, moonlight); it sinks to the old dark as the windows go out.
      // Start values come from M1T (temporary tuning panel); the end values are the old dark ones.
      const t = M1T.v, sk = t.sky;
      M1T.fog(t.fog + (1 - t.fog) * k);
      return { bg: (mix(0x2c * sk, 0x05) << 16) | (mix(0x36 * sk, 0x06) << 8) | mix(0x52 * sk, 0x0b), hemi: t.hemi + (0.14 - t.hemi) * k, ground: 0x2a2e38, moon: t.moon * (1 - k) };
    }
    if (id === "m12") return { bg: 0x030305, hemi: cs.lit ? 0.18 : 0.04, ground: 0x1b1e26 };
    if (id === "m14") return { bg: 0x121a2c, hemi: 0.42, ground: 0x2a3040, moon: 0.4 };
    return { bg: 0x06070b, hemi: 0.3, ground: 0x1b1e26 };
  },
  windowOn(wx) { return !(ch.id === "m1" && (cs.st >= 3 || (cs.dk || 0) > 0.08 + ((wx * 37) % 100) / 100 * 0.8)); },
  winOff() { return ch.id === "m1" ? (cs.st >= 3 ? 1 : Math.min(1, (cs.dk || 0) * 1.05)) : 0; },   // share of the town's lit windows gone dark
  goalAllowed() { return goalAllowed(); },
  lightR() { return lightR(); },
  showShadows() { return !(ch.id === "m12" && !cs.lit); },
  hooded() { return !!g.S.pl.cover || (ch.id === "m14" && ST.look === "hood"); },
  lit() { return lit(); },
  weak() { return cs.weakT > 0; },
  girlPos() { return girlPos(); },
  camPos() { return camPos(); },
  rlSeen(id) { return cs.rlT[id] === -1; },
  bearTaken() { return !!ST.unlock.bear; },
  flashK() {   // boost: the Q flash briefly drives the 3D flash light much brighter and wider (fx_flash.js does the screen side)
    let b = { k: 0 };
    for (const f of fx) if (f.kind === "flash" || f.kind === "pop") {
      const k = 1 - (simT - f.t0) / f.dur; if (k <= 0) continue;
      const v = f.boost ? k * k * f.boost : f.kind === "pop" ? k * 0.5 : k;
      if (v > b.k) b = { k: v, x: f.x, y: f.y, r: f.lr || f.r };
    }
    return b;
  },
};

// ---------------- UI (HTML overlays) ----------------
const SPCOL = { "소녀": "#f5d6a0", "감시카메라": "#ff9a9a", "나": "#e8eefc", "불 켜졌던 소녀": "#aaa" };
let titleI = 0;
function titleNext() { titleI++; if (titleI >= D.INTRO.length) { titleI = 0; startChapter(0); } }
let lastDlgKey = "";
function drawUI() {
  // title / card / end
  const ov = $("ov");
  // rebuilt only when it changes: replacing it every frame recreated the ending's button under the pointer and swallowed the click
  const ovHtml = mode === "title" ? `<div class="big">전등을 단 아이</div><div class="prose">${D.INTRO[titleI]}</div><div class="more">Space · Enter · 클릭 (${titleI + 1}/${D.INTRO.length})</div>`
    : mode === "card" ? `<div class="num">${ch.n}</div><div class="big">${ch.title}</div><div class="sub">${ch.sub}</div><div class="more">Space · Enter</div>`
    : mode === "end" ? endHtml() : "";
  if (ov.dataset.html !== ovHtml) { ov.innerHTML = ovHtml; ov.dataset.html = ovHtml; }
  ov.hidden = !(mode === "title" || mode === "card" || mode === "end");
  // dialogue
  const box = $("dlg");
  const it = dlg && dlg.items[dlg.i];
  const key = it ? dlg.i + ":" + (it.text || "") + (it.choice ? "c" : "") + (it.choice13 ? "c13" : "") : "";
  if (key !== lastDlgKey) {
    lastDlgKey = key;
    if (!it) { box.hidden = true; if (window.SFX) SFX.voice(null); }
    else {
      box.hidden = false;
      if (it.choice) box.innerHTML = it.choice.map((c, i) => `<button data-c="${i}"><b>${i + 1}</b> ${c}</button>`).join("");
      else if (it.choice13) box.innerHTML = `<div class="q">어떻게 할까.</div>` + C13.map((c, i) => `<button data-c="${i}"><b>${i + 1}</b> ${c.label}</button>`).join("");
      else { if (window.SFX) SFX.voice(it.sp, it.text); box.innerHTML = (it.sp ? `<div class="sp" style="color:${SPCOL[it.sp] || "#ddd"}">${it.sp}</div>` : "") + `<div class="tx ${it.sp ? "" : "nar"}">${it.text}</div><div class="more">▼</div>`; }
    }
  }
  // floats
  const fl = floats.filter(f => f.until > simT); floats = fl;
  $("fl").innerHTML = fl.map(f => `<div>${f.sp ? `<span style="color:${SPCOL[f.sp] || "#ddd"}">${f.sp}</span> ` : ""}${f.text}</div>`).join("");
  // hud
  const hud = $("hud");
  if (mode === "play" && g) {
    const p = g.S.pl, cells = "●".repeat(p.cells) + "○".repeat(Math.max(0, p.max - p.cells));
    const keysOn = [["WASD", "걷기"], ["마우스 끌기 · ←→", "둘러보기"], ["Shift", "뛰기"], ["E", "쓰기"]];
    if (ST.unlock.flash) keysOn.push(["Q", cs.weakT > 0 ? `섬광 (약해짐 ${Math.ceil(cs.weakT)}초)` : "섬광"]);
    if (ST.unlock.hood && g.lv.allowCover) keysOn.push(["C", cs.hood ? "후드 벗기" : "후드"]);
    if (ST.unlock.throw && g.lv.allowShoot) keysOn.push(["우클릭 · G", "빛 던지기"]);
    if (((ch.id === "m1" && cs.st >= 9) || ch.id === "m12") && !cs.lit) keysOn.push(["F", "불 켜기"]);
    if (ST.unlock.bear) keysOn.push(["B", "곰인형"]);
    let amb = "";
    if (ch.id === "m1" && cs.st >= 8) amb = cs.lit ? "풀벌레 소리가 잦아들었다." : "귀뚤귀뚤... 귀뚜라미 소리가 시끄럽다.";
    hud.innerHTML = `<div class="t">${ch.n} · ${ch.title}</div>` + (amb ? `<div class="amb">${amb}</div>` : "") +
      `<div class="keys">${keysOn.map(([k, v]) => `<span><kbd>${k}</kbd>${v}</span>`).join("")}<span><kbd>Tab</kbd>숨은 수치</span><span><kbd>Esc</kbd>메뉴</span></div>`;
    hud.hidden = false;
    // gauges: light cells and stamina, bottom left
    const showCells = p.max > 0, st = Math.max(0, Math.min(1, p.stam / L.P.stamMax));
    const bulbs = showCells ? Array.from({ length: p.max }, (_, i) => `<i class="cell${i < p.cells ? " on" : ""}${cs.weakT > 0 ? " weak" : ""}"></i>`).join("") : "";
    $("gauge").innerHTML = (showCells ? `<div class="row"><span class="lab">빛</span>${bulbs}${cs.weakT > 0 ? `<span class="note">약해짐 ${Math.ceil(cs.weakT)}초</span>` : ""}</div>` : "") +
      `<div class="row"><span class="lab">숨</span><span class="bar${p.winded ? " winded" : ""}"><span style="width:${(st * 100).toFixed(0)}%"></span></span>${p.winded ? `<span class="note">숨참</span>` : ""}</div>`;
    $("gauge").hidden = false;
    // weakened light: the screen edges close in and breathe while it lasts, then open up over the last second
    const wk = cs.weakT > 0 ? Math.min(1, cs.weakT) * (0.75 + 0.25 * Math.sin(simT * 7)) : 0;
    $("weakfx").style.opacity = wk.toFixed(2);
    const hasFuse = (g.lv.pickups || []).some(k => k.kind === "fuse");
    $("inv").innerHTML = hasFuse ? `<span class="lab">퓨즈</span><i class="fuse${p.fuse ? " on" : ""}"></i><span class="note">${p.fuse ? "있음" : "없음"}</span>` : "";
    $("inv").hidden = !hasFuse;
  } else hud.hidden = mode !== "scene";
  if (!(mode === "play" && g)) $("gauge").hidden = $("inv").hidden = true;
  if (!(mode === "play" && g)) $("weakfx").style.opacity = 0;
  if (mode === "scene") hud.innerHTML = `<div class="t">${ch.n} · ${ch.title}</div>`;
  // stats
  const sb = $("stats");
  sb.hidden = !showStats;
  if (showStats) sb.innerHTML = statsHtml();
}
function statsHtml() {
  const s = ST.stats;
  return `<div class="t">숨은 수치 (시험용)</div><div>낙관 <b>${s.opt}</b> · 비관 <b>${s.pes}</b> · 현실감 <b>${s.real}</b> <span class="dim">(12 이상이면 집)</span></div>` +
    `<div class="dim">현실감 얻은 맵: ${Object.entries(ST.real).map(([k, v]) => k + " " + v).join(", ") || "없음"}</div>` +
    `<div class="dim">10번 방법: ${ST.m10 ? ST.m10.via + " · " + (ST.m10.how === "hood" ? "후드 (비관 +1)" : "빛 (낙관 +1)") : "아직"} · 13번: ${ST.m13 || "아직"}</div>` +
    `<table>${ST.log.map(l => `<tr><td>${l.ch}</td><td>${l.pick}</td><td>${l.line}</td><td>${l.stat ? (l.stat === "opt" ? "낙관" : "비관") + (l.delta > 0 ? " +" : " ") + l.delta : ""}</td></tr>`).join("")}</table>`;
}
function endHtml() {
  const k = endingKey(), e = ENDS[k];
  return `<div class="num">끝</div><div class="big">${e.name}</div><div class="sub">낙관 ${ST.stats.opt} · 비관 ${ST.stats.pes} · 현실감 ${ST.stats.real}</div>` +
    `<div class="prose small">${ST.log.map(l => `${l.ch} ${l.pick} — ${l.line}`).join("<br>")}</div><div class="btns"><button onclick="__story.restart()">처음부터</button></div>`;
}

// ---------------- menu ----------------
let menuOpen = false;
function toggleMenu() {
  menuOpen = !menuOpen; const mn = $("menu"); mn.hidden = !menuOpen;
  if (menuOpen) mn.innerHTML = `<div class="t">메뉴</div><button onclick="__story.menu()">계속하기</button><button onclick="__story.restart()">처음부터</button><button onclick="__story.retry()">이 맵 다시</button>` +
    `<div class="t2">맵 고르기 (수치는 그대로)</div><div class="grid">${D.CH.map((c, i) => `<button onclick="__story.jump(${i})">${c.n} ${c.title}</button>`).join("")}</div>` +
    `<div class="t2">소리</div><div>${SFX.sliders()}</div><div style="margin-top:6px">음악 ${SFX.bgmButtons()}</div>`;
}

// ---------------- boot ----------------
const saved = store("ashlight_story2");   // 2: maps 1-3 became one chapter, old saves point at other chapters
window.__story = {
  ST, get ch() { return ch; }, get g() { return g; }, get cs() { return cs; }, get dlg() { return dlg; }, get mode() { return mode; },
  restart() { freshState(); menuOpen = false; $("menu").hidden = true; mode = "title"; titleI = 0; dlg = null; scn = null; ch = null; g = null; save(); },
  retry() { menuOpen = false; $("menu").hidden = true; startChapter(ST.ci); },
  menu() { toggleMenu(); },
  jump(i) { menuOpen = false; $("menu").hidden = true; unlockFor(i); startChapter(i); },
  start() { if (mode === "card") beginChapter(); },
  next() { advance(); }, choose(n) { const it = dlg && dlg.items[dlg.i]; if (it && it.choice13) choose13(n); else choose(n); },
  skipDlg(pick) { let k = 0; while (dlg && k++ < 200) { const it = dlg.items[dlg.i]; if (it.choice) choose(pick || 0); else if (it.choice13) choose13(pick || 0); else advance(); } },
  tp(x, y) { g.S.pl.x = mx(x); g.S.pl.y = my(y); },
  press(k) { pressed[k] = true; },
  // test bot; a catch rewinds the game to the checkpoint, so the bot is rebuilt from that state
  bot(ix) { const lv = g.lv, steps = lv.plans && lv.plans[ix || 0] && lv.plans[ix || 0].steps; if (!steps) return false; let b = L.Bot(g, steps, 7, 1), c0 = g.S.caught; this.botObj = b; botDrive = dt => { if (g.S.caught !== c0) { c0 = g.S.caught; b = L.Bot(g, steps, 7 + c0, 1); this.botObj = b; } return b(dt); }; return true; },
  stopBot() { botDrive = null; },
};
if (saved && saved.ci > 0) { Object.assign(ST, saved); $("resume").hidden = false; $("resume").innerHTML = `<button onclick="__story.cont()">이어하기 — ${D.CH[saved.ci].n} ${D.CH[saved.ci].title}</button><button onclick="__story.restart();document.getElementById('resume').hidden=true">처음부터</button>`; }
// ---------- debug panel (` key or the top-right button): jump to any stage straight into play, plus test helpers ----------
const DBG = { open: false, noCatch: false };
function dbgDraw() {
  const el = $("dbg"); el.hidden = !DBG.open; $("dbgBtn").classList.toggle("on", DBG.open);
  if (!DBG.open) return;
  const inPlay = mode === "play" && g;
  el.innerHTML = `<div class="t">디버그 <span class="dim">(\` 키로 열고 닫기)</span></div>` +
    `<div class="grid">${D.CH.map((c, i) => `<button class="${i === ST.ci ? "cur" : ""}" onclick="__story.dbgGo(${i})">${c.n} ${c.title}</button>`).join("")}</div>` +
    `<div class="row">` +
    `<label><input type="checkbox" ${DBG.noCatch ? "checked" : ""} onchange="__story.dbgNoCatch(this.checked)"> 안 잡힘</label>` +
    `<button ${inPlay ? "" : "disabled"} onclick="__story.dbgFill()">빛 채우기</button>` +
    `<button ${inPlay ? "" : "disabled"} onclick="__story.dbgFuse()">퓨즈 주기</button>` +
    `<button ${inPlay ? "" : "disabled"} onclick="__story.dbgGoal()">목표 앞으로</button>` +
    `<button ${dlg ? "" : "disabled"} onclick="__story.skipDlg(); __story.dbgDraw()">대사 넘기기</button></div>` +
    `<div class="row">시야 ${[["wide", "넓게(이전)"], ["near", "좁게"], ["tight", "아주 좁게"]].map(([k, t]) => `<button class="${V3.view === k ? "cur" : ""}" onclick="V3.setView('${k}'); __story.dbgDraw()">${t}</button>`).join("")}</div>` +
    `<div class="row">달리기 ${Object.entries(V3.RUNS).map(([k, t]) => `<button class="${V3.run === k ? "cur" : ""}" onclick="V3.setRun('${k}'); __story.dbgDraw()">${t}</button>`).join("")} <span class="dim">쫓길 때는 10 Look Behind</span></div>` +
    `<div class="row">달리기 배속 ${Object.entries(V3.RUNRATES).sort((x, y) => y[0] - x[0]).map(([k, t]) => `<button class="${V3.runRate === +k ? "cur" : ""}" onclick="V3.setRunRate('${k}'); __story.dbgDraw()">${t}</button>`).join("")} <span class="dim">맞춤 = 발이 땅에 붙는 속도</span></div>` +
    `<div class="row">가로등 안개 ${Object.entries(V3.LAMPFOGS).map(([k, t]) => `<button class="${V3.lampFog === +k ? "cur" : ""}" onclick="V3.setLampFog('${k}'); __story.dbgDraw()">${t}</button>`).join("")} <span class="dim">켜진 가로등 빛이 길 안개보다 몇 배 멀리까지 보이나</span></div>` +
    `<div class="row">소리 ${SFX.sliders()}</div><div class="row">음악 ${SFX.bgmButtons()}</div>`;
}
function dbgApply() { if (g) g.C.catchR = DBG.noCatch ? -1 : L.P.cr.catchR; }
Object.assign(window.__story, {
  dbgDraw,
  dbgToggle() { DBG.open = !DBG.open; dbgDraw(); },
  dbgGo(i) { this.jump(i); beginChapter(); dbgApply(); dbgDraw(); },
  dbgNoCatch(on) { DBG.noCatch = on; dbgApply(); },
  dbgFill() { const p = g.S.pl; p.cells = p.max = Math.max(p.max, 1); cs.weakT = 0; dbgDraw(); },
  dbgFuse() { g.S.pl.fuse = 1; },
  dbgGoal() { const G = g.lv.goal, p = g.S.pl, d = Math.hypot(G.x - p.x, G.y - p.y) || 1, back = Math.min(d, (G.r || 150) + 120); p.x = G.x - (G.x - p.x) / d * back; p.y = G.y - (G.y - p.y) / d * back; },
});
$("dbgBtn").onclick = () => window.__story.dbgToggle();
window.__story.cont = () => { $("resume").hidden = true; startChapter(ST.ci); };
{ // ?ch=<chapter id | level id> opens that chapter's card (the level editor's "게임에서 열기")
  const q = new URLSearchParams(location.search).get("ch");
  const i = q ? D.CH.findIndex(c => c.id === q || c.lab === q || (c.level && c.level.id === q)) : -1;
  if (i >= 0) window.__story.jump(i);
}
requestAnimationFrame(frame);
})();
