// AshLight level lab: pure game logic (no rendering). Runs in the browser and in node (bot tuning).
// Units: cm, top-down plane (x right, y down the screen). Rules follow the rail/corridor "close" economy:
// light cells (0 = faint glow, never off), hold-to-charge melee 1..3 cells, obstacles mend after 2.5 s,
// fixed lamps are safe zones the creature will not enter, caught = back to the last checkpoint.
(function (root) {
"use strict";

const P = {
  walk: 300, run: 480, stamMax: 2.5, stamWalk: 0.5, stamIdle: 1, stamRest: 1, rad: 28, useR: 115, hitR: 175, hitArc: 0.95, chargeStep: 0.45, maxHit: 3,
  stun: 3, kill: 3, comboSec: 4, mend: 2.5, throwR: 1300, flight: 0.55, offMax: 5, offCool: 3,
  chargeRate: 1.5, pickR: 75, lureR: 750, lureDur: 4.5, lureWake: 350, lureFlight: 0.5, jarR: 150, coverSee: 0.4, coverSpeed: 0.7, dollLit: 200, dollPerCell: 130, mothFill: 6, mothDrop: 1.2, mothBuzz: 0.35, mothHear: 1300,
  shootR: 950, shootSpd: 2200, shootStun: 2.2, shootRad: 48, shootFlash: 600, shootCool: 0.5,
  lobR: 1000, lobSpd: 1300, lobUp: 0.35, lobStep: 0.45, lobTap: 0.2, lobRad: [0, 150, 220, 300], lobStun: 3.5, lobFlash: 950,
  cr: { patrol: 180, chase: 390, search: 270, see: 900, fov: 60, near: 170, notice: 0.35, lose: 2.2,
        catchR: 62, hearRun: 550, hearStone: 1150, hearRelight: 1300, look: 3, rad: 34, zoneGive: 2.5, hearCreak: 800, lureSee: 1300, hearSpark: 700, doll: 150, dollWake: 750 },
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hyp = Math.hypot;
function rng(seed) { let s = (Math.imul(seed >>> 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1; for (let i = 0; i < 12; i++) { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; } return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

// ---------- geometry ----------
function segBox(ax, ay, bx, by, b) {   // segment vs box interior (slab test)
  let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
  for (const [p, d, lo, hi] of [[ax, dx, b.x0, b.x1], [ay, dy, b.y0, b.y1]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
    let u = (lo - p) / d, v = (hi - p) / d; if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 >= t1) return false;
  }
  return true;
}
function pushOut(e, r, b) {
  const cx = clamp(e.x, b.x0, b.x1), cy = clamp(e.y, b.y0, b.y1);
  let dx = e.x - cx, dy = e.y - cy, d = hyp(dx, dy);
  if (d >= r) return;
  if (d < 1e-6) {   // centre inside: leave by the nearest face
    const opts = [[e.x - b.x0, -1, 0], [b.x1 - e.x, 1, 0], [e.y - b.y0, 0, -1], [b.y1 - e.y, 0, 1]].sort((a, c) => a[0] - c[0]);
    const [pen, nx, ny] = opts[0]; e.x += nx * (pen + r); e.y += ny * (pen + r); return;
  }
  e.x += dx / d * (r - d); e.y += dy / d * (r - d);
}
function boxDist(x, y, b) { return hyp(x - clamp(x, b.x0, b.x1), y - clamp(y, b.y0, b.y1)); }
const B = a => ({ x0: Math.min(a[0], a[2]), y0: Math.min(a[1], a[3]), x1: Math.max(a[0], a[2]), y1: Math.max(a[1], a[3]) });

// ---------- game ----------
// kinds: wall (blocks body + sight), fence (body only), low (body only, short), hedge (like wall), phantom (wall that exists only while lit)
// water (body only, flat), shadow (a shadow bridge over water: the child can walk it only while lit; creatures never can)
const SIGHT = { wall: 1, hedge: 1, phantom: 1, fence: 0, low: 0, glass: 0, water: 0, shadow: 0 };

function create(lv, opt) {
  opt = opt || {};
  const d = opt.d || 1;
  const C = Object.assign({}, P.cr);
  // one difficulty number d (1 = base) moves every creature knob together
  const k = Math.pow(d, 0.6);
  C.patrol *= k; C.chase *= k; C.search *= k; C.doll *= k; C.dollWake *= Math.min(1.9, 0.6 + 0.4 * d); C.see *= Math.min(1.9, 0.6 + 0.4 * d); C.fov = Math.min(85, 50 + 10 * d);
  C.notice /= d; C.look /= Math.max(0.5, d); C.hearRun *= 0.7 + 0.3 * d; C.waitK = 1 / Math.max(0.5, d); C.offMax = (lv.offMax || P.offMax) * Math.min(1.3, Math.pow(d, -0.4)); C.hearCreak *= 0.7 + 0.3 * d; C.hearSpark *= 0.7 + 0.3 * d;
  const g = { lv, P, C, d, rand: rng(opt.seed || 1), mode: opt.mode || "game", msgs: [], ev: [], navCache: {} };
  g.walls = (lv.walls || []).map((w, i) => Object.assign(B(w), { kind: w[4] || "wall", h: w[5] || (w[4] === "fence" ? 170 : w[4] === "low" ? 90 : w[4] === "glass" ? 280 : w[4] === "water" || w[4] === "shadow" ? 6 : 320), i }));
  g.gates = (lv.gates || []).map(o => Object.assign(B(o.box), o));
  g.obs = (lv.obstacles || []).map(o => Object.assign(B(o.box), o));
  g.trains = (lv.trains || []).map(o => Object.assign(B(o.box), o));
  g.noisy = (lv.noisy || []).map(a => Object.assign(B(a), { name: a[4] }));
  g.byId = {};
  for (const k of ["lamps", "slots", "switches", "mirrors", "hides", "pickups", "chargers"]) for (const o of lv[k] || []) g.byId[o.id] = o;
  for (const o of g.gates) g.byId[o.id] = o;
  for (const o of g.obs) g.byId[o.id] = o;
  buildNav(g);
  g.S = initState(g);
  g.snap = JSON.stringify(g.S);
  return g;
}

function initState(g) {
  const lv = g.lv, st = lv.start;
  const S = {
    t: 0, navVer: 0, result: null, caught: 0, beats: {}, flights: [], lures: [], bolts: [], shells: [], cp: null, trainOn: {}, creakT: -9, moth: 0, mothT: -9,
    pl: { x: st.x, y: st.y, face: st.face || 0, stam: P.stamMax, winded: false, cells: st.cells || 0, max: st.max || 2, stones: st.stones || 0, fuse: st.fuse ? 1 : 0,
          hide: null, hideSeen: false, off: !!st.off, offT: 0, startOff: !!st.off, useT: 0, useLock: false, focus: null, charge: 0, charging: false, lobbing: false, lobCh: 0,
          lastUse: null, lastUseT: -1, running: false, moving: false, everLit: !st.off, jar: st.jar ? 1 : 0, cover: false },
    crs: (lv.creatures || []).map(c => ({ x: c.x, y: c.y, face: c.face || 0, mode: c.mode || "patrol", wp: c.wp || 0, dir: 1, waitT: 0,
          target: c.target || null, lookT: 0, seeT: 0, lostT: 99, lastSeen: null, stunT: 0, hits: 0, hitT: -99, zoneT: 0,
          path: null, pathT: -9, pathKey: "", sleep: c.sleep || 0 })),
    lamps: {}, slots: {}, gates: {}, obs: {}, picks: {}, beams: {}, sw: {},
  };
  for (const l of lv.lamps || []) S.lamps[l.id] = { on: l.kind === "dead" ? false : l.on !== false && l.kind !== "socket", fuse: l.kind === "fuse" ? (l.on !== false) : false, until: -1 };
  for (const s of lv.slots || []) S.slots[s.id] = !!s.filled;
  for (const o of g.gates) S.gates[o.id] = !!o.open;
  for (const o of g.obs) S.obs[o.id] = { hp: o.hits, last: -99 };
  for (const p of lv.pickups || []) S.picks[p.id] = p.n || 1;
  for (const l of lv.lamps || []) if (l.kind === "beam") S.beams[l.id] = l.ti || 0;
  for (const s of lv.switches || []) S.sw[s.id] = 0;
  return S;
}

function snapshot(g) { g.snap = JSON.stringify(g.S); }
function restore(g) {
  const keep = { caught: g.S.caught, beats: g.S.beats, t: g.S.t }; g.S = JSON.parse(g.snap); Object.assign(g.S, keep); g.S.navVer++; g.navCache = {};
  // a checkpoint taken mid-chase would save the chaser next to the rest spot and catch again on every restore:
  // alerted creatures go back to their starting patrol (gone ones and ones shut in a sensor trap stay put)
  const fresh = initState(g).crs, AWARE = { chase: 1, search: 1, lured: 1, return: 1, stun: 1 };
  g.S.crs.forEach((c, i) => {
    if (!AWARE[c.mode]) return;
    const trapped = (g.lv.sensors || []).some(r => !g.S.gates[r.gate] && c.x > r.box[0] && c.x < r.box[2] && c.y > r.box[1] && c.y < r.box[3]);
    if (!trapped) g.S.crs[i] = fresh[i];
  });
}
function msg(g, text, kind, sec) { g.msgs.push({ text, kind: kind || "info", t: g.S.t, until: g.S.t + (sec || 3.5) }); }
function emit(g, type, data) {
  g.ev.push(Object.assign({ type, t: g.S.t }, data || {}));
  for (const b of g.lv.beats || []) if (b.on === type && !g.S.beats[b.text]) { g.S.beats[b.text] = 1; msg(g, b.text, "story", b.sec || 5); }
}

// lit state helpers
function lampOn(g, l) { const s = g.S.lamps[l.id]; if (l.kind === "fuse") return s.fuse; if (l.kind === "socket") return powered(g, "lamp:" + l.id); return s.on; }
function powered(g, key) {   // something a slot / switch feeds
  for (const s of g.lv.slots || []) if (g.S.slots[s.id] && (s.powers || []).includes(key)) return true;
  return false;
}
function gateOpen(g, o) {
  if (o.lamp) return lampOn(g, g.byId[o.lamp]) ? !o.inverse : !!o.inverse;
  if (o.power) return powered(g, "gate:" + o.id) ? !o.inverse : !!o.inverse;
  return g.S.gates[o.id];
}
function zones(g) {   // safe circles: creature never plans into them, cannot catch inside
  const out = [];
  for (const l of g.lv.lamps || []) {
    if (l.kind === "beam") { if (lampOn(g, l)) { const t = l.targets[g.S.beams[l.id]]; out.push({ x: t[0], y: t[1], r: l.r || 230, beam: l.id }); } continue; }
    if (l.decor) continue;
    if (lampOn(g, l)) out.push({ x: l.x, y: l.y, r: l.r || 240, id: l.id });
  }
  return out;
}
function inZone(g, x, y, pad) { for (const z of zones(g)) if (hyp(x - z.x, y - z.y) < z.r + (pad || 0)) return z; return null; }
function isOn(g, key) {   // for cables / view
  const [k, id] = key.split(":"); const S = g.S;
  if (k === "slot") return !!S.slots[id];
  if (k === "lamp") return lampOn(g, g.byId[id]);
  if (k === "gate") return gateOpen(g, g.byId[id]);
  if (k === "obs") return S.obs[id].hp > 0;
  if (k === "sw") return !!S.sw[id];
  return false;
}

// solids (body) and sight blockers
function solids(g) {
  const out = [], off = g.S.pl.off;
  for (const w of g.walls) if (!(w.kind === "phantom" && off) && !(w.kind === "shadow" && !off)) out.push(w);
  for (const o of g.gates) if (!gateOpen(g, o)) out.push(o);
  for (const o of g.obs) if (g.S.obs[o.id].hp > 0) out.push(o);
  for (const o of g.trains) if (g.S.trainOn[o.id]) out.push(o);
  return out;
}
function sightBlocked(g, ax, ay, bx, by) {
  for (const w of g.walls) if (SIGHT[w.kind] && !(w.kind === "phantom" && g.S.pl.off) && segBox(ax, ay, bx, by, w)) return true;
  for (const o of g.gates) if (o.see !== true && !gateOpen(g, o) && segBox(ax, ay, bx, by, o)) return true;
  for (const o of g.trains) if (g.S.trainOn[o.id] && segBox(ax, ay, bx, by, o)) return true;
  return false;
}

// ---------- navigation grid ----------
function buildNav(g) {
  const cs = 40, W = Math.ceil(g.lv.size[0] / cs), H = Math.ceil(g.lv.size[1] / cs);
  const base = new Uint8Array(W * H);
  const r = 30;
  for (const w of g.walls) if (w.kind !== "phantom" && w.kind !== "shadow") markBox(base, cs, W, H, w, r);
  for (let i = 0; i < W; i++) { base[i] = 1; base[(H - 1) * W + i] = 1; }
  for (let j = 0; j < H; j++) { base[j * W] = 1; base[j * W + W - 1] = 1; }
  g.nav = { cs, W, H, base, gs: new Float32Array(W * H), stamp: new Uint32Array(W * H), from: new Int32Array(W * H), closed: new Uint32Array(W * H), st: 0 };
}
function markBox(a, cs, W, H, b, r) {
  const i0 = Math.max(0, Math.floor((b.x0 - r) / cs)), i1 = Math.min(W - 1, Math.floor((b.x1 + r) / cs));
  const j0 = Math.max(0, Math.floor((b.y0 - r) / cs)), j1 = Math.min(H - 1, Math.floor((b.y1 + r) / cs));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const cx = (i + 0.5) * cs, cy = (j + 0.5) * cs;
    if (boxDist(cx, cy, b) < r) a[j * W + i] = 1;
  }
}
function markCircle(a, cs, W, H, x, y, r) {
  const i0 = Math.max(0, Math.floor((x - r) / cs)), i1 = Math.min(W - 1, Math.floor((x + r) / cs));
  const j0 = Math.max(0, Math.floor((y - r) / cs)), j1 = Math.min(H - 1, Math.floor((y + r) / cs));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (hyp((i + 0.5) * cs - x, (j + 0.5) * cs - y) < r) a[j * W + i] = 1;
}
function navGrid(g, who) {
  const key = who + ":" + g.S.navVer + ":" + (g.S.pl.off ? 1 : 0);
  if (g.navCache[who] && g.navCache[who].key === key) return g.navCache[who].a;
  const n = g.nav, a = n.base.slice();
  for (const w of g.walls) if (w.kind === "phantom" && !g.S.pl.off) markBox(a, n.cs, n.W, n.H, w, 30);
  for (const w of g.walls) if (w.kind === "shadow" && (who === "cr" || g.S.pl.off)) markBox(a, n.cs, n.W, n.H, w, 30);
  for (const o of g.gates) if (!gateOpen(g, o)) markBox(a, n.cs, n.W, n.H, o, 30);
  for (const o of g.obs) if (g.S.obs[o.id].hp > 0) markBox(a, n.cs, n.W, n.H, o, 30);
  for (const o of g.trains) if (g.S.trainOn[o.id]) markBox(a, n.cs, n.W, n.H, o, 30);
  if (who === "cr") for (const z of zones(g)) if (!z.jar) markCircle(a, n.cs, n.W, n.H, z.x, z.y, z.r + 25);
  g.navCache[who] = { key, a };
  return a;
}
function nearestFree(g, a, i, j, maxR) {
  const n = g.nav; if (i >= 0 && j >= 0 && i < n.W && j < n.H && !a[j * n.W + i]) return [i, j];
  for (let r = 1; r <= (maxR || 8); r++) {
    let best = null, bd = 1e9;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const x = i + di, y = j + dj; if (x < 0 || y < 0 || x >= n.W || y >= n.H || a[y * n.W + x]) continue;
      const dd = di * di + dj * dj; if (dd < bd) { bd = dd; best = [x, y]; }
    }
    if (best) return best;
  }
  return null;
}
function lineFree(g, a, x0, y0, x1, y1) {
  const n = g.nav, d = hyp(x1 - x0, y1 - y0), steps = Math.ceil(d / (n.cs * 0.4));
  for (let k = 1; k < steps; k++) {
    const x = x0 + (x1 - x0) * k / steps, y = y0 + (y1 - y0) * k / steps;
    const i = Math.floor(x / n.cs), j = Math.floor(y / n.cs);
    if (a[j * n.W + i]) return false;
  }
  return true;
}
function findPath(g, who, sx, sy, tx, ty) {   // list of points (excluding start) or null
  const n = g.nav, a = navGrid(g, who), cs = n.cs, W = n.W;
  const s = nearestFree(g, a, Math.floor(sx / cs), Math.floor(sy / cs), 6), t = nearestFree(g, a, Math.floor(tx / cs), Math.floor(ty / cs), 10);
  if (!s || !t) return null;
  const si = s[1] * W + s[0], ti = t[1] * W + t[0];
  const st = ++n.st;
  const open = [si]; n.stamp[si] = st; n.gs[si] = 0; n.from[si] = -1;
  const h = i => { const dx = Math.abs(i % W - t[0]), dy = Math.abs((i / W | 0) - t[1]); return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  const f = new Map(); f.set(si, h(si));
  let found = false, iter = 0;
  while (open.length && iter++ < 20000) {
    let bi = 0; for (let k = 1; k < open.length; k++) if (f.get(open[k]) < f.get(open[bi])) bi = k;
    const cur = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (cur === ti) { found = true; break; }
    n.closed[cur] = st;
    const ci = cur % W, cj = cur / W | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const x = ci + di, y = cj + dj; if (x < 0 || y < 0 || x >= W || y >= n.H) continue;
      const ni = y * W + x; if (a[ni] || n.closed[ni] === st) continue;
      if (di && dj && (a[cj * W + x] || a[y * W + ci])) continue;
      const ng = n.gs[cur] + (di && dj ? Math.SQRT2 : 1);
      if (n.stamp[ni] !== st || ng < n.gs[ni]) {
        if (n.stamp[ni] !== st) open.push(ni);
        n.stamp[ni] = st; n.gs[ni] = ng; n.from[ni] = cur; f.set(ni, ng + h(ni));
      }
    }
  }
  if (!found) return null;
  const cells = []; for (let i = ti; i !== -1; i = n.from[i]) cells.push(i);
  cells.reverse();
  const pts = cells.map(i => [(i % W + 0.5) * cs, ((i / W | 0) + 0.5) * cs]);
  if (!a[Math.floor(ty / cs) * W + Math.floor(tx / cs)]) pts[pts.length - 1] = [tx, ty];
  // string pulling
  const out = []; let cx = sx, cy = sy, k = 0;
  while (k < pts.length) {
    let far = k;
    for (let m = pts.length - 1; m > k; m--) if (lineFree(g, a, cx, cy, pts[m][0], pts[m][1])) { far = m; break; }
    out.push(pts[far]); cx = pts[far][0]; cy = pts[far][1]; k = far + 1;
  }
  return out;
}
function pathLen(x, y, pts) { let L = 0; for (const p of pts) { L += hyp(p[0] - x, p[1] - y); x = p[0]; y = p[1]; } return L; }

// ---------- interactables ----------
function interactables(g) {
  const S = g.S, L = g.lv, p = S.pl, out = [];
  for (const h of L.hides || []) out.push({ id: h.id, x: h.x, y: h.y, kind: "hide", sec: 0.2, ok: !p.jar, why: "빛 병을 들고는 못 숨음", label: p.hide === h.id ? "나오기" : "숨기 (" + (h.name || "숨는 곳") + ")" });
  if (p.hide) return out.filter(o => o.id === p.hide);
  for (const l of L.lamps || []) {
    const s = S.lamps[l.id];
    if (l.jar && s.on && l.kind !== "dead") out.push({ id: l.id, x: l.x, y: l.y, kind: "scoop", sec: 1.2, ok: !p.jar, label: "빛을 병에 담기 (이 등이 꺼짐)", why: "병이 이미 차 있음" });
    if (l.jar && !s.on) out.push({ id: l.id, x: l.x, y: l.y, kind: "pour", sec: 1.0, ok: !!p.jar, label: "병의 빛 쏟기 (계속 켜짐)", why: "병이 비어 있음" });
    if (l.kind === "dead" && !s.on && !l.jar) out.push({ id: l.id, x: l.x, y: l.y, kind: "plant", sec: 0.9, ok: p.cells >= 1, label: "내 빛 1칸 나눠 주기" + (l.dur ? ` (${l.dur}초)` : ""), why: "빛이 없음" });
    if (l.kind === "fuse" && s.fuse) out.push({ id: l.id, x: l.x, y: l.y, kind: "take", sec: 0.9, ok: !p.fuse, label: "퓨즈 뽑기 (이 등이 꺼짐)", why: "퓨즈를 이미 들고 있음" });
    if (l.kind === "fuse" && !s.fuse) out.push({ id: l.id, x: l.x, y: l.y, kind: "reinsert", sec: 0.6, ok: !!p.fuse, label: "퓨즈 다시 꽂기", why: "퓨즈가 없음" });
  }
  for (const s of L.slots || []) {
    if (s.splice) { if (!S.slots[s.id]) out.push({ id: s.id, x: s.x, y: s.y, kind: "splice", sec: s.sec || 3, ok: true, label: "끊긴 줄 잇기" + (s.name ? " — " + s.name : "") + ` (${s.sec || 3}초)` }); continue; }
    if (!S.slots[s.id]) out.push({ id: s.id, x: s.x, y: s.y, kind: "put", sec: 0.6, ok: !!p.fuse, label: "퓨즈 꽂기" + (s.name ? " — " + s.name : ""), why: "퓨즈가 없음" });
    else if (!s.fixed) out.push({ id: s.id, x: s.x, y: s.y, kind: "pull", sec: 0.6, ok: !p.fuse, label: "퓨즈 빼기" + (s.name ? " — " + s.name : ""), why: "퓨즈를 이미 들고 있음" });
  }
  for (const s of L.switches || []) out.push({ id: s.id, x: s.x, y: s.y, kind: "switch", sec: 0.35, ok: true, label: s.name || "스위치 당기기" });
  for (const m of L.mirrors || []) out.push({ id: m.id, x: m.x, y: m.y, kind: "mirror", sec: 0.5, ok: true, label: m.name || "거울 돌리기" });
  return out;
}
function findFocus(g) {
  const p = g.S.pl; let best = null, bd = 1e9;
  for (const o of interactables(g)) { const d = hyp(o.x - p.x, o.y - p.y); if (d < P.useR && d < bd) { bd = d; best = o; } }
  return best;
}
function act(g, o) {
  const S = g.S, p = S.pl;
  p.lastUse = o.id; p.lastUseT = S.t;
  switch (o.kind) {
    case "hide":
      if (p.hide) { p.hide = null; p.hideSeen = false; emit(g, "unhide", { id: o.id }); }
      else { p.hide = o.id; const h = g.byId[o.id]; p.x = h.x; p.y = h.y; p.hideSeen = S.crs.some(c => c.mode === "chase" && c.lostT < 0.3); emit(g, "hide", { id: o.id }); }
      break;
    case "plant": { const l = g.byId[o.id]; p.cells -= 1; S.lamps[l.id].on = true; S.lamps[l.id].until = l.dur ? S.t + l.dur : -1; S.navVer++; emit(g, "plant", { id: l.id }); break; }
    case "take": S.lamps[o.id].fuse = false; p.fuse = 1; S.navVer++; emit(g, "take", { id: o.id }); break;
    case "reinsert": S.lamps[o.id].fuse = true; p.fuse = 0; S.navVer++; emit(g, "reinsert", { id: o.id }); break;
    case "splice": S.slots[o.id] = true; S.navVer++; emit(g, "splice", { id: o.id }); break;
    case "scoop": S.lamps[o.id].on = false; p.jar = 1; S.navVer++; emit(g, "scoop", { id: o.id }); break;
    case "pour": S.lamps[o.id].on = true; S.lamps[o.id].until = -1; p.jar = 0; S.navVer++; emit(g, "pour", { id: o.id }); break;
    case "put": S.slots[o.id] = true; p.fuse = 0; S.navVer++; emit(g, "put", { id: o.id }); break;
    case "pull": S.slots[o.id] = false; p.fuse = 1; S.navVer++; emit(g, "pull", { id: o.id }); break;
    case "switch": { const s = g.byId[o.id]; S.sw[s.id] ^= 1; for (const id of s.toggles || []) S.gates[id] = !S.gates[id]; for (const id of s.lamps || []) S.lamps[id].on = !S.lamps[id].on; S.navVer++; emit(g, "switch", { id: s.id });
      for (const r of g.lv.sensors || []) if (!S.gates[r.gate]) emit(g, S.crs.some(c => c.x > r.box[0] && c.x < r.box[2] && c.y > r.box[1] && c.y < r.box[3]) ? "trapped" : "missed");
      break; }
    case "mirror": { const m = g.byId[o.id], l = g.byId[m.beam]; S.beams[l.id] = (S.beams[l.id] + 1) % l.targets.length; S.navVer++; emit(g, "mirror", { id: m.id, ti: S.beams[l.id] }); break; }
  }
}

// ---------- player ----------
// input: { mx, my (world move dir, any length), run, use (held), hit (held), aim:[x,y], throwAt:[x,y] (pressed), toggleOff (pressed) }
function stepPlayer(g, inp, dt) {
  const S = g.S, p = S.pl;
  // light toggle (gimmick "off": phantom walls and the creature are not there in reality)
  if (inp.toggleOff && g.lv.allowOff) {
    if (p.off) relight(g);
    else if (p.everLit && S.t - (p.relitT === undefined ? -99 : p.relitT) > P.offCool) { p.off = true; p.offT = 0; S.navVer++; emit(g, "off"); }
  }
  if (p.off && p.everLit) { p.offT += dt; if (p.offT >= g.C.offMax) { msg(g, "무서워서 불을 켜 버렸다. 몸이 굳는다.", "bad"); relight(g); p.freeze = 1.5; } }
  if (p.off && !S.result) for (const w of g.walls) if (w.kind === "shadow" && boxDist(p.x, p.y, w) < 1) { msg(g, "불이 꺼지자 그림자 다리가 사라졌다. 물에 빠졌다.", "bad"); emit(g, "fell"); caught(g); break; }
  if (p.freeze > 0) { p.freeze -= dt; inp = Object.assign({}, inp, { mx: 0, my: 0, use: false, hit: false, throwAt: null, shootAt: null }); }
  // umbrella over the head lamp: seen from half as far, slow, hands busy
  p.cover = !!(inp.cover && g.lv.allowCover && !p.off && !p.hide);
  if (p.cover) inp = Object.assign({}, inp, { run: false, hit: false, throwAt: null, lureAt: null, shootAt: null });   // 12-10: hooded the child can still use switches and fuse slots
  if (p.jar) inp = Object.assign({}, inp, { run: false });
  // stamina: running burns it; run dry and you are winded (no running) until it refills to stamRest
  const moveWish = hyp(inp.mx || 0, inp.my || 0) > 0.01 && !p.hide && !(p.freeze > 0);
  const tryRun = !!inp.run && moveWish && !p.winded && !p.charging && !p.lobbing;
  p.stam = clamp(p.stam + (tryRun ? -1 : moveWish ? P.stamWalk : P.stamIdle) * dt, 0, P.stamMax);
  if (p.stam <= 0 && !p.winded) { p.winded = true; if (!S.beats.winded) { S.beats.winded = 1; msg(g, "숨이 차서 더 못 뛴다.", "bad"); } }
  else if (p.winded && p.stam >= P.stamRest) p.winded = false;
  if (inp.run !== tryRun) inp = Object.assign({}, inp, { run: tryRun });
  // movement
  let mx = inp.mx || 0, my = inp.my || 0; const m = hyp(mx, my);
  p.moving = false; p.running = false;
  if (p.hide) { mx = my = 0; }
  else if (m > 0.01) {
    const sp = (inp.run ? P.run : P.walk) * (p.charging || p.lobbing ? 0.55 : 1) * (p.cover ? P.coverSpeed : 1);
    p.x += mx / m * sp * dt; p.y += my / m * sp * dt; p.face = Math.atan2(my, mx); p.moving = true; p.running = !!inp.run && !p.charging;
    for (let k = 0; k < 3; k++) for (const b of solids(g)) pushOut(p, P.rad, b);
    p.x = clamp(p.x, 30, g.lv.size[0] - 30); p.y = clamp(p.y, 30, g.lv.size[1] - 30);
  }
  // use (hold)
  const f = findFocus(g); p.focus = f ? f.id : null;
  if (!inp.use) { p.useLock = false; p.useT = 0; }
  else if (f && f.ok && !p.useLock) {
    const before = p.useT; p.useT += dt;
    if (f.kind === "splice" && Math.floor(p.useT) !== Math.floor(before)) {   // sparks while splicing are heard
      emit(g, "spark", { x: f.x, y: f.y });
      for (const c of S.crs) if ((c.mode === "patrol" || c.mode === "return") && hyp(c.x - f.x, c.y - f.y) < g.C.hearSpark) investigate(g, c, f.x, f.y);
    }
    if (p.useT >= f.sec) { act(g, f); p.useLock = true; p.useT = 0; }
  }
  // melee: hold to charge 1..3 cells
  if (inp.hit && !p.hide && !p.off) { if (!p.charging) { p.charging = true; p.charge = 0; } p.charge += dt; }
  else if (p.charging) { p.charging = false; melee(g, inp.aim); }
  // throw a stone (noise lure, no damage)
  if (inp.throwAt && p.stones > 0 && !p.hide && !p.off) {
    let [tx, ty] = inp.throwAt; const d = hyp(tx - p.x, ty - p.y);
    if (d > P.throwR) { tx = p.x + (tx - p.x) / d * P.throwR; ty = p.y + (ty - p.y) / d * P.throwR; }
    p.stones--; S.flights.push({ x0: p.x, y0: p.y, x1: tx, y1: ty, t0: S.t }); emit(g, "throw");
  }
  // firefly lure: costs one light cell, creatures that see it go and stare at it
  if (inp.lureAt && g.lv.allowLure && p.cells > 0 && !p.hide && !p.off) {
    let [tx, ty] = inp.lureAt; const d = hyp(tx - p.x, ty - p.y);
    if (d > P.lureR) { tx = p.x + (tx - p.x) / d * P.lureR; ty = p.y + (ty - p.y) / d * P.lureR; }
    p.cells--; S.lures.push({ x0: p.x, y0: p.y, x: tx, y: ty, t0: S.t, until: S.t + P.lureFlight + P.lureDur, landed: false }); emit(g, "lure");
  }
  // light bolt: one cell, flies straight and fast (see stepBolt)
  if (inp.shootAt && g.lv.allowShoot) fireBolt(g, inp.shootAt[0], inp.shootAt[1]);
  // charged lob: hold to gather 1..3 cells, release to arc a light shell over walls onto the aim point.
  // A tap (under lobTap s) is the plain straight bolt when the level also allows it.
  if (g.lv.allowLob) {
    if (inp.lob && p.cells > 0 && !p.hide && !p.off && !p.charging) { if (!p.lobbing) { p.lobbing = true; p.lobCh = 0; } p.lobCh += dt; }
    else if (p.lobbing) {
      p.lobbing = false;
      if (!p.hide && !p.off && inp.aim) {
        if (g.lv.allowShoot && p.lobCh < P.lobTap) fireBolt(g, inp.aim[0], inp.aim[1]);
        else lobShell(g, inp.aim);
      }
    }
  }
  // creaky floor: walking on it is heard
  if (p.moving && !p.off) for (const n of g.noisy) if (p.x > n.x0 && p.x < n.x1 && p.y > n.y0 && p.y < n.y1 && S.t - S.creakT > 0.8) {
    S.creakT = S.t; emit(g, "creak", { x: p.x, y: p.y });
    if (!trainMasks(g, p.x, p.y)) for (const c of S.crs) if ((c.mode === "patrol" || c.mode === "return" || c.mode === "lured") && hyp(c.x - p.x, c.y - p.y) < g.C.hearCreak) investigate(g, c, p.x, p.y);
    break;
  }
  // moths: a lit head lamp out in the open gathers a swarm that grows louder; a lit lamp takes them, darkness scatters them
  if (g.lv.moths) {
    const open = !p.off && !p.hide && !inZone(g, p.x, p.y);
    S.moth = open ? Math.min(1, S.moth + dt / P.mothFill) : Math.max(0, S.moth - dt / P.mothDrop);
    if (S.moth >= P.mothBuzz && S.t - S.mothT > 1) {
      S.mothT = S.t; emit(g, "moth", { x: p.x, y: p.y, k: S.moth });
      const R = P.mothHear * S.moth * (0.7 + 0.3 * g.d);
      for (const c of S.crs) if (!c.doll && (c.mode === "patrol" || c.mode === "return") && hyp(c.x - p.x, c.y - p.y) < R) { investigate(g, c, p.x, p.y); emit(g, "heard"); }
    }
  }
  // pickups
  for (const k of g.lv.pickups || []) {
    if (S.picks[k.id] > 0 && hyp(k.x - p.x, k.y - p.y) < P.pickR) {
      if (k.kind === "stone") { const take = Math.min(S.picks[k.id], (g.lv.maxStones || 3) - p.stones); if (take > 0) { p.stones += take; S.picks[k.id] -= take; emit(g, "stone"); msg(g, `자갈 ${take}개를 주웠다. (오른쪽 버튼 · G로 던지기)`); } }
      if (k.kind === "fuse" && !p.fuse) { p.fuse = 1; S.picks[k.id] = 0; emit(g, "fusepick"); msg(g, "퓨즈를 주웠다."); }
    }
  }
  // chargers refill light and act as checkpoints
  for (const c of g.lv.chargers || []) {
    if (hyp(c.x - p.x, c.y - p.y) < (c.r || 150)) {
      if (c.fill !== false && p.cells < p.max) { c._acc = (c._acc || 0) + dt * P.chargeRate; if (c._acc >= 1) { c._acc = 0; p.cells++; } }
      if (S.cp !== c.id && !p.off) { S.cp = c.id; snapshot(g); msg(g, "여기서 다시 시작할 수 있다.", "info", 2.5); emit(g, "checkpoint", { id: c.id }); }
    }
  }
  // lighting the head lamp at a lamp post when starting in the dark
  if (p.startOff && !p.everLit) {
    for (const l of g.lv.lamps || []) if (l.igniter && hyp(l.x - p.x, l.y - p.y) < 160) { p.everLit = true; p.off = false; S.navVer++; emit(g, "ignite"); snapshot(g); break; }
  }
  // beats by position
  for (const b of g.lv.beats || []) if (b.x !== undefined && !S.beats[b.text] && hyp(b.x - p.x, b.y - p.y) < (b.r || 200) && (!b.lit || !p.off)) { S.beats[b.text] = 1; msg(g, b.text, "story", b.sec || 5); }
  // goal
  const G = g.lv.goal;
  if (!S.result && hyp(G.x - p.x, G.y - p.y) < (G.r || 120) && !p.off) { S.result = "win"; emit(g, "win"); }
}
function fireBolt(g, tx, ty) {
  const S = g.S, p = S.pl;
  if (p.cells <= 0 || p.hide || p.off || p.charging || S.t - (p.shotT === undefined ? -9 : p.shotT) <= P.shootCool) return;
  const d = hyp(tx - p.x, ty - p.y) || 1;
  p.cells--; p.shotT = S.t; p.face = Math.atan2(ty - p.y, tx - p.x);
  S.bolts.push({ x: p.x + (tx - p.x) / d * 30, y: p.y + (ty - p.y) / d * 30, dx: (tx - p.x) / d, dy: (ty - p.y) / d, left: P.shootR, t0: S.t });
  emit(g, "shoot", { dir: p.face });
}
function lobCells(p) { return Math.min(p.cells, clamp(1 + Math.floor(p.lobCh / P.lobStep), 1, P.maxHit)); }
function lobTarget(p, aim) {
  let [tx, ty] = aim; const d = hyp(tx - p.x, ty - p.y);
  if (d > P.lobR) { tx = p.x + (tx - p.x) / d * P.lobR; ty = p.y + (ty - p.y) / d * P.lobR; }
  return [tx, ty];
}
// the shell arcs, but it is still stopped by what stops a bolt: the first solid thing under its track ends the flight
function lobBlock(g, x0, y0, x1, y1) {
  const S = g.S, boxes = [];
  for (const w of g.walls) if (SIGHT[w.kind] && !(w.kind === "phantom" && S.pl.off)) boxes.push(w);
  for (const o of g.gates) if (!gateOpen(g, o)) boxes.push(o);
  for (const o of g.obs) if (S.obs[o.id].hp > 0) boxes.push(o);
  for (const o of g.trains) if (S.trainOn[o.id]) boxes.push(o);
  const d = hyp(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / 18));
  for (let i = 1; i <= n; i++) {
    const u = i / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u;
    for (const o of boxes) if (x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1) return Math.max(0, (i - 1) / n - 12 / Math.max(d, 1));
  }
  return 1;
}
function L_lobBlockOk(g, p, x, y) { return lobBlock(g, p.x, p.y, x, y) >= 0.98; }
function lobShell(g, aim) {
  const S = g.S, p = S.pl, n = lobCells(p); if (n < 1) return;
  const [tx, ty] = lobTarget(p, aim), d = hyp(tx - p.x, ty - p.y);
  p.cells -= n; p.face = Math.atan2(ty - p.y, tx - p.x);
  S.shells.push({ x0: p.x, y0: p.y, x1: tx, y1: ty, t0: S.t, T: P.lobUp + d / P.lobSpd, n, h: 160 + d * 0.35, uEnd: lobBlock(g, p.x, p.y, tx, ty) });
  emit(g, "lob", { n, x: tx, y: ty });
}
// the shell bursts where it lands: everything in the circle (and not behind a wall from the centre) takes n cells of light
function shellLand(g, s) {
  const S = g.S, lv = g.lv, R = P.lobRad[s.n], x = s.x0 + (s.x1 - s.x0) * s.uEnd, y = s.y0 + (s.y1 - s.y0) * s.uEnd;
  emit(g, "lobland", { x, y, n: s.n, r: R });
  const hitIx = new Set();
  S.crs.forEach((c, i) => {
    const cd = lv.creatures[i];
    if (c.mode === "gone" || cd.doll || c.sleep > 0 || hyp(c.x - x, c.y - y) > R + P.cr.rad || sightBlocked(g, x, y, c.x, c.y)) return;
    if (S.t - c.hitT > P.comboSec) c.hits = 0;
    c.hits += s.n; c.hitT = S.t; hitIx.add(i);
    if (c.hits >= P.kill) { c.mode = "gone"; emit(g, "kill", { x: c.x, y: c.y }); msg(g, "괴물이 재가 되어 흩어졌다.", "info"); }
    else { c.mode = "stun"; c.stunT = P.lobStun * Math.min(1.2, Math.pow(g.d, -0.5)); emit(g, "stun", { x: c.x, y: c.y, shot: true }); }
  });
  // a lamp is hit at its pole (l._hx, l._hy, set by the 3D view where the drawn pole stands; else the lamp's point)
  for (const l of lv.lamps || []) if ((l.shoot || l.lob) && l.kind === "dead" && !S.lamps[l.id].on && hyp((l._hx ?? l.x) - x, (l._hy ?? l.y) - y) < R + 40 && !sightBlocked(g, x, y, l._hx ?? l.x, l._hy ?? l.y)) {
    S.lamps[l.id].on = true; S.lamps[l.id].until = S.t + (l.shotDur || 6); S.navVer++; emit(g, "shotlamp", { id: l.id, x: l.x, y: l.y });
  }
  for (const w of lv.switches || []) if ((w.shoot || w.lob) && hyp(w.x - x, w.y - y) < R + 30) act(g, { kind: "switch", id: w.id });
  for (const o of g.obs) {
    const st = S.obs[o.id]; if (st.hp <= 0 || boxDist(x, y, o) > R) continue;
    const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
    st.hp -= s.n; st.last = S.t;
    if (st.hp <= 0) { st.hp = 0; S.navVer++; emit(g, "break", { id: o.id, x: cx, y: cy }); } else emit(g, "crack", { id: o.id, x: cx, y: cy });
  }
  // a big burst is seen from far: creatures not caught in it come to look
  S.crs.forEach((c, i) => { if (!hitIx.has(i) && !lv.creatures[i].doll && (c.mode === "patrol" || c.mode === "return" || c.mode === "lured") && hyp(c.x - x, c.y - y) < P.lobFlash && !sightBlocked(g, c.x, c.y, x, y)) { investigate(g, c, x, y); emit(g, "heard"); } });
}
// a bolt stuns the first creature it meets (one cell of a melee combo), lights a "shoot" dead lamp for a while,
// flips a "shoot" switch; wherever it stops it bursts, and creatures near the burst come to look
function stepBolt(g, b, dt) {
  const S = g.S, lv = g.lv;
  let mv = Math.min(b.left, P.shootSpd * dt);
  const boxes = [];
  for (const w of g.walls) if (SIGHT[w.kind] && !(w.kind === "phantom" && S.pl.off)) boxes.push(w);
  for (const o of g.gates) if (!gateOpen(g, o)) boxes.push(o);
  for (const o of g.obs) if (S.obs[o.id].hp > 0) boxes.push(o);
  for (const o of g.trains) if (S.trainOn[o.id]) boxes.push(o);
  while (mv > 0) {
    const s = Math.min(18, mv); mv -= s; b.left -= s; b.x += b.dx * s; b.y += b.dy * s;
    for (let i = 0; i < S.crs.length; i++) {
      const c = S.crs[i], cd = lv.creatures[i];
      if (c.mode === "gone" || cd.doll || c.sleep > 0 || hyp(c.x - b.x, c.y - b.y) > P.shootRad) continue;
      if (S.t - c.hitT > P.comboSec) c.hits = 0;
      c.hits += 1; c.hitT = S.t;
      if (c.hits >= P.kill) { c.mode = "gone"; emit(g, "kill", { x: c.x, y: c.y }); msg(g, "괴물이 재가 되어 흩어졌다.", "info"); }
      else { c.mode = "stun"; c.stunT = P.shootStun * Math.min(1.2, Math.pow(g.d, -0.5)); emit(g, "stun", { x: c.x, y: c.y, shot: true }); }
      boltBurst(g, b, i); return true;
    }
    for (const l of lv.lamps || []) if (l.shoot && l.kind === "dead" && !S.lamps[l.id].on && hyp((l._hx ?? l.x) - b.x, (l._hy ?? l.y) - b.y) < 60) {   // hit at the pole
      S.lamps[l.id].on = true; S.lamps[l.id].until = S.t + (l.shotDur || 6); S.navVer++; emit(g, "shotlamp", { id: l.id, x: l.x, y: l.y }); boltBurst(g, b, -1); return true;
    }
    for (const w of lv.switches || []) if (w.shoot && hyp(w.x - b.x, w.y - b.y) < 55) { act(g, { kind: "switch", id: w.id }); boltBurst(g, b, -1); return true; }
    for (const o of boxes) if (b.x > o.x0 && b.x < o.x1 && b.y > o.y0 && b.y < o.y1) { b.x -= b.dx * 10; b.y -= b.dy * 10; boltBurst(g, b, -1); return true; }
    if (b.x < 0 || b.y < 0 || b.x > lv.size[0] || b.y > lv.size[1]) { boltBurst(g, b, -1); return true; }
  }
  if (b.left <= 0) { boltBurst(g, b, -1); return true; }
  return false;
}
function boltBurst(g, b, skip) {
  emit(g, "boltend", { x: b.x, y: b.y });
  g.S.crs.forEach((c, i) => { if (i !== skip && !g.lv.creatures[i].doll && (c.mode === "patrol" || c.mode === "return" || c.mode === "lured") && hyp(c.x - b.x, c.y - b.y) < P.shootFlash) { investigate(g, c, b.x, b.y); emit(g, "heard"); } });
}
function trainMasks(g, x, y) { for (const o of g.trains) if (g.S.trainOn[o.id] && boxDist(x, y, o) < (o.mask || 1400)) return true; return false; }
function relight(g) {
  const S = g.S, p = S.pl; p.off = false; p.offT = 0; p.relitT = S.t; S.navVer++;
  for (const w of g.walls) if (w.kind === "phantom" && boxDist(p.x, p.y, w) < P.rad) {   // pushed out of the phantom
    const a = navGrid(g, "pl"), n = g.nav, fr = nearestFree(g, a, Math.floor(p.x / n.cs), Math.floor(p.y / n.cs), 12);
    if (fr) { p.x = (fr[0] + 0.5) * n.cs; p.y = (fr[1] + 0.5) * n.cs; }
  }
  emit(g, "relight", { x: p.x, y: p.y });
  const pz = inZone(g, p.x, p.y);
  for (const c of S.crs) {
    if (c.mode === "gone" || c.mode === "chase") continue;
    const d = hyp(c.x - p.x, c.y - p.y);
    if (!pz && d < g.C.see && !sightBlocked(g, c.x, c.y, p.x, p.y)) { c.mode = "chase"; c.seeT = 1; c.lostT = 0; c.lastSeen = [p.x, p.y]; c.zoneT = 0; c.path = null; emit(g, "spotted"); }   // the flash gives you away
    else if (d < g.C.hearRelight && !g.lv.quietRelight) investigate(g, c, p.x, p.y);   // quietRelight: a plain switch, no loud flash
  }
}
function melee(g, aim) {
  const S = g.S, p = S.pl;
  const want = clamp(1 + Math.floor(p.charge / P.chargeStep), 1, P.maxHit), n = Math.min(want, p.cells);
  if (n < 1) { msg(g, "빛이 없어 칠 수 없다.", "info", 2); return; }
  const dir = aim ? Math.atan2(aim[1] - p.y, aim[0] - p.x) : p.face; p.face = dir;
  p.cells -= n; emit(g, "hit", { n, dir });
  let hitAny = false;
  for (const c of S.crs) {
    if (c.mode === "gone") continue;
    const d = hyp(c.x - p.x, c.y - p.y); if (d > P.hitR + 20 || Math.abs(angDiff(Math.atan2(c.y - p.y, c.x - p.x), dir)) > P.hitArc) continue;
    if (S.t - c.hitT > P.comboSec) c.hits = 0;
    c.hits += n; c.hitT = S.t; hitAny = true;
    if (c.hits >= P.kill) { c.mode = "gone"; emit(g, "kill", { x: c.x, y: c.y }); msg(g, "괴물이 재가 되어 흩어졌다.", "info"); }
    else { c.mode = "stun"; c.stunT = P.stun * Math.min(1.2, Math.pow(g.d, -0.5)); emit(g, "stun", { x: c.x, y: c.y }); }
  }
  for (const o of g.obs) {
    const s = S.obs[o.id]; if (s.hp <= 0) continue;
    const cx = (o.x0 + o.x1) / 2, cy = (o.y0 + o.y1) / 2;
    if (boxDist(p.x, p.y, o) > P.hitR || Math.abs(angDiff(Math.atan2(cy - p.y, cx - p.x), dir)) > P.hitArc + 0.3) continue;
    s.hp -= n; s.last = S.t; hitAny = true;
    if (g.lv.loudBreak) for (const c of S.crs) if ((c.mode === "patrol" || c.mode === "return") && hyp(c.x - cx, c.y - cy) < g.C.hearRun * 1.6) { investigate(g, c, cx, cy); emit(g, "heard"); }   // smashing is loud
    if (s.hp <= 0) { s.hp = 0; S.navVer++; emit(g, "break", { id: o.id, x: cx, y: cy }); }
    else emit(g, "crack", { id: o.id, x: cx, y: cy });
  }
  if (!hitAny) emit(g, "whiff");
}

// ---------- creature ----------
function dollLight(g) { const p = g.S.pl; return p.off ? 0 : P.dollLit + P.dollPerCell * p.cells; }
function beacons(g) {   // lit beacon lamps act as lures for as long as they stay lit
  if (!g.beaconObjs) g.beaconObjs = (g.lv.lamps || []).filter(l => l.beacon).map(l => ({ x: l.x, y: l.y, landed: true, until: 1e12, beacon: l.id }));
  return g.beaconObjs.filter(u => g.S.lamps[u.beacon].on);
}
function investigate(g, c, x, y) { c.mode = "search"; c.target = [x, y]; c.lookT = g.C.look; c.path = null; c.pathKey = ""; }
function canSee(g, c) {
  const p = g.S.pl, C = g.C;
  if (p.off && !(g.lv.darkReal && hyp(p.x - c.x, p.y - c.y) < C.near * 2)) return false;
  if (p.hide && !p.hideSeen) return false;
  if (c.ignoreT > 0 && inZone(g, p.x, p.y, 40)) return false;   // gave up on a child standing under a lamp
  const d = hyp(p.x - c.x, p.y - c.y);
  const range = C.see * (p.cells === 0 ? 0.8 : 1) * (inZone(g, p.x, p.y) ? 1.15 : 1) * (p.cover ? P.coverSee : 1) * (c.mode === "lured" ? 0.5 : 1) * (p.jar ? 1.35 : 1);
  if (d > range) return false;
  if (d > C.near && Math.abs(angDiff(Math.atan2(p.y - c.y, p.x - c.x), c.face)) > C.fov * Math.PI / 180) return false;
  return !sightBlocked(g, c.x, c.y, p.x, p.y);
}
function moveAlong(g, c, tx, ty, speed, dt, who) {
  const key = Math.round(tx / 40) + "," + Math.round(ty / 40) + ":" + g.S.navVer + (g.S.pl.off ? "o" : "");
  if (!c.path || c.pathKey !== key || g.S.t - c.pathT > 1.2) { c.path = findPath(g, who || "cr", c.x, c.y, tx, ty); c.pathKey = key; c.pathT = g.S.t; }
  if (!c.path) return "stuck";
  let step = speed * dt;
  while (step > 0 && c.path.length) {
    const [px, py] = c.path[0], d = hyp(px - c.x, py - c.y);
    if (d < 1) { c.path.shift(); continue; }
    c.face = Math.atan2(py - c.y, px - c.x);
    if (d <= step) { c.x = px; c.y = py; step -= d; c.path.shift(); }
    else { c.x += (px - c.x) / d * step; c.y += (py - c.y) / d * step; step = 0; }
  }
  return c.path.length ? "moving" : "arrived";
}
function stepCreature(g, c, cdef, dt) {
  const S = g.S, C = g.C, p = S.pl;
  if (c.mode === "gone") return;
  if (c.sleep > 0) { c.sleep -= dt; return; }
  if (c.ignoreT > 0) c.ignoreT -= dt;
  if (c.mode === "stun") { c.stunT -= dt; if (c.stunT <= 0) investigate(g, c, p.x, p.y); return; }
  if (cdef.doll) {   // doll: frozen inside any light (the child's own glow or a lit lamp), creeps closer in the dark
    const dd = hyp(p.x - c.x, p.y - c.y), lr = dollLight(g);
    const lit = (dd < lr && !sightBlocked(g, c.x, c.y, p.x, p.y)) || inZone(g, c.x, c.y);
    const was = c.mode;
    c.mode = lit ? "frozen" : dd < C.dollWake ? "creep" : "still";
    if (c.mode === "creep") {
      if (was !== "creep") emit(g, "creep");
      moveAlong(g, c, p.x, p.y, C.doll, dt); c.face = Math.atan2(p.y - c.y, p.x - c.x);
      if (dd < C.catchR && !inZone(g, p.x, p.y) && !(p.hide && !p.hideSeen)) caught(g);
    }
    return;
  }
  // a firefly lure pulls patrolling / searching creatures
  if (c.mode !== "chase" && c.mode !== "lured") for (const u of S.lures.concat(beacons(g))) if (u.landed && (u.beacon || u.t0 !== c.wokeFrom) && hyp(u.x - c.x, u.y - c.y) < (u.beacon ? C.lureSee : C.lureSee) && !sightBlocked(g, c.x, c.y, u.x, u.y)) { c.mode = "lured"; c.lure = u; c.lureEnd = u.beacon ? 1e9 : Math.min(u.until, S.t + P.lureDur * C.waitK); c.path = null; emit(g, "lured"); break; }
  const sees = canSee(g, c);
  if (sees) { c.seeT += dt; c.lastSeen = [p.x, p.y]; c.lostT = 0; } else { c.seeT = Math.max(0, c.seeT - dt * 0.5); c.lostT += dt; }
  const d = hyp(p.x - c.x, p.y - c.y);
  if (c.mode !== "chase" && sees && (c.seeT >= C.notice * (c.mode === "lured" ? 2 : 1) || d < C.near)) { c.mode = "chase"; c.zoneT = 0; c.path = null; emit(g, "spotted"); }
  if (c.mode === "chase") {
    const pz = inZone(g, p.x, p.y);
    if (pz) c.zoneT += dt; else c.zoneT = 0;
    if (c.lostT > C.lose || (p.off && !g.lv.darkReal) || c.zoneT > C.zoneGive) {
      if (pz) c.ignoreT = 5;
      if (c.lastSeen && !p.off && !pz) investigate(g, c, c.lastSeen[0], c.lastSeen[1]); else { c.mode = "return"; c.path = null; }
      emit(g, "lost");
    } else {
      const tgt = sees ? [p.x, p.y] : c.lastSeen;
      moveAlong(g, c, tgt[0], tgt[1], C.chase, dt);
      if (sees) c.face = Math.atan2(p.y - c.y, p.x - c.x);
      if (d < C.catchR && !pz && (!p.off || g.lv.darkReal) && !(p.hide && !p.hideSeen)) caught(g);
      return;
    }
  }
  if (c.mode === "lured") {
    const u = c.lure;
    // a lit head lamp that comes close breaks the stare; this creature ignores that lure from now on
    if (u && !u.beacon && !p.off && !p.hide && d < P.lureWake * (p.cover ? P.coverSee : 1) && !sightBlocked(g, c.x, c.y, p.x, p.y)) {
      c.wokeFrom = u.t0; c.lure = null; emit(g, "lurewoke", { x: c.x, y: c.y }); investigate(g, c, p.x, p.y); return;
    }
    if (!u || S.t > u.until || S.t > c.lureEnd || (u.beacon && !S.lamps[u.beacon].on)) { c.lure = null; investigate(g, c, c.x + Math.cos(c.face) * 120, c.y + Math.sin(c.face) * 120); return; }
    if (hyp(u.x - c.x, u.y - c.y) > 90) moveAlong(g, c, u.x, u.y, C.search, dt); else c.face = Math.atan2(u.y - c.y, u.x - c.x);
    return;
  }
  if (c.mode === "search") {
    if (c.lookT > 0 && moveAlong(g, c, c.target[0], c.target[1], C.search, dt) !== "moving") {
      if (c.lookBase === undefined) { c.lookBase = c.face; c.lookPh = g.rand() * 6; }
      c.lookT -= dt; c.face = c.lookBase + Math.sin(c.lookPh + (g.C.look - c.lookT) * 2.2) * 1.05;
      if (c.lookT <= 0) c.lookBase = undefined;
      if (c.lookT <= 0) { c.mode = "return"; c.path = null; }
    }
    return;
  }
  const path = cdef.path;
  if (c.mode === "return") {
    // back to the nearest patrol point
    let bi = c.wp, bd = 1e9; path.forEach((w, i) => { const dd = hyp(w[0] - c.x, w[1] - c.y); if (dd < bd) { bd = dd; bi = i; } });
    c.wp = bi; c.mode = "patrol"; c.waitT = 0;
  }
  if (c.mode === "patrol") {
    if (!path || path.length < 2) { if (path && path[0] && path[0][2] !== undefined) c.face = path[0][2] * Math.PI / 180; return; }
    if (c.waitT > 0) {
      c.waitT -= dt; const w = path[c.wp];
      if (w[2] !== undefined) c.face += angDiff(w[2] * Math.PI / 180, c.face) * Math.min(1, dt * 4);
      if (c.waitT <= 0) advanceWp(c, cdef);
      return;
    }
    const w = path[c.wp], r = moveAlong(g, c, w[0], w[1], C.patrol * (cdef.speed || 1), dt);
    if (r === "arrived" || hyp(w[0] - c.x, w[1] - c.y) < 12) { const [a, b] = cdef.wait || [0.6, 1.8]; c.waitT = (w[3] !== undefined ? w[3] * (0.8 + 0.4 * g.rand()) : a + (b - a) * g.rand()) * C.waitK; if (c.waitT <= 0) advanceWp(c, cdef); }
    else if (r === "stuck") { c.stuckT = (c.stuckT || 0) + dt; if (c.stuckT > 0.5) { c.stuckT = 0; advanceWp(c, cdef); } }
  }
}
function advanceWp(c, cdef) {
  const n = cdef.path.length;
  if (cdef.loop) c.wp = (c.wp + 1) % n;
  else { if (c.wp + c.dir >= n || c.wp + c.dir < 0) c.dir *= -1; c.wp += c.dir; }
  c.path = null;
}
function caught(g) {
  const S = g.S; S.caught++; emit(g, "caught");
  if (g.mode === "bot") { S.result = "caught"; return; }
  msg(g, "잡혔다. 빛을 빼앗기고 마지막 쉼터로 돌아간다.", "bad", 3);
  restore(g);
}

// ---------- world tick ----------
function step(g, inp, dt) {
  const S = g.S; if (S.result) return;
  S.t += dt;
  g.ev.length = 0;
  stepPlayer(g, inp || {}, dt);
  // timed lamps go out
  for (const l of g.lv.lamps || []) { const s = S.lamps[l.id]; if (s.until > 0 && S.t >= s.until) { s.on = false; s.until = -1; S.navVer++; emit(g, "lampout", { id: l.id }); } }
  // blinking street lamps: a safe zone that comes and goes on a fixed beat
  for (const l of g.lv.lamps || []) if (l.blink) {
    const [per, onDur, ph0] = l.blink, ph = ((S.t + (ph0 || 0)) % per + per) % per, on = ph < onDur, s = S.lamps[l.id];
    if (on !== s.on) { s.on = on; S.navVer++; emit(g, on ? "blinkon" : "blinkoff", { id: l.id }); }
  }
  // obstacles mend
  for (const o of g.obs) { const s = S.obs[o.id]; if (s.hp > 0 && s.hp < o.hits && S.t - s.last > P.mend) { s.hp = o.hits; emit(g, "mend", { id: o.id }); } }
  // trains: a timed wall that blocks body and sight and drowns out noise
  for (const o of g.trains) {
    const ph = ((S.t + (o.t0 || 0)) % o.period + o.period) % o.period, on = ph < o.dur;
    if (on !== !!S.trainOn[o.id]) {
      S.trainOn[o.id] = on; S.navVer++; emit(g, on ? "train" : "trainpass", { id: o.id });
      if (on) {
        const p = S.pl;
        if (p.x > o.x0 - P.rad && p.x < o.x1 + P.rad && p.y > o.y0 - P.rad && p.y < o.y1 + P.rad) { msg(g, "열차에 떠밀려 넘어졌다.", "bad"); pushOut(p, P.rad, o); p.freeze = 1.2; }
        for (const c of S.crs) pushOut(c, P.cr.rad, o);
      }
    }
  }
  // lures land / burn out
  for (const u of S.lures) if (!u.landed && S.t - u.t0 >= P.lureFlight) { u.landed = true; emit(g, "lureland", { x: u.x, y: u.y }); }
  for (let i = S.lures.length - 1; i >= 0; i--) if (S.t > S.lures[i].until) S.lures.splice(i, 1);
  // light bolts fly
  for (let i = S.bolts.length - 1; i >= 0; i--) if (stepBolt(g, S.bolts[i], dt)) S.bolts.splice(i, 1);
  // light shells land
  for (let i = S.shells.length - 1; i >= 0; i--) { const sh = S.shells[i]; if (S.t - sh.t0 >= sh.T * sh.uEnd) { S.shells.splice(i, 1); shellLand(g, sh); } }
  // stones land
  for (let i = S.flights.length - 1; i >= 0; i--) {
    const f = S.flights[i]; if (S.t - f.t0 < P.flight) continue;
    S.flights.splice(i, 1); emit(g, "land", { x: f.x1, y: f.y1 });
    for (const c of S.crs) if (c.mode !== "gone" && c.mode !== "chase" && c.mode !== "stun" && hyp(c.x - f.x1, c.y - f.y1) < g.C.hearStone) investigate(g, c, f.x1, f.y1);
  }
  // running is loud
  const p = S.pl;
  if (p.running && p.moving && (!p.off || g.lv.darkSteps) && !trainMasks(g, p.x, p.y)) for (const c of S.crs) if ((c.mode === "patrol" || c.mode === "return") && hyp(c.x - p.x, c.y - p.y) < g.C.hearRun) { investigate(g, c, p.x, p.y); emit(g, "heard"); }
  (g.lv.creatures || []).forEach((cd, i) => { if (!S.result) stepCreature(g, S.crs[i], cd, dt); });
  if (g.mode === "bot" && S.t > (g.lv.timeLimit || 240)) S.result = "timeout";
}

// ---------- bot ----------
// plan step forms:
//   ["go", x, y, {run}]       walk there (A*)
//   ["until", fn, maxSec]     wait for a condition on g (human reaction delay added)
//   ["use", id]               walk to an interactable and hold E until it acts
//   ["hit", n, x, y]          hold-charge n cells and swing toward (x, y)
//   ["throw", x, y]           throw a stone
//   ["off"] / ["on"]          toggle the head lamp (level "dark")
//   ["wait", sec]
function Bot(g, plan, seed, skill) {
  skill = Object.assign({ react: [0.2, 0.7], impatient: 0.12, giveUp: [1, 4], flee: true }, skill || {});
  const R = rng(seed || 7);
  const st = { i: 0, t0: 0, sub: 0, ok: 0, path: null, pathKey: "", fleeing: null, giveUp: -1, log: [] };
  const ri = (a, b) => a + (b - a) * R();
  const wob = ri(0.05, 0.4), wph = ri(0, 6.28);
  function goInput(x, y, run) {
    const p = g.S.pl, key = Math.round(x) + "," + Math.round(y) + ":" + g.S.navVer + (p.off ? "o" : "");
    if (!st.path || st.pathKey !== key) { st.path = findPath(g, "pl", p.x, p.y, x, y); st.pathKey = key; }
    if (!st.path) return null;
    while (st.path.length && hyp(st.path[0][0] - p.x, st.path[0][1] - p.y) < 22) st.path.shift();
    const q = st.path[0] || [x, y];
    const quiet = p.off || g.S.crs.every(c => c.mode === "gone" || hyp(c.x - p.x, c.y - p.y) > g.C.hearRun + 120);
    const w = wob * Math.sin(g.S.t * 1.7 + wph), cw = Math.cos(w), sw = Math.sin(w), dx = q[0] - p.x, dy = q[1] - p.y;   // people do not walk dead straight
    return { mx: dx * cw - dy * sw, my: dx * sw + dy * cw, run: !!run && quiet };
  }
  function next() { st.i++; st.sub = 0; st.t0 = g.S.t; st.path = null; st.giveUp = -1; st.ok = 0; }
  const fn = function (dt) { const r = inner(dt) || {}; if (st.cover) { r.cover = true; r.run = false; } return r; };
  const inner = function (dt) {
    const S = g.S, p = S.pl, t = S.t;
    if (st.i >= plan.length) { const G = g.lv.goal; return goInput(G.x, G.y) || {}; }
    // flee to the nearest safe zone when chased
    if (skill.flee && !p.off && !p.hide && !(plan[st.i] && plan[st.i][0] === "strike")) {
      const chaser = S.crs.find(c => c.mode === "chase" && hyp(c.x - p.x, c.y - p.y) < 1000);
      if (chaser && !inZone(g, p.x, p.y, -40) && !st.fleeing) {
        let best = null, bl = 1100;
        for (const z of zones(g)) { const pth = findPath(g, "pl", p.x, p.y, z.x, z.y); if (pth) { const L = pathLen(p.x, p.y, pth); if (L < bl) { bl = L; best = z; } } }
        if (best) { st.fleeing = best; st.path = null; st.log.push(`${t.toFixed(1)} 도망 → 안전지대`); }
      }
      if (st.fleeing) {
        const z = st.fleeing;
        if (hyp(z.x - p.x, z.y - p.y) > z.r * 0.5) return Object.assign(goInput(z.x, z.y, true) || {}, {});
        const calm = S.crs.every(c => c.mode === "gone" || c.mode === "frozen" || c.mode === "still" || (c.mode !== "chase" && (hyp(c.x - p.x, c.y - p.y) > 550 || !canSee(g, c))));
        if (calm) {   // back to the last wait in the plan: the window has to be waited for again
          st.fleeing = null; st.sub = 0; st.t0 = t; st.path = null; st.giveUp = -1;
          for (let j = st.i; j >= 0; j--) { const kk = plan[j][0]; if (kk === "until") { st.i = j; break; } if (j !== st.i && kk !== "go" && kk !== "wait") break; }
        }
        return {};
      }
    }
    const s = plan[st.i], k = s[0];
    if (k === "go") {
      const p2 = hyp(s[1] - p.x, s[2] - p.y);
      if (p2 < 35) { next(); return {}; }
      const r = goInput(s[1], s[2], s[3] && s[3].run); if (!r) { st.log.push(`길 없음 → (${s[1]},${s[2]})`); next(); return {}; }
      return r;
    }
    if (k === "wait") { if (t - st.t0 >= s[1]) next(); return {}; }
    if (k === "until") {
      // {cycle:true}: while waiting, switch the light off when moths gather and back on before fear wins
      const cyc = !(s[3] && s[3].cycle) ? {} : (!p.off && g.S.moth > 0.4 && g.S.t - (p.relitT === undefined ? -99 : p.relitT) > P.offCool) || (p.off && p.offT > g.C.offMax - 0.6) ? { toggleOff: true } : {};
      if (st.giveUp < 0) st.giveUp = R() < skill.impatient ? t + ri(skill.giveUp[0], skill.giveUp[1]) : 1e9;
      if (st.sub === 0) {
        if (s[1](g) || t - st.t0 > (s[2] || 60)) { st.sub = 1; st.ok = t + ri(skill.react[0], skill.react[1]); }
        else if (t > st.giveUp) { st.log.push(`${t.toFixed(1)} 못 참고 출발`); next(); }
        return cyc;
      }
      if (t >= st.ok) next();
      return {};
    }
    if (k === "use") {
      const o = interactables(g).find(q => q.id === s[1]);
      if (!o) { next(); return {}; }
      if (p.lastUse === s[1] && p.lastUseT >= st.t0) { next(); return {}; }
      const fo = findFocus(g);
      if ((hyp(o.x - p.x, o.y - p.y) > P.useR - 30 || (fo && fo.id !== s[1] && hyp(o.x - p.x, o.y - p.y) > 20)) && p.hide !== s[1]) return goInput(o.x, o.y) || {};
      if (t - st.t0 > 15) { st.log.push(`쓰기 실패 ${s[1]}`); next(); return {}; }
      { const per = Math.ceil(((o.sec || 1) + 0.4) * 30); return { use: st.sub++ % per !== per - 1 }; }
    }
    if (k === "hit") {
      const need = (s[1] - 1) * P.chargeStep + 0.08;
      if (st.sub === 0) { st.sub = 1; st.t0 = t; }
      if (st.sub === 1) { if (t - st.t0 < need) return { hit: true, aim: [s[2], s[3]] }; st.sub = 2; st.t0 = t; return { hit: false, aim: [s[2], s[3]] }; }
      if (t - st.t0 > 0.15) next();
      return {};
    }
    if (k === "strike") {   // walk up to a creature while charging, swing when in reach
      const c = S.crs[s[2] || 0], d = hyp(c.x - p.x, c.y - p.y), need = (s[1] - 1) * P.chargeStep + 0.08;
      if (c.mode === "gone") { next(); return {}; }
      if (st.sub === 0) { st.sub = 1; st.ch = 0; }
      if (st.sub === 1) {
        const charging = d < 650; if (charging) st.ch += dt;
        if (d <= P.hitR - 35 && st.ch >= need) { st.sub = 2; st.t0 = t; return { hit: false, aim: [c.x, c.y] }; }
        const mv = d > P.hitR - 45 ? (goInput(c.x, c.y) || {}) : {};
        return Object.assign(mv, { hit: charging, aim: [c.x, c.y] });
      }
      if (t - st.t0 > 0.15) next();
      return {};
    }
    if (k === "throw") { next(); return { throwAt: [s[1] + ri(-60, 60), s[2] + ri(-60, 60)] }; }
    if (k === "off") {   // a person hesitates a moment after the lights go out
      if (st.sub === 0) { st.sub = 1; st.ok = t + ri(0.1, 0.6); return p.off ? {} : { toggleOff: true }; }
      if (t >= st.ok) next();
      return {};
    }
    if (k === "on") { next(); return p.off ? { toggleOff: true } : {}; }
    if (k === "shoot") { next(); return { shootAt: [s[1] + ri(-40, 40), s[2] + ri(-40, 40)] }; }
    if (k === "shootc") {   // shoot at creature s[1], leading it a little; waits (up to s[2] s) until it is in range and in sight
      const c = S.crs[s[1]], d = hyp(c.x - p.x, c.y - p.y);
      if (c.mode === "gone") { next(); return {}; }
      if (d > P.shootR - 80 || sightBlocked(g, p.x, p.y, c.x, c.y)) { if (t - st.t0 > (s[2] || 8)) next(); return {}; }
      const lead = c.mode === "stun" ? 0 : (c.mode === "chase" ? 390 : 180) * d / P.shootSpd;
      next(); return { shootAt: [c.x + Math.cos(c.face) * lead + ri(-25, 25), c.y + Math.sin(c.face) * lead + ri(-25, 25)] };
    }
    if (k === "lob") {   // ["lob", n, x, y]: hold n cells' worth, release toward (x, y) with some aim error
      const need = (s[1] - 1) * P.lobStep + P.lobTap + 0.05, d = hyp(s[2] - p.x, s[3] - p.y);
      if (st.sub === 0) { st.sub = 1; st.t0 = t; st.err = [ri(-1, 1) * (30 + d * 0.05), ri(-1, 1) * (30 + d * 0.05)]; }
      const a = [s[2] + st.err[0], s[3] + st.err[1]];
      if (st.sub === 1) { if (t - st.t0 < need) return { lob: true, aim: a }; st.sub = 2; st.t0 = t; return { lob: false, aim: a }; }
      if (t - st.t0 > 0.15) next();
      return {};
    }
    if (k === "lobc") {   // ["lobc", n, i, maxWait]: charge n, then lob at creature i where it will be when the shell lands
      const c = S.crs[s[2]], need = (s[1] - 1) * P.lobStep + P.lobTap + 0.05;
      if (c.mode === "gone") { next(); return {}; }
      if (st.sub === 0) { st.sub = 1; st.t0 = t; }
      const d = hyp(c.x - p.x, c.y - p.y), T = P.lobUp + Math.min(d, P.lobR) / P.lobSpd;
      const sp = c.mode === "stun" || c.waitT > 0 ? 0 : c.mode === "chase" ? P.cr.chase : c.mode === "patrol" ? P.cr.patrol : P.cr.search;
      const a = [c.x + Math.cos(c.face) * sp * T + ri(-1, 1) * (25 + d * 0.04), c.y + Math.sin(c.face) * sp * T + ri(-1, 1) * (25 + d * 0.04)];
      if (st.sub === 1) {
        if (t - st.t0 < need || d > P.lobR - 60) { if (t - st.t0 > (s[3] || 8)) { st.sub = 2; st.t0 = t; return { lob: false, aim: a }; } return { lob: true, aim: a }; }
        st.sub = 2; st.t0 = t; return { lob: false, aim: a };
      }
      if (t - st.t0 > 0.15) next();
      return {};
    }
    if (k === "lobm") {   // ["lobm", n, [i, j], maxWait]: charge n and hold until creatures i and j will both be inside the burst
      const need = (s[1] - 1) * P.lobStep + P.lobTap + 0.05, R = P.lobRad[s[1]];
      if (st.sub === 0) { st.sub = 1; st.t0 = t; }
      const pr = s[2].map(ix => { const c = S.crs[ix]; if (c.mode === "gone") return null; const d = hyp(c.x - p.x, c.y - p.y), T = P.lobUp + Math.min(d, P.lobR) / P.lobSpd;
        const sp = c.mode === "stun" || c.waitT > 0 ? 0 : c.mode === "chase" ? P.cr.chase : c.mode === "patrol" ? P.cr.patrol : P.cr.search;
        return [c.x + Math.cos(c.face) * sp * T, c.y + Math.sin(c.face) * sp * T]; }).filter(Boolean);
      if (!pr.length) { next(); return {}; }
      const mx = pr.reduce((a, q) => a + q[0], 0) / pr.length, my = pr.reduce((a, q) => a + q[1], 0) / pr.length;
      // opt.from: charge where you stand, step out to this spot to shoot; opt.when: extra condition (e.g. a lamp is on)
      const o = s[4] || {}, fp = o.from ? { x: o.from[0], y: o.from[1] } : p, dm = hyp(mx - fp.x, my - fp.y);
      if (!st.err) st.err = [ri(-1, 1), ri(-1, 1)];
      const a = [mx + st.err[0] * (25 + dm * 0.04), my + st.err[1] * (25 + dm * 0.04)];
      if (st.sub === 1) {
        const tight = pr.every(q => hyp(q[0] - mx, q[1] - my) < R * 0.7), ok = tight && dm < P.lobR - 60 && L_lobBlockOk(g, fp, mx, my) && (!o.when || o.when(g));
        // a person sees the moment, then lets go a little late, aiming where they judged it
        if (t - st.t0 >= need && (ok || t - st.t0 > (s[3] || 10))) { st.sub = 4; st.okT = t + ri(skill.react[0] * 0.75, skill.react[1] * 0.85); st.aim = a; }
        return { lob: true, aim: a };
      }
      if (st.sub === 4) {
        if (t < st.okT) return { lob: true, aim: st.aim };
        st.sub = o.from ? 3 : 2; st.t0 = t; if (!o.from) { st.err = null; return { lob: false, aim: st.aim }; }
      }
      if (st.sub === 3) {   // stepping out, still holding
        if (hyp(fp.x - p.x, fp.y - p.y) > 30 && t - st.t0 < 2) return Object.assign(goInput(fp.x, fp.y) || {}, { lob: true, aim: st.aim });
        st.sub = 2; st.t0 = t; st.err = null; return { lob: false, aim: st.aim };
      }
      if (t - st.t0 > 0.15) next();
      return {};
    }
    if (k === "lure") { next(); return { lureAt: [s[1] + ri(-50, 50), s[2] + ri(-50, 50)] }; }
    if (k === "cover") { st.cover = !!s[1]; next(); return {}; }
    next(); return {};
  };
  fn.st = st;
  fn.st = st; return fn;
}

// run one bot game headless
function runBot(lv, d, seed, planIx, skill) {
  const g = create(lv, { d, seed, mode: "bot" });
  const plan = lv.plans[planIx].steps;
  const bot = Bot(g, plan, seed * 7 + 3, skill);
  const dt = 1 / 30;
  while (!g.S.result) step(g, bot(dt), dt);
  return { result: g.S.result, t: g.S.t, cells: g.S.pl.cells };
}

const API = { lobCells, lobTarget, lobBlock, dollLight, trainMasks, P, create, step, Bot, runBot, interactables, findFocus, zones, inZone, lampOn, gateOpen, isOn, canSee, findPath, snapshot, restore, hyp, angDiff, clamp, rng };
if (typeof module !== "undefined") module.exports = API; else root.Lab = API;
})(this);
