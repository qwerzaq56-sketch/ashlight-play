// 「전등을 단 아이」 main story player: chapters from data.js in order, the lab sim (../lab/sim.js) for movement,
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
  ST.unlock.bear = ci > ix("m4"); ST.unlock.flash = ci > ix("m5"); ST.unlock.hood = ci > ix("m7"); ST.unlock.throw = ci > ix("m9") && ci <= ix("m11");   // 11-1: the orb goes back to the girl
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
        { x: 160, y: 60, r: 14, text: "작업등 퓨즈가 두 개뿐이야. 뒤 등에서 뽑아서 앞 등에 꽂으면 되겠다." }, { caught: 3, text: "쪽문 안쪽은 밝아. 거기 숨어서 기다리자." },
        { caughtIn: [106, 8, 120, 46], n: 2, text: "그림자가 날 보지 않을 때 몰래 뒤따라가자." }],   // caught twice in alley B (the fuse alley)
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
  if (HALL(ch.id)) {   // 11: walk to the girl; 12: talk to her where she fell; 13: nothing
    if (cs.part === 11 && !cs.talked) { const gp = girlPos(); return gp && { x: gp.x, y: gp.y, label: "소녀" }; }
    if (cs.part === 11 && !cs.pin) { const gp = girlPos(); return gp && { x: gp.x, y: gp.y, label: "소녀" }; }   // 12-10 o: talk to her at the panel; she puts the fuse in
    if (cs.part === 12 && !cs.done) return { x: mx(ch.girlDown.x), y: my(ch.girlDown.y), label: "소녀" };
    return null;
  }
  if (ch.id === "m5" && cs.stage < 4) return null;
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
// pressed Q / G with the hood up: one short line at once, replacing the last one (voice only every few seconds)
const HOOD_LINE = "...후드부터 벗어야 해. (C: 후드 벗기)";
function hoodSay() {
  floats = floats.filter(f => !f.hood);
  const voice = simT - (cs.hoodSayT ?? -9) > 3; cs.hoodSayT = voice ? simT : cs.hoodSayT;
  if (voice) setFloat("나", HOOD_LINE, 2.5); else floats.push({ sp: "나", text: HOOD_LINE, until: simT + 2.5 });
  floats[floats.length - 1].hood = 1;
}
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
  dlg.items.splice(dlg.i + 1, 0, ...[{ sp: "나", text: it.choice[n] }, { sp: it.who, text: it.replies[n] }].filter(x => x.text));   // an empty reply: no answer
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
  ST.ci = i; chapterStartState(i); ch = D.CH[i]; g = null; cs = { t: 0, caught: 0, hintDone: {}, rlT: {}, gazeT: 0, stage: 0, evSeen: {}, causes: {}, caughtIn: {}, tipT: -99, tipSaid: {}, prog: { best: 1e9, t: 0 } };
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
  if (HALL(ch.id)) hallStarted();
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
  if (HALL(ch.id)) return !cs.off;
  if (ch.id === "m14") return ST.look !== "off";
  return true;
}
function lightR() {
  const p = g.S.pl;
  let r = ch.id === "m1" && !cs.lit ? (cs.st >= 8 ? 55 : 150 - 40 * (cs.dk || 0)) : ch.id === "m14" ? 160 : !lit() ? 55 : HALL(ch.id) && cs.boost ? 620 : HALL(ch.id) && cs.dim ? 140 : 340;
  if (p.cover) r *= 0.55;
  if (cs.weakT > 0) r *= 0.42;
  if (cs.gazeT > 0.4) r *= 0.65;
  return r;
}
function goalLock() {   // returns a line when the goal may not be used yet
  if (ch.id === "m1" && !cs.lit) return cs.st >= 8 ? "깜깜해서 더 못 가겠어." : null;
  if (ch.id === "m5" && cs.stage < 4) return null;
  if (ch.id === "m10" && !cs.camTalked) return null;
  return null;
}
function goalAllowed() {
  if (ch.id === "m1") return !!cs.lit;
  if (ch.id === "m5") return cs.stage >= 4;
  if (HALL(ch.id)) return false;   // 11-13 end by the story, not by a goal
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
      // caughtIn hints: count catches inside a box (plan metres), using where the child stood the frame before the rewind
      for (const [i, h] of (HINTS[ch.id] || []).entries()) if (h.caughtIn && cs.lastXY) {
        const [x0, y0, x1, y1] = h.caughtIn, [px, py] = cs.lastXY;
        if (px >= mx(x0) && px <= mx(x1) && py >= my(y0) && py <= my(y1)) cs.caughtIn[i] = (cs.caughtIn[i] || 0) + 1;
      }
      // m7: a catch rewinds to the checkpoint and the gap shadows go back to sleep in their gaps
      if (ch.lab || ch.id === "m7") resetShadows();
    }
    if (e.type === "hit") { cs.weakT = WEAK; setFloat("", "섬광! ...불이 꺼질 듯 약해졌다. 앞이 잘 안 보인다.", 3.5); fx.push({ kind: "flash", x: p.x, y: p.y, t0: simT, dur: 0.45, r: 520 }, { kind: "flash", x: p.x, y: p.y, t0: simT, dur: 0.6, boost: 3.2, lr: 1100, kid: true }); if (window.FXF) FXF.flash(p.x, p.y); if (window.FXK) FXK.flash(); }
    if (e.type === "stun") { fx.push({ kind: "stun", x: e.x, y: e.y, t0: simT, dur: 0.6, r: 90 }); if (window.FXF) FXF.stun(e.x, e.y); }
    if (e.type === "shotlamp") fx.push({ kind: "pop", x: e.x, y: e.y, t0: simT, dur: 0.6, r: 220 });
  }
  if (cs.weakT > 0) { cs.weakT -= dt; if (cs.weakT <= 0) { cs.weakT = 0; if (p.cells < 1 && p.max >= 1) p.cells = 1; setFloat("", "불이 다시 또렷해졌다.", 2.5); } }
  // hints
  for (const [i, h] of (HINTS[ch.id] || []).entries()) {
    if (cs.hintDone[i]) continue;
    const hit = (h.t && cs.t > h.t && !h.caught && !h.ev && h.x === undefined) || (h.caught && cs.caught >= h.caught) || (h.ev && cs.evSeen[h.ev]) || (h.x !== undefined && near(h.x, h.y, h.r)) || (h.caughtIn && (cs.caughtIn[i] || 0) >= h.n);
    if (hit) { cs.hintDone[i] = 1; cs.lastHint = h.text; setFloat("나", h.text, 5.5); }
  }
  cs.lastXY = [p.x, p.y];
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
    // 12-10 l: the stair box stands open with its fuse showing (view3d S.openFed), so the fuse is seen burning out; it shuts once the child puts one in
    S.openFed = { s2: !cs.putIds.s2 };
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
    // 12-10 n: staged in order, nothing jumps: the shadow walks up to the girl on its own (the sim is kept off it with
    // sleep), she turns to it (cs.girlLook, view3d), and only then "저리 가!" and the flash; the stun leaves it where it stands
    if (cs.stage === 0) { c.sleep = 1; if (p.x > mx(17)) cs.stage = 1; }
    if (cs.stage === 1) {
      c.sleep = 1; const tx = mx(37), ty = my(16), dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy), st = Math.min(d, 75 * dt);
      if (d > 1) { c.x += dx / d * st; c.y += dy / d * st; c.face = Math.atan2(dy, dx); }
      cs.girlLook = { x: c.x, y: c.y };
      if (d < 40) { cs.stage = 1.5; say([["", "그림자 하나가 불빛 가장자리까지 기어 온다."], ["소녀", "저리 가! ...팡!"]], () => {
      fx.push({ kind: "flash", x: mx(30), y: my(16), t0: simT, dur: 0.6, r: 600 }); c.sleep = 0; c.mode = "stun"; c.stunT = 3; cd.path = [[mx(45.5), my(16), 180]];
      say([["", "소녀의 불이 확 밝아지자 그림자가 움찔 물러났다. 사라지지는 않았다. 소녀의 불이 잠깐 가물거린다."], ["", "(Q: 섬광 — 가까이 온 그림자를 잠깐 밀어낸다. 없애지는 못하고, 쓰고 나면 한동안 불이 약해진다.)"]],
        () => { ST.unlock.flash = true; cs.stage = 2; cs.girlLook = null; cs.s2 = cs.t; save(); keyFloat(["q"], "(Q: 섬광 — 가까이 온 그림자를 잠깐 밀어낸다.)"); });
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
  m11(dt) {
    hallStep(dt);
    if (cs.part !== 12) return;
    // 12: walk only where light reaches: a step out of every lamp's light is taken back
    const p = g.S.pl;
    if (L.inZone(g, p.x, p.y)) cs.okXY = [p.x, p.y]; else if (cs.okXY) { p.x = cs.okXY[0]; p.y = cs.okXY[1]; }
    const gd = ch.girlDown;
    if (pressed.e && near(gd.x, gd.y, 3.5) && !dlg && !cs.done) { cs.done = 1; hallChoice(); }   // 12-10 g: she is out cold, no line; the choice comes up at once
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
  if (kind === "ending") { scn.look = "end"; endingScene(); }
}

// ---------------- 11-13: the village hall square (12-09 new draft) ----------------
// Sheet: story sheet tab 「절정~결말 상세 (11~15)」 rows 11-13 (work notes: 「마을회관 장면 수정안 (11~13)」).
// One walk map (data.js hall()); the cutscenes run on a queue while the sim keeps stepping (the player is pinned,
// the camera turns to what matters, the shadows are moved by hand: their rush is staging only, not a game rule).
// Queue steps: ["do", fn] | ["say", lines] (waits for the dialogue) | ["wait", sec, fn(dt, k 0..1)?].
const REAL_GATE = 5;   // 현실감 기준 (12-09 사용자 결정): the 11-1 foreshadowing line and the third 13 choice
function HALL(id) { return id === "m11"; }
const P2 = (x, y) => [mx(x), my(y)];
function lampSet(id, on) { const s = g.S.lamps[id]; if (!s) return; s.on = on; s.until = -1; g.S.navVer++; }
function spark(x, y) { fx.push({ kind: "pop", x, y, t0: simT, dur: 0.5, r: 220 }); if (window.FXF) FXF.stun(x, y); }
function runQ(dt) {
  while (cs.q && cs.q.length && !dlg && mode === "play") {
    const st = cs.q[0];
    if (st[0] === "do") { cs.q.shift(); st[1](); continue; }
    if (st[0] === "say") { cs.q.shift(); say(st[1]); return; }
    st.t = (st.t || 0) + dt; if (st[2]) st[2](dt, Math.min(1, st.t / st[1]));
    if (st.t < st[1]) return;
    cs.q.shift(); dt = 0;
  }
}
// moves the shadows to the points pts (plan metres; one per shadow, repeated) over the step; they face where they go
function crsTo(pts, px) {   // px: the points are already sim px (lampRing), not plan metres
  let from = null, to = null;
  return (dt, k) => {
    const S = g.S;
    if (!from && typeof pts === "function") { from = S.crs.map(c => [c.x, c.y]); to = pts(); }   // per-shadow targets (closeIn)
    if (!from) {   // 12-10 h: each shadow takes the nearest free spot (greedy), so they don't cross each other through the light
      from = S.crs.map(c => [c.x, c.y]); const T = pts.map(q => px ? q : P2(...q)), used = new Set();
      to = S.crs.map((c, i) => T[i % T.length]);
      if (T.length >= S.crs.filter(c => c.mode !== "gone").length) {
        const pairs = [];
        S.crs.forEach((c, i) => { if (c.mode !== "gone") T.forEach((t, j) => pairs.push([Math.hypot(t[0] - c.x, t[1] - c.y), i, j])); });
        pairs.sort((a, b) => a[0] - b[0]); const done = new Set();
        for (const [, i, j] of pairs) if (!done.has(i) && !used.has(j)) { done.add(i); used.add(j); to[i] = T[j]; }
      }
    }
    const e = k * k * (3 - 2 * k);
    S.crs.forEach((c, i) => {
      if (c.mode === "gone") return; const t = to[i], f = from[i];
      c.x = f[0] + (t[0] - f[0]) * e; c.y = f[1] + (t[1] - f[1]) * e;
      if (Math.hypot(t[0] - f[0], t[1] - f[1]) > 30) c.face = Math.atan2(t[1] - f[1], t[0] - f[0]);
    });
  };
}
// 12-10 d: ten spots on a circle k x the lamp's light radius round its light point (sim px), so the shadows stand along
// the edge of the light the player sees; spots inside walls (the hall, the porch) are skipped and the ten spread over the rest
function lampRing(id, k) {
  const l = g.byId[id], R = l.r * k, free = [];
  for (let i = 0; i < 72; i++) {
    const a = i / 72 * Math.PI * 2, x = l.x + Math.cos(a) * R, y = l.y + Math.sin(a) * R;
    if (!g.walls.some(w => x > w.x0 - 40 && x < w.x1 + 40 && y > w.y0 - 40 && y < w.y1 + 40)) free.push([x, y]);
  }
  if (!free.length) return [[l.x + R, l.y]];
  return Array.from({ length: 10 }, (_, i) => free[Math.floor((i + 0.5) * free.length / 10)]);
}
// 12-10 i: each shadow comes straight in along its own bearing from the lamp and stops on the ring k x the light radius,
// so the gathered ring keeps the shape they were scattered in (nobody walks across the light); a bearing that ends in a
// wall takes the nearest free bearing. Returns a function for crsTo (targets taken when the step starts).
function closeIn(id, k) {
  return () => {
    const l = g.byId[id], R = l.r * k, free = [];
    for (let i = 0; i < 144; i++) {
      const a = i / 144 * Math.PI * 2, x = l.x + Math.cos(a) * R, y = l.y + Math.sin(a) * R;
      if (!g.walls.some(w => x > w.x0 - 40 && x < w.x1 + 40 && y > w.y0 - 40 && y < w.y1 + 40)) free.push(a);
    }
    return g.S.crs.map(c => {
      let a = Math.atan2(c.y - l.y, c.x - l.x);
      if (free.length) a = free.reduce((b, f) => Math.abs(L.angDiff(f, a)) < Math.abs(L.angDiff(b, a)) ? f : b, free[0]);
      return [l.x + Math.cos(a) * R, l.y + Math.sin(a) * R];
    });
  };
}
const ringPts = (cx0, cy0, rx, ry) => Array.from({ length: 10 }, (_, i) => { const a = -0.25 + i / 9 * 3.64; return [cx0 + Math.cos(a) * rx, cy0 + Math.sin(a) * ry]; });
function girlTo(x, y) {   // the girl runs to (x, y), keeping to the lit ground is staging (she runs straight)
  let f = null;
  return (dt, k) => { const gl = cs.girl; if (!f) f = [gl.x, gl.y]; const [tx, ty] = P2(x, y); gl.x = f[0] + (tx - f[0]) * k; gl.y = f[1] + (ty - f[1]) * k; gl.wait = false; };
}
function pinTo(x, y) {   // the player walks to (x, y) under the story's control
  let f = null;
  return (dt, k) => { if (!f) f = cs.pin.slice(); const [tx, ty] = P2(x, y); cs.pin = [f[0] + (tx - f[0]) * k, f[1] + (ty - f[1]) * k]; };
}
function lookAt(x, y) { cs.look = P2(x, y); }
// 12-09 c: one chapter (m11) on one map; cs.part 11 (the fuse) -> 12 (beside the fallen girl) -> 13 (the choice), no rebuild
function hallStarted() {
  g.C.catchR = -1;   // the shadows here stand and close in as staging; nobody is caught
  cs.part = 11;
  cs.girl = { x: mx(ch.girl.x), y: my(ch.girl.y), h: 0, wait: true };
  // only three wait at the dark edges at first; the rest show up when the fuse lights the square (fuseCut 5)
  g.S.crs.forEach((c, i) => { if (![2, 4, 9].includes(i)) { c._m = c.mode; c.mode = "gone"; } });
  g.S.crs.forEach(c => { c.sleep = 1e9; });   // 12-10 h: their own AI is held for the whole chapter; only the cuts move them (crsTo)
  if (ST.stats.real >= REAL_GATE) { setFloat("나", "내 불을 켜니까 저것들이 나타났었지. 그럼 혹시...", 6); cs.q = [["do", () => lookAt(...ch.shadowsAt[9])], ["wait", 2.2], ["do", () => { cs.look = null; }]]; }
}
// 12: out of the blackout on the same map: everything lit again, the shadows standing round the hall front facing in,
// the small lamp sputtering low, the child's light weak, next to the fallen girl
function hallAfter() {
  const p = g.S.pl, sm = g.byId.small;
  cs.part = 12; cs.black = 0; cs.girl = null; cs.look = null; floats = [];
  // the fallen girl is made by view3d at build time from chapter.girlDown: redraw the same sim (lamps, shadows, player kept)
  // once, inside the blackout, with her in it
  // 12-10 k: she lies under the small lamp: fallAt moves by as much as the lamp was moved in the F2 editor (plan metres)
  const inv = (f, t) => { let a = -50, b = 250; for (let i = 0; i < 50; i++) { const c = (a + b) / 2; if (f(c * 30) < t) a = c; else b = c; } return (a + b) / 2; };
  const fall = sm._x0 === undefined ? ch.fallAt : { x: ch.fallAt.x + inv(g.lv.X, sm.x) - inv(g.lv.X, sm._x0), y: ch.fallAt.y + inv(g.lv.Y, sm.y) - inv(g.lv.Y, sm._y0) };
  ch = Object.assign({}, ch, { girlDown: fall }); V3.build(g, ch, API3);
  for (const l of g.lv.lamps) lampSet(l.id, true);
  // 12-10 h: the shadows stay exactly where they stood round the light before the blackout (no jump, no step back)
  g.S.crs.forEach(c => { if (c._m) { c.mode = c._m; c._m = null; } c.face = Math.atan2(sm.y - c.y, sm.x - c.x); });
  cs.okXY = [p.x, p.y]; cs.dim = 1; cs.flick = 1;   // 12-10 d: the child stays where they put the fuse in (no jump)
  { const [gx, gy] = P2(ch.girlDown.x, ch.girlDown.y); V3.turn(L.angDiff(Math.atan2(gy - p.y, gx - p.x), V3.yaw)); }   // out of the dark facing her (the turn waits while a line is up)
  {
    cs.pin = [p.x, p.y];
    cs.q = [["do", () => lookAt(ch.girlDown.x, ch.girlDown.y)],
      ["say", [["", "소동이 지나가고 불이 다시 켜졌다. 소녀가 작은 가로등 아래 쓰러져 있다. 구슬은 손에서 빠져 곁 바닥에서 희미하게 빛난다."],
        ["", "그림자들이 주위를 둘러싸고 있다. 가로등이 꺼지면 다시 덮쳐들 것 같다."]]],
      ["do", () => lookAt(ch.camera.x, ch.camera.y)], ["wait", 0.8],
      ["say", [["감시카메라", "봤지. 밝으면, 이렇게 돼."], ["감시카메라", "저것들은 내가 부르지 않아도 와. 빛이 부르지."]]],
      ["do", () => { cs.pin = null; cs.look = null; setFloat("", "(빛이 닿는 곳에서만 움직일 수 있다. 소녀에게 말을 걸자.)", 6); }]];
  }
}
// 13: where the player stands after talking to her: the lamp blinks hard once, the shadows close in, the child looks at
// the girl, the lamp, the shadows; then the choice
function hallChoice() {
  const p = g.S.pl, sm = g.byId.small;
  cs.part = 13; cs.look = null;
  cs.pin = [p.x, p.y];
  cs.q = [["do", () => { lampSet("small", false); spark(sm.x, sm.y); }], ["wait", 0.4], ["do", () => lampSet("small", true)],   // 12-10 g: no shadow walk-in or look-around before the choice
    ["do", () => choice13(C13)]];
}
// every frame of 11-13: the queue, the pinned player and the turned camera, the sputtering small lamp, the girl's glare
function hallStep(dt) {
  const S = g.S, p = S.pl;
  if (cs.part === 11 && !cs.talked && cs.girl && Math.hypot(cs.girl.x - p.x, cs.girl.y - p.y) < m(6) && !dlg) {
    cs.talked = 1; cs.girl.wait = false; cs.pin = [p.x, p.y]; lookAt(ch.girl.x, ch.girl.y);
    talk("m11a", () => say([["소녀", "아, 그리고 구슬. 이제 돌려줘."], ["", "(빛 구슬을 돌려주었다. 이제 빛을 던질 수 없다.)"], ["소녀", "저기 회관 벽에 꽂는 데 있어. 따라와!"]],
      () => { ST.unlock.throw = false; save(); cs.pin = null; cs.q = girlWalk(); }));
  }
  // 12-10 o: the child follows her up to the panel and talks to her (E); she puts her father's super fuse in herself
  if (cs.part === 11 && cs.fuseWait && !dlg && pressed.e && Math.hypot(cs.girl.x - p.x, cs.girl.y - p.y) < m(4)) {
    cs.fuseWait = 0; cs.pin = [p.x, p.y]; floats = [];
    say([["소녀", "잘 봐. 아빠 슈퍼 퓨즈, 내가 꽂을게!"]], () => { cs.q = fuseCut(); });
  }
  runQ(dt);
  if (cs.pin) { p.x = cs.pin[0]; p.y = cs.pin[1]; }
  if (cs.hoodOn) p.cover = true;
  if (cs.look && !HALL(ch.id)) V3.turn(   // 12-09: the hall's cuts leave the camera free (cinematic cameras come later)
L.angDiff(Math.atan2(cs.look[1] - p.y, cs.look[0] - p.x), V3.yaw) * Math.min(1, dt * 3));
  const sl = S.lamps.small; if (sl) { if (cs.flick && sl.on) sl.until = S.t + 2.9; else if (sl.until > 0 && !cs.flick) sl.until = -1; }
  if (cs.glow && cs.girl && simT - (cs.glowT || -9) > 0.22) { cs.glowT = simT; fx.push({ kind: "flash", x: cs.girl.x, y: cs.girl.y, t0: simT, dur: 0.5, boost: cs.glow === 2 ? 3.4 : 2, lr: cs.glow === 2 ? 1300 : 900 }); }
  if (cs.boost && simT - (cs.glowT || -9) > 0.22) { cs.glowT = simT; fx.push({ kind: "flash", x: p.x, y: p.y, t0: simT, dur: 0.5, boost: 3, lr: 1200 }); }
}
// 11-1 (12-10 d): she walks the roads to the panel at one steady walking pace and waves the child over there;
// the child walks on their own (hallStep starts fuseCut on E at the panel)
function girlWalk() {
  // 12-10 j: down the middle of the two roads (data.js m11 deco paths): onto the west road, east to the junction, up to the porch
  const at = ch.girlAt, pts = [[ch.girl.x, 64.5], [45.6, 64.5], [51.3, 64.4], [55.6, 63.8], [58.4, 63.1], [54.5, 48], [50, 31], [at.x, at.y]];
  const dur = girlPath(pts), step = girlPath.step;
  // 12-10 k: with the orb back she first lights the lamps on her road (D.GIRL_LIT) - thunk, thunk, thunk, one beat apart
  // in the order she will pass them - and runs only when all are on
  const lit = (D.GIRL_LIT || []).map(id => g.byId[id]).filter(Boolean).sort((a, b) => girlPath.closest(a.x, a.y) - girlPath.closest(b.x, b.y));
  const pulse = () => fx.push({ kind: "flash", x: cs.girl.x, y: cs.girl.y, t0: simT, dur: 0.45, boost: 2.4, lr: 900 });
  return [["wait", 0.4], ["do", pulse], ["wait", 0.5],
    ...lit.flatMap(l => [["do", () => { lampSet(l.id, true); spark(l._gx || l.x, l._gy || l.y); pulse(); if (window.SFX) SFX.events(g, [{ type: "relight" }]); }], ["wait", 0.55]]),   // relight: the recorded lamp_on clip, full volume (no x: the beat shouldn't fade with distance)
    ["wait", 0.35], ["do", () => setFloat("", "(소녀를 따라가자. 회관 배전함 앞에서 소녀에게 E로 말을 걸자.)", 7)],
    ["wait", dur, step],
    ["do", () => { cs.girl.wait = true; cs.fuseWait = 1; }]];
}
// constant speed along the waypoints (plan metres); GIRL_WALK cm/s stays well under the run clip's 190 cm/s,
// so view3d plays the walk clip the whole way instead of flipping walk/run on frame-time noise
const GIRL_WALK = 340;   // 12-10 j: she runs there (view3d switches to the run clip above 1.9 m/s and back under 1.6)
function girlPath(pts) {
  const gl = cs.girl, P = [[gl.x, gl.y], ...pts.map(q => P2(...q))], acc = [0];
  for (let i = 1; i < P.length; i++) acc.push(acc[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const len = acc[acc.length - 1];
  girlPath.len = len;
  girlPath.closest = (x, y) => {   // arc length (px) along the run where it passes closest to (x, y)
    let best = 0, bd = Infinity;
    for (let i = 1; i < P.length; i++) { const n = Math.max(1, Math.ceil((acc[i] - acc[i - 1]) / 20)); for (let j = 0; j <= n; j++) { const u = j / n, px = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u, py = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u, d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = acc[i - 1] + (acc[i] - acc[i - 1]) * u; } } }
    return best;
  };
  girlPath.step = (dt, k) => {
    const s = k * len; let i = 1; while (i < P.length - 1 && acc[i] < s) i++;
    const u = (s - acc[i - 1]) / Math.max(1e-6, acc[i] - acc[i - 1]);
    gl.x = P[i - 1][0] + (P[i][0] - P[i - 1][0]) * u; gl.y = P[i - 1][1] + (P[i][1] - P[i - 1][1]) * u; gl.wait = false;
  };
  return len / GIRL_WALK;
}
// 11-2: the fuse (sheet steps 2-9; 10-11 open map 12); the child is near the panel, she steps up to it and puts the fuse in
function fuseCut() {
  const pn = ch.hallPanel, at = ch.girlAt, [px, py] = P2(pn.x, pn.y);
  return [["do", () => { lookAt(pn.x, pn.y); cs.girl.look = { x: px, y: py }; }],
    ["wait", 0.7, girlTo(pn.x - 0.4, pn.y + 1.1)],                                     // 12-10 o: she steps up to the box, facing it
    ["wait", 0.5], ["do", () => { g.S.panelIn = true; }], ["wait", 0.4],                // 2. she puts the fuse in, the panel door swings shut (view3d)
    ["do", () => spark(px, py)], ["wait", 0.45], ["do", () => spark(px, py)], ["wait", 0.6], ["do", () => spark(px, py)], ["wait", 0.7],   // 3. sparks
    ["do", () => { cs.glow = 1; cs.girl.look = null; setFloat("소녀", "봐! 나 엄청 밝아!", 4); }], ["wait", 1.4],   // 4. her hand on the box: head lamp and orb too bright
    ...D.HALL_LIT.flatMap(id => [["do", () => lampSet(id, true)], ["wait", 0.3]]),      // 5. the hall lights come on one by one
    ...g.S.crs.filter(c => c._m).flatMap(c => [["do", () => { c.mode = c._m; c._m = null; }], ["wait", 0.15]]),   // ...and the light shows the rest at the edges
    ["do", () => lookAt(61, 80)], ["wait", 0.5],
    ["do", () => setFloat("나", "위험해! 저것들이 와!", 4)],
    ["wait", 5, crsTo(closeIn("small", 1.05))],                                           // 6. the shadows rush in to the edge of the small lamp's light and stop there (12-10 h: they don't move again until the choice)
    ["do", () => { lookAt(at.x, at.y); cs.flick = 1; }], ["wait", 1.8],                   // 7. the small lamp sputters... and dies
    ["do", () => { cs.flick = 0; lampSet("small", false); }],
    ["do", () => { cs.glow = 2; setFloat("소녀", "오지 마...! 오지 마!", 4); }],       // 8. she fights with all her light; not enough
    ["wait", 2.4],                                                                      // (12-10 h: no closing in; the blackout leaves what happened to guesswork)
    ["do", () => { cs.dim = 1; }], ["wait", 1.6],                                       // 9. the child's light shakes and dims, does not go out
    ["do", () => { cs.glow = 0; cs.girl = null; for (const l of g.lv.lamps) lampSet(l.id, false); cs.black = 1; }], ["wait", 2.2],
    ["do", hallAfter]];
}
// 13: three choices; the third shows as garbled text and opens only at REAL_GATE realism (or more), then splits in two
const C13 = [
  { k: "opt", label: "맞선다", tie: "opt", look: "off", orb: true },
  { k: "pes", label: "후드를 쓰고 숨는다", tie: "pes", look: "hood" },
  { k: "real", label: "@#$##", real: "머리의 불을 끈다" },
];
const C13R = [
  { k: "real-1", label: "구슬을 소녀 곁에 두고 간다", tie: "pes", look: "off", orb: false },
  { k: "real-2", label: "구슬을 가져간다", tie: "opt", look: "off", orb: true },
];
function scramble() {   // "@#$##" until picked, then it turns into 머리의 불을 끈다 one letter at a time
  const T = "머리의 불을 끈다", G = "@#$%&*!?";
  if (!cs || !cs.scr) return "@#$##";
  const now = performance.now() / 1000, n = Math.min(T.length, Math.floor((now - cs.scr) / 0.17));   // real time: the 2 s timer in choose13 waits for it
  return T.slice(0, n) + Array.from({ length: T.length - n }, (_, i) => G[(i * 3 + Math.floor(now * 12)) % G.length]).join("");
}
function choice13(opts) { release(); dlg = { items: [{ choice13: opts }], i: 0 }; }
function choose13(n) {
  const it = dlg && dlg.items[dlg.i], c = it && it.choice13 && it.choice13[n]; if (!c || cs.scr) return;
  if (c.real) {   // garbled until realism is high enough; picked, it unscrambles letter by letter, then plays
    if (ST.stats.real < REAL_GATE) return;
    cs.scr = performance.now() / 1000; setTimeout(() => { cs.scr = 0; dlg = null; cs.q = realCut(); }, 2000); return;
  }
  dlg = null; pick13(c);
  if (c.k === "opt") cs.q = optCut(); else if (c.k === "pes") cs.q = pesCut(); else cs.q = realEnd(c);
}
function pick13(c) {
  const tie = ST.stats.opt === ST.stats.pes;
  if (tie) ST.stats[c.tie]++;
  ST.m13 = c.k; ST.look = c.look; ST.orb = !!c.orb;
  ST.log.push({ ch: "m11", key: "choice", pick: c.k, line: c.label, stat: tie ? c.tie : "", delta: tie ? 1 : 0 });
  save();
}
const gd13 = () => ch.girlDown;
function lightsBack() {   // 낙관 · 현실감: the hall lights ebb back to how the square started (only the big lamp)
  return ["small", ...D.HALL_LIT, ...D.GIRL_LIT].flatMap(id => [["do", () => { if (id === "small") cs.flick = 0; lampSet(id, false); }], ["wait", 0.45]]);
}
// 12-10 h: a screen-wide glitter for 맞선다: a warm white glow swells and fades over dur s (real time) while small
// four-point sparkles twinkle all over the screen; a DOM layer over the canvas, removed at the end
function sparkleScreen(dur) {
  if (!document.getElementById("sparkleCss")) {
    const st = document.createElement("style"); st.id = "sparkleCss";
    st.textContent = "#sparkle{position:fixed;inset:0;pointer-events:none;z-index:40;overflow:hidden}" +
      "#sparkle .glow{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 60%,rgba(255,250,225,.95),rgba(255,236,170,.55) 45%,rgba(255,220,140,0) 80%);opacity:0;animation:spkGlow var(--d) ease-in-out forwards}" +
      "#sparkle i{position:absolute;width:var(--s);height:var(--s);margin:calc(var(--s)/-2);opacity:0;animation:spkTw var(--t) ease-in-out var(--w) infinite;" +
      "background:radial-gradient(circle,#fff 0 12%,rgba(255,245,200,.9) 18%,rgba(255,240,180,0) 60%),linear-gradient(0deg,transparent 46%,#fff 50%,transparent 54%),linear-gradient(90deg,transparent 46%,#fff 50%,transparent 54%)}" +
      "@keyframes spkGlow{0%{opacity:0}35%{opacity:.85}60%{opacity:1}100%{opacity:0}}" +
      "@keyframes spkTw{0%,100%{opacity:0;transform:scale(.3) rotate(0)}50%{opacity:1;transform:scale(1) rotate(45deg)}}";
    document.head.appendChild(st);
  }
  document.getElementById("sparkle")?.remove();
  const el = document.createElement("div"); el.id = "sparkle"; el.style.setProperty("--d", dur + "s");
  let h = '<div class="glow"></div>';
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.pow(Math.random(), 0.6) * 62;   // denser toward the middle
    h += `<i style="left:${50 + Math.cos(a) * r}%;top:${55 + Math.sin(a) * r * 0.8}%;--s:${10 + Math.random() * 26}px;--t:${0.5 + Math.random() * 0.7}s;--w:${Math.random() * dur * 0.5}s"></i>`;
  }
  el.innerHTML = h; document.body.appendChild(el);
  setTimeout(() => el.remove(), dur * 1000);
}
const exitSlope = () => [["do", () => lookAt(52, 50)], ["wait", 1.4, pinTo(52, 34)], ["wait", 2.4, pinTo(52, 50)], ["wait", 0.6], ["do", () => setTimeout(nextChapter, 0)]];   // down the steps
function optCut() {   // 맞선다
  const gd = gd13();
  return [["wait", 1.2, pinTo(gd.x + 0.6, gd.y + 2)], ["do", () => lookAt(48, 35)],      // 1. in front of the fallen girl
    ["say", [["", "소녀 곁에 떨어진 구슬을 주워 빛을 키운다."], ["나", "더... 더 밝게!"]]],
    ["do", () => { cs.boost = 1; sparkleScreen(3.2); }], ["wait", 1.5],                  // 2-3. the light swells: the screen fills with glitter (12-10 h: the shadows don't move)
    ...g.S.crs.flatMap(c => [["do", () => { c.mode = "gone"; }], ["wait", 0.08]]), ["wait", 1.0],   // 4. at the brightest they break up and scatter where they stand, one after another (view3d's death fx)
    ["do", () => { cs.boost = 0; cs.off = 1; spark(g.S.pl.x, g.S.pl.y); }], ["wait", 1.6], // 5. overload: the light goes out
    ["say", [["나", "...꺼졌다. ...그림자도, 없어."]]],
    ...lightsBack(), ...exitSlope()];                                                     // 6. off down the slope, the orb in hand
}
function pesCut() {   // 후드를 쓰고 숨는다
  const gd = gd13();
  return [["say", [["나", "......"]]],
    ["do", () => { cs.hoodOn = 1; }], ["wait", 1.0, pinTo(gd.x + 0.9, gd.y + 0.9)],       // 1-2. hood up, crouched by the girl, the light still on inside
    ["do", () => lookAt(ch.camera.x, ch.camera.y)], ["wait", 0.8],                         // 3. the red light: the camera puts every light out
    ...["small", "road0", "ring0", "ring1", "ring2", "ring3", "ring4", "win0", "awn", "win1", "big"].flatMap(id => [["do", () => { if (id === "small") cs.flick = 0; lampSet(id, false); }], ["wait", 0.35]]),
    ["do", () => { cs.black = 1; lookAt(51, 40); }], ["wait", 2.6, crsTo(ch.shadowsAt)],   // 4. the shadows draw back to the square's edges
    ["say", [["감시카메라", "...그래. 그렇게 있어."]]],
    ["wait", 1.4], ["do", () => setTimeout(nextChapter, 0)]];                                // 6. black, crouched, to 14
}
function realCut() {   // 머리의 불을 끈다 (unscrambled), then the two sub-choices
  return [["say", [["나", "......"]]],
    ["do", () => { cs.off = 1; spark(g.S.pl.x, g.S.pl.y); }], ["wait", 1.4],              // 3. the child puts out the head lamp
    ...g.S.crs.flatMap((c, i) => [["do", () => { c.mode = "gone"; }], ["wait", 0.45]]),  // 4. they come no closer, and go one by one
    ["wait", 1.0], ["do", () => choice13(C13R)]];
}
function realEnd(c) {
  const gd = gd13();
  return [c.k === "real-1" ? ["wait", 1.0, pinTo(gd.x + 0.5, gd.y + 0.8)] : ["wait", 0.3],
    ["say", [["", c.k === "real-1" ? "구슬을 쓰러진 소녀 손 곁에 놓는다." : "구슬을 주머니에 넣는다."]]],
    ...lightsBack(), ...exitSlope()];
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
  // hood up: the flash and the shot are blocked (sim.js), so say so on the press itself, not silently (12-10)
  const hooded = cs.hood && g.lv.allowCover && !p.off && !p.hide;
  if (hooded && ((pressed.q && ST.unlock.flash) || ((pressed.g || pressed.rclick) && ST.unlock.throw && g.lv.allowShoot))) hoodSay();
  // light shot: gathered in the hand first (FXK.CHARGE s), then thrown at the aim of that moment (fx_kid.js draws both)
  // no light left (or hiding / switched off / hooded): no gathering at all; losing it mid-gather drops the shot (12-10)
  const canShoot = g.S.pl.cells > 0 && !g.S.pl.hide && !g.S.pl.off && !hooded;
  if ((pressed.g || pressed.rclick) && ST.unlock.throw && g.lv.allowShoot && cs.charge == null && canShoot) { cs.charge = simT; if (window.FXK) FXK.charge(); }
  if (cs.charge != null) {
    if (simT < cs.charge || !ST.unlock.throw || !g.lv.allowShoot || !canShoot) { cs.charge = null; if (window.FXK && FXK.cancel) FXK.cancel(); }
    else if (simT - cs.charge >= (window.FXK ? FXK.CHARGE : 0)) { inp.shootAt = aim; inp.charged = true; cs.charge = null; if (window.FXK) FXK.fire(aim); }
    else if (window.FXK) FXK.aimAt(aim);
  }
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
  if (mode === "play" && !menuOpen && HALL(ch.id) && dlg) V3.turn(((keys.arrowright ? 1 : 0) - (keys.arrowleft ? 1 : 0)) * 2.4 * dt);   // free look through the hall's lines
  if (mode === "play" && !dlg && !menuOpen && !(window.LOAD && LOAD.busy)) {
    V3.turn(((keys.arrowright ? 1 : 0) - (keys.arrowleft ? 1 : 0)) * 2.4 * dt);
    if (botDrive) V3.turn(L.angDiff(g.S.pl.face, V3.yaw) * Math.min(1, dt * 2.5));
    const sub = 2 * (window.__story.speed || 1), h = dt / 2;
    for (let s = 0; s < sub; s++) {
      const inp = botDrive ? botDrive(h) : readInput();
      if (s > 0 && !botDrive && !inp.charged) { inp.shootAt = null; }   // a human click throws once per frame; the bot decides every sub-step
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
  const o = !dlg && objective(); if (V3.target) V3.target(o || null);   // 12-10 l: outline the thing the marker points at
  if (!o) return;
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
  if (cs.part === 12 && near(ch.girlDown.x, ch.girlDown.y, 3.5) && !dlg && !cs.pin && !cs.done) { pr.hidden = false; pr.innerHTML = "<b>E</b> 말 걸기 · 불이 꺼져 가는 소녀"; }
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
const GJ = { follow: 150, near: 50, walk: 190, run: 400, far: 500, max: 380, minGain: 40, inset: 25, prep: 0.25, h: 25 };   // 12-08: a timid two-footed hop (prep = the crouch)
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
      if (Math.hypot(tx - lx, ty - ly) < gd - GJ.minGain) gl.jump = { x0: gl.x, y0: gl.y, x1: lx, y1: ly, t: 0, dur: 0.3 + s / 1000, top: GJ.h + s * 0.05 };
      break;
    }
  }
  if (!gl.jump) gl.wait = true;   // no lit ground within a jump: she waits at the edge (view3d waves the player over)
}
function girlPos() {
  if (ch && ch.id === "m11") return cs.girl || null;   // 11: she waits, runs to the panel, and is gone in the blackout
  if (!ch || !ch.girl) return null;
  if (ch.id === "m9") return cs.girl || { x: mx(ch.girl.x), y: my(ch.girl.y) };
  if (ch.id === "m10" && ST.m10done) return null;
  return { x: mx(ch.girl.x), y: my(ch.girl.y), look: cs.girlLook || null };   // look: where she faces instead of the player (m5)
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
    if (HALL(id)) return cs.black ? { bg: 0x020203, hemi: 0.03, ground: 0x1b1e26 } : { bg: 0x06070b, hemi: 0.22, ground: 0x1b1e26 };
    if (id === "m14") return { bg: 0x121a2c, hemi: 0.42, ground: 0x2a3040, moon: 0.4 };
    return { bg: 0x06070b, hemi: 0.3, ground: 0x1b1e26 };
  },
  windowOn(wx) { return !(ch.id === "m1" && (cs.st >= 3 || (cs.dk || 0) > 0.08 + ((wx * 37) % 100) / 100 * 0.8)); },
  winOff() { return ch.id === "m1" ? (cs.st >= 3 ? 1 : Math.min(1, (cs.dk || 0) * 1.05)) : 0; },   // share of the town's lit windows gone dark
  goalAllowed() { return goalAllowed(); },
  lightR() { return lightR(); },
  showShadows() { return true; },
  hooded() { return !!g.S.pl.cover || (ch.id === "m14" && ST.look === "hood"); },
  lit() { return lit(); },
  weak() { return cs.weakT > 0 || (HALL(ch.id) && !!cs.dim && !cs.boost); },   // 11-13: the child's light shakes, weak but not out
  girlPos() { return girlPos(); },
  camPos() { return camPos(); },
  rlSeen(id) { return cs.rlT[id] === -1; },
  bearTaken() { return !!ST.unlock.bear; },
  flashK() {   // boost: the Q flash briefly drives the 3D flash light much brighter and wider (fx_flash.js does the screen side)
    let b = { k: 0 };
    for (const f of fx) if (f.kind === "flash" || f.kind === "pop") {
      const k = 1 - (simT - f.t0) / f.dur; if (k <= 0) continue;
      const v = f.boost ? k * k * f.boost : f.kind === "pop" ? k * 0.5 : k;
      if (v > b.k) b = { k: v, x: f.x, y: f.y, r: f.lr || f.r, kid: !!f.kid };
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
  const scr = it && it.choice13 ? scramble() : "";
  const key = it ? dlg.i + ":" + (it.text || "") + (it.choice ? "c" : "") + (it.choice13 ? "c13" + it.choice13.length + scr : "") : "";
  if (key !== lastDlgKey) {
    lastDlgKey = key;
    if (!it) { box.hidden = true; if (window.SFX) SFX.voice(null); }
    else {
      box.hidden = false;
      if (it.choice) box.innerHTML = it.choice.map((c, i) => `<button data-c="${i}"><b>${i + 1}</b> ${c}</button>`).join("");
      else if (it.choice13) box.innerHTML = `<div class="q">어떻게 할까.</div>` + it.choice13.map((c, i) => {   // the garbled third: dim and dead below REAL_GATE
        const off = c.real && ST.stats.real < REAL_GATE, t = c.real ? scr : c.label;
        return `<button data-c="${i}"${off ? ` disabled style="opacity:.35;cursor:default"` : ""}><b>${i + 1}</b> ${t}</button>`;
      }).join("");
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
    if (ch.id === "m1" && cs.st >= 9 && !cs.lit) keysOn.push(["F", "불 켜기"]);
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
    `<div class="t2">소리</div><div>${SFX.sliders()}</div><div style="margin-top:6px">음악 ${SFX.bgmButtons()}</div>` +
    `<div class="t2">레벨 실험실</div><div class="grid">${D.CH.filter(c => c.lab).map(c => `<a href="../lab/play.html?l=${c.lab}" target="_blank">${c.n} ${c.title}</a>`).join("")}</div>`;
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
