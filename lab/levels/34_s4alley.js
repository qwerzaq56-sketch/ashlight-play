// 34 (story map 4) 언덕 위 주택가 골목 — fuse into a box lights the security lamps that open the dark alley,
// the shutter of the piloti car park opens from the box beside it; a shadow waits behind a parked car (hide under the two lamps), a second fuse for the big lamp at the top of the stairs.
// Layout follows the "애쉬라이트 맵 평면도 · 근접 공격판" map 4 (metres x 30 = cm).
// WIDEN (story levels 34..38 and the story walk maps): the plans are metres x 30 cm, which drew alleys ~1.8 m wide in 3D.
// Only passage cross-sections (the gap between two walls that face each other) are widened, by up to x1.6 and at most
// +6 m, so the lengths and walking times stay as planned. Positions are remapped per axis (piecewise linear);
// lv.X / lv.Y map an old coordinate to the new one (for checks written against plan coordinates).
// Lamp and charger radii are scaled by the local widening (the larger of the two axes at the lamp).
(function (root) {
  const K = 1.6, ADD = 180, MAXW = 480;
  function axis(rects, size) {   // rect = [a0, a1, b0, b1]: a on this axis, b on the other
    const pass = [];
    for (const A of rects) {
      let best = null;
      for (const B of rects) if (B !== A && B[0] >= A[1] - 1 && Math.min(A[3], B[3]) - Math.max(A[2], B[2]) > 1 && (!best || B[0] < best[0])) best = B;
      if (best) { const w = best[0] - A[1]; if (w > 1 && w <= MAXW) pass.push([A[1], best[0], Math.min(K, (w + ADD) / w)]); }
    }
    const br = [...new Set([0, size].concat(...pass.map(p => [p[0], p[1]])))].filter(v => v >= 0 && v <= size).sort((a, b) => a - b);
    const seg = []; let acc = 0;
    for (let i = 0; i < br.length - 1; i++) { const a = br[i], b = br[i + 1]; let k = 1; for (const p of pass) if (p[0] <= a && p[1] >= b) k = Math.max(k, p[2]); seg.push([a, b, acc, k]); acc += (b - a) * k; }
    return v => { for (const [a, b, s, k] of seg) if (v <= b) return Math.round(s + (v - a) * (v < a ? 1 : k)); return Math.round(acc + v - size); };
  }
  // Level editor (story/tools/leveleditor.html): story/level_edits.js sets LEVEL_EDITS[id] = { walls, lamps, ... } in plan
  // coordinates (before WIDEN, metres x 30); each field listed there replaces the one written below. The editor sets
  // LEVEL_RAW / LEVEL_RAW0 to read the plan layouts back (with and without the edits).
  const planCopy = lv => JSON.parse(JSON.stringify(Object.assign({}, lv, { plans: undefined })));
  root.WIDEN = function (lv, keepR) {   // keepR: lamp / charger radii stay as written (the story walk maps)
    if (root.LEVEL_RAW0 && lv.id) root.LEVEL_RAW0[lv.id] = planCopy(lv);
    const E = root.LEVEL_EDITS && lv.id && root.LEVEL_EDITS[lv.id];
    if (E) for (const k of Object.keys(E)) lv[k] = JSON.parse(JSON.stringify(E[k]));
    if (root.LEVEL_RAW && lv.id) root.LEVEL_RAW[lv.id] = planCopy(lv);
    const W = lv.size[0], H = lv.size[1], ws = lv.walls || [], far = 1e9;
    const X = axis(ws.map(w => [w[0], w[2], w[1], w[3]]).concat([[-1, 0, -far, far], [W, W + 1, -far, far]]), W);
    const Y = axis(ws.map(w => [w[1], w[3], w[0], w[2]]).concat([[-1, 0, -far, far], [H, H + 1, -far, far]]), H);
    const seen = new Set(), once = o => !seen.has(o) && seen.add(o);
    const pt = o => { if (o && typeof o.x === "number" && typeof o.y === "number" && once(o)) { o.x = X(o.x); o.y = Y(o.y); } };
    const xy = a => { if (Array.isArray(a) && typeof a[0] === "number" && typeof a[1] === "number" && once(a)) { a[0] = X(a[0]); a[1] = Y(a[1]); } };
    const box = b => { if (b && once(b)) { b[0] = X(b[0]); b[1] = Y(b[1]); b[2] = X(b[2]); b[3] = Y(b[3]); } };
    // lamp (and charger) radii grow with the passage they stand in, so a lamp still lights the same share of the wider road
    const slope = (f, v) => (f(v + 15) - f(v - 15)) / 30;
    if (!keepR) for (const k of ["lamps", "chargers"]) for (const o of lv[k] || []) if (o && typeof o.r === "number" && typeof o.x === "number") o.r = Math.round(o.r * Math.max(1, slope(X, o.x), slope(Y, o.y)));
    ws.forEach(box); lv.size = [X(W), Y(H)]; pt(lv.start); pt(lv.goal);
    // parked cars ([.., "wall", 145, "car", side]): after the remap they get a real car's footprint (410 x 165 cm) along their long axis,
    // centred across, or kept flush with the wall they touch (side -1: the far edge stays, +1: the near edge stays)
    lv.walls = ws.map(w => {
      if (w[6] !== "car") return w;
      const alongX = w[2] - w[0] >= w[3] - w[1], c0 = alongX ? (w[0] + w[2]) / 2 : (w[1] + w[3]) / 2, s = w[7] || 0;
      const a = [Math.round(c0 - 205), Math.round(c0 + 205)], lo = alongX ? w[1] : w[0], hi = alongX ? w[3] : w[2], mid = (lo + hi) / 2;
      const b = s < 0 ? [hi - 165, hi] : s > 0 ? [lo, lo + 165] : [Math.round(mid - 82), Math.round(mid + 83)];
      return (alongX ? [a[0], b[0], a[1], b[1]] : [b[0], a[0], b[1], a[1]]).concat(["wall", 145, "car"]);
    });
    for (const [k, v] of Object.entries(lv)) if (Array.isArray(v) && k !== "walls" && k !== "plans") for (const o of v) { if (o && !Array.isArray(o)) { pt(o); if (o.box) box(o.box); (o.path || []).forEach(xy); (o.pts || []).forEach(xy); } else xy(o); }
    for (const pl of lv.plans || []) for (const s of pl.steps) if ((s[0] === "go" || s[0] === "shoot") && once(s)) { s[1] = X(s[1]); s[2] = Y(s[2]); }
    lv.X = X; lv.Y = Y;
    return lv;
  };
})(typeof window !== "undefined" ? window : global);
(function () {
const S = 30, m = v => Math.round(v * S);
const R = (x, y, w, h, k) => [m(x), m(y), m(x + w), m(y + h)].concat(k ? [k] : []);
const P = (x, y) => [m(x), m(y)];
LAB_LEVEL(WIDEN({
  id: "s4alley", n: 34, title: "본편 4 · 언덕 위 골목",
  place: "언덕 위 주택가. 퓨즈가 떨어진 갈래 골목, 셔터 내린 필로티 주차장 앞 작은 마당, 꼭대기로 오르는 계단 골목. 집마다 불이 꺼져 있다.",
  gimmick: "퓨즈 · 셔터 · 가로등 밑 피하기 · 큰 가로등", gimmickWhat: "갈래 골목에서 주운 퓨즈를 셔터 옆 배전함에 꽂으면 주차장 셔터가 올라간다. 필로티 주차장 차 뒤의 그림자는 셔터 쪽과 길 쪽을 번갈아 본다. 가로등 밑으로 피해 등에서 등으로 건넌다. 계단 위 퓨즈를 배전함에 꽂으면 계단 등과 큰 가로등이 켜진다.",
  startNote: "빛 1칸 · 퓨즈 없음 · 필로티 차 뒤에 그림자 하나, 계단 꼭대기에 하나 (본편에서는 이 맵에서 곰인형을 얻음)",
  feel: "처음 겪는 낯섦 — 불이 켜져야 길이 보인다",
  size: [m(220), m(100)],
  start: { x: m(3), y: m(89), cells: 1, max: 2, face: 0 },
  walls: [
    R(0, 12, 150, 28), R(150, 12, 10, 8), R(168, 12, 52, 8), R(0, 40, 14, 43), R(19, 40, 25, 10), R(19, 50, 25, 33), R(44, 40, 5, 43), R(49, 40, 35, 32), R(49, 72, 21, 11),
    R(84, 40, 62, 16), R(0, 92, 160, 8), R(176, 20, 44, 80), R(150, 26, 10, 16), R(150, 48, 2, 18), R(146, 72, 14, 14),
    R(0, 0, 220, 4), R(0, 4, 90, 8), R(176, 4, 44, 8), R(160, 92, 16, 8), R(152, 48, 8, 18), R(146, 56, 6, 16), R(146, 40, 4, 16),
    R(168, 26, 8, 16), R(168, 48, 8, 18), R(168, 72, 8, 14),
    // piloti columns and real cars parked nose-in under the villa (the first shadow waits behind one)
    ...[90, 102, 114, 126, 138].flatMap(x => [R(x - 0.5, 61.5, 1, 1)]),
    ...[96, 108, 120, 132].map(x => R(x - 1, 57, 2, 6, "wall").concat([145, "car", 1])),
  ],
  gates: [{ id: "dark", box: [m(84), m(72), m(85.5), m(92)], power: "s1", name: "주차장 셔터", h: 280, shutter: true }],
  lamps: [
    { id: "z1", x: m(112), y: m(88), kind: "fixed", r: 200, name: "주차장 가로등" },
    { id: "z2", x: m(138), y: m(88), kind: "fixed", r: 200, name: "주차장 가로등" },
    { id: "u1", x: m(162), y: m(45), kind: "socket", r: 260, name: "계단 등" },
    { id: "u2", x: m(162), y: m(23), kind: "socket", r: 260, name: "계단 등" },
    { id: "big", x: m(150), y: m(7), kind: "socket", r: 400, name: "큰 가로등" },
  ],
  slots: [
    { id: "s1", x: m(82), y: m(72.6), powers: ["gate:dark"], name: "셔터 배전함", fixed: true },
    { id: "s2", x: m(155), y: m(69), powers: ["lamp:u1", "lamp:u2", "lamp:big"], name: "계단 배전함", fixed: true },
  ],
  cables: [
    { pts: [P(82, 72.6), P(84.6, 72.6)], on: "slot:s1", col: 0xffd060 },
    { pts: [P(155, 69), P(162, 69), P(162, 23), P(150, 7)], on: "slot:s2", col: 0xffd060 },
  ],
  pickups: [{ id: "fz1", x: m(16.5), y: m(53), kind: "fuse" }, { id: "fz2", x: m(174), y: m(45), kind: "fuse" }],
  chargers: [{ id: "cp0", x: m(3), y: m(89), r: 150, fill: false }, { id: "cpS", x: m(79), y: m(88), r: 120, fill: false }, { id: "cp1", x: m(164), y: m(89), r: 160, fill: false }],
  creatures: [
    { x: m(102), y: m(72), face: 2.4, path: [[m(102), m(72), 135, 3.5], [m(102.1), m(72), 15, 3]] },
    { x: m(172), y: m(23), face: 3.14, path: [[m(172), m(23), 180, 3], [m(172.1), m(23), 270, 2.5]] },
  ],
  goal: { x: m(93), y: m(7), r: 130, name: "꼭대기 길 (→ 5)" },
  intro: [
    "불을 켜고 처음 들어선 언덕 위 골목. 집집마다 불이 꺼져 있다.",
    "골목 끝 주차장은 셔터가 내려져 있고, 그 옆 배전함은 퓨즈 자리가 비어 있다.",
  ],
  beats: [
    { on: "fusepick", text: "퓨즈다. 배전함에 꽂으면 될 것 같다." },
    { on: "put", text: "배전함이 웅 울리더니 셔터가 올라간다." },
    { x: m(90), y: m(88), r: 220, text: "주차된 차 뒤에 무언가 서 있다. 저 앞 가로등 불빛까지만 가면 된다." },
    { x: m(164), y: m(80), r: 200, text: "계단 위가 깜깜하다. 꼭대기에도 하나 서 있다." },
  ],
  ending: ["큰 가로등 밑 꼭대기 길에 섰다. 아래 골목이 한눈에 보인다.", "뭔가 평소랑 다른 것 같다."],
  tips: [[m(16.5), m(58), "퓨즈"], [m(78), m(79), "배전함 → 셔터"], [m(112), m(84), "가로등 밑은 안전"], [m(155), m(66), "배전함 → 계단 등 · 큰 가로등"]],
  timeLimit: 260,
  plans: [
    { name: "그림자가 길 쪽을 볼 때 등으로, 셔터 쪽을 볼 때 다음 등으로", steps: [
      ["go", m(16.5), m(86)], ["go", m(16.5), m(54)], ["go", m(16.5), m(88)], ["go", m(76), m(88)], ["go", m(80), m(76)], ["use", "s1"], ["go", m(80), m(88)],
      ["until", g => { const c = g.S.crs[0]; return c.mode === "patrol" && c.wp === 1 && c.waitT < 2 * g.C.waitK; }, 30], ["go", m(112), m(89), { run: true }],
      ["until", g => { const c = g.S.crs[0]; return c.mode === "patrol" && c.wp === 0 && c.waitT < 2.5 * g.C.waitK; }, 30], ["go", m(138), m(89), { run: true }], ["go", m(164), m(89)],
      ["go", m(164), m(45)], ["go", m(173), m(45)], ["go", m(164), m(48)], ["go", m(164), m(69)], ["use", "s2"],
      ["go", m(164), m(30)], ["go", m(164), m(9)], ["go", m(93), m(7)],
    ] },
    { name: "그림자가 셔터 쪽을 볼 때 두 등을 한 번에 지나고, 꼭대기는 고개 돌릴 때", steps: [
      ["go", m(16.5), m(86)], ["go", m(16.5), m(54)], ["go", m(16.5), m(88)], ["go", m(76), m(88)], ["go", m(80), m(76)], ["use", "s1"], ["go", m(80), m(88)],
      ["until", g => { const c = g.S.crs[0]; return c.mode === "patrol" && c.wp === 0 && c.waitT < 1.5 * g.C.waitK; }, 30], ["go", m(80), m(91)],
      ["until", g => { const c = g.S.crs[0]; return c.mode === "patrol" && c.wp === 1 && c.waitT < 2.6 * g.C.waitK; }, 30],
      ["go", m(138), m(90), { run: true }], ["go", m(164), m(89)],
      ["go", m(164), m(34)],
      ["until", g => { const c = g.S.crs[1]; return c.wp === 1 && c.waitT > 1.2 * g.C.waitK; }, 30],
      ["go", m(164), m(9), { run: true }], ["go", m(93), m(7)],
    ] },
    { name: "기다리지 않고 곧장", bad: true, steps: [
      ["go", m(16.5), m(86)], ["go", m(16.5), m(54)], ["go", m(16.5), m(88)], ["go", m(76), m(88)], ["go", m(80), m(76)], ["use", "s1"],
      ["go", m(150), m(89)], ["go", m(164), m(89)], ["go", m(164), m(9)], ["go", m(93), m(7)],
    ] },
  ],
}));
})();
