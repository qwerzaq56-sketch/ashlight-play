// 36 (story map 8) 빨랫줄 골목 · 놀이 마당 · 공사장 작업등 — hood past the shadows standing in doorways of the
// washing-line alley (or wait until they face the wall), a fuse from alley B behind a patrolling shadow powers the gate
// to the building site, and on the site walkway one pair of work-lamp fuses is moved forward lamp by lamp.
// Layout follows map 8 of "애쉬라이트 맵 평면도 · 근접 공격판" (metres x 30 = cm), with the alley widened to 10 m.
(function () {
const S = 30, m = v => Math.round(v * S);
const R = (x, y, w, h, k) => [m(x), m(y), m(x + w), m(y + h)].concat(k ? [k] : []);
const P = (x, y) => [m(x), m(y)];
const niche = (x, ph) => ({ x: m(x), y: m(52.7), face: 1.57, path: [[m(x), m(52.7), 90, 4], [m(x), m(52.8), 270, 3]], wait: [0, 0], ph });
LAB_LEVEL(WIDEN({
  id: "s8wash", n: 36, title: "본편 8 · 빨랫줄 골목",
  place: "빨래가 걸린 좁은 골목, 빌라 사이 놀이 마당, 가림막 친 공사장 보행로. 대문 틈마다 그림자가 서 있다.",
  gimmick: "후드 · 퓨즈 옮겨 꽂기", gimmickWhat: "후드(C)를 쓰면 빛이 새지 않아 가까이 와야 들킨다. 대신 느려지고 뛸 수 없다. 골목 B 끝의 퓨즈를 놀이 마당 배전함에 꽂으면 공사장 문이 열린다. 공사장 작업등은 퓨즈 두 개뿐이라 뒤 등에서 뽑아 앞 등에 꽂으며 나아간다.",
  startNote: "빛 1칸 · 후드 · 대문 틈 그림자 셋, 골목 B에 하나, 공사장에 하나",
  feel: "숨어서 지나가기 — 빛을 가리는 법",
  size: [m(240), m(90)],
  start: { x: m(1.5), y: m(63), cells: 1, max: 1, face: 0 },
  allowCover: true,
  walls: [
    R(0, 0, 100, 52), R(0, 52, 26, 6), R(30, 52, 20, 6), R(54, 52, 18, 6), R(76, 52, 24, 6),
    R(100, 0, 8, 46), R(108, 0, 6, 10), R(114, 0, 114, 22), R(114, 22, 2, 7), R(120, 22, 4, 24), R(124, 22, 104, 30), R(114, 31, 6, 15), R(228, 0, 12, 10), R(234, 10, 6, 42), R(234, 52, 6, 8),
    R(0, 70, 100, 20), R(100, 64, 24, 26), R(124, 58, 16, 32), R(140, 60, 78, 30), R(222, 60, 18, 30), R(218, 73, 4, 17),
  ],
  gates: [{ id: "site", box: [m(124), m(52), m(125.5), m(58)], power: "s1", name: "공사장 가림막 문", h: 260, shutter: true }],   // 12-10 n: the same roll-up shutter as the first one (34 dark)
  lamps: [
    { id: "l0", x: m(1.5), y: m(63), kind: "fixed", r: 130, name: "골목 입구 등" },
    { id: "yd", x: m(104), y: m(55), kind: "fixed", r: 150, name: "마당 외등" },
    { id: "nk", x: m(118), y: m(25), kind: "fixed", r: 120, name: "골목 B 쪽문 등" },
    { id: "big", x: m(112), y: m(55), kind: "socket", r: 120, decor: true, name: "큰 가로등 (꺼져 있음)" },
    { id: "w1", x: m(158), y: m(56), kind: "fuse", r: 165, name: "작업등 1" },
    { id: "w2", x: m(168), y: m(56), kind: "fuse", r: 165, name: "작업등 2" },
    { id: "w3", x: m(178), y: m(56), kind: "fuse", on: false, r: 165, name: "작업등 3" },
    { id: "w4", x: m(188), y: m(56), kind: "fuse", on: false, r: 165, name: "작업등 4" },
    { id: "w5", x: m(198), y: m(56), kind: "fuse", on: false, r: 165, name: "작업등 5" },
    { id: "w6", x: m(208), y: m(56), kind: "fuse", on: false, r: 165, name: "작업등 6" },
  ],
  slots: [{ id: "s1", x: m(103), y: m(49), powers: ["gate:site"], name: "마당 배전함", fixed: true }],
  cables: [{ pts: [P(103, 49), P(124, 49), P(124, 55)], on: "slot:s1", col: 0xffa040 }],
  pickups: [{ id: "fz", x: m(111), y: m(12), kind: "fuse" }],
  chargers: [{ id: "cp0", x: m(1.5), y: m(63), r: 140, fill: false }, { id: "cp1", x: m(104), y: m(55), r: 140, fill: false }, { id: "cp2", x: m(150), y: m(56), r: 150, fill: false }],
  creatures: [
    niche(28), niche(52), niche(74),
    { x: m(111), y: m(39), face: 1.57, path: [[m(111), m(39), 90, 6], [m(111), m(20), 270, 3.6]] },
    { x: m(220), y: m(70), face: 1.57, path: [[m(220), m(71), 90, 5], [m(220), m(56), 180, 2.2]] },
  ],
  goal: { x: m(231), y: m(46), r: 120, name: "공사장 계단 (→ 9)" },
  intro: [
    "빨래가 줄줄이 걸린 골목. 대문 틈마다 무언가가 서 있다.",
    "불빛이 새면 들킬 것 같다. 후드를 쓰면 가릴 수 있을까.",
  ],
  beats: [
    { on: "cover", text: "후드를 썼다. 빛이 새지 않는다. 대신 걸음이 느려진다." },
    { x: m(104), y: m(52), r: 200, text: "놀이 마당. 공사장 문이 닫혀 있다. 배전함이 비었다." },
    { on: "fusepick", text: "퓨즈다. 마당 배전함에 꽂으면 공사장 문이 열릴 것 같다." },
    { on: "put", text: "공사장 문이 열렸다." },
    { x: m(150), y: m(56), r: 200, text: "작업등이 둘만 켜져 있다. 퓨즈를 뽑아 앞 등에 꽂으면 앞이 켜지고 뒤가 꺼진다." },
  ],
  ending: ["공사장 계단 아래. 위로 오르면 학교 쪽이다."],
  tips: [[m(28), m(51), "대문 틈 그림자"], [m(118), m(21), "쪽문 (켜진 등)"], [m(111), m(9), "퓨즈"], [m(103), m(46), "배전함 → 공사장 문"], [m(163), m(52), "작업등 퓨즈 뽑아 앞으로"]],
  timeLimit: 300,
  plans: [
    { name: "후드 쓰고 골목 아래쪽으로, 골목 B는 쪽문에 숨었다가", steps: [
      ["cover", 1], ["go", m(14), m(68.6)], ["go", m(96), m(68.6)], ["cover", 0], ["go", m(101.5), m(52)],
      ...alleyB(),
      ...site(),
    ] },
    { name: "후드 없이, 틈 그림자가 벽을 볼 때마다 하나씩", steps: [
      ["go", m(19), m(67)],
      ["until", g => turned(g, 0), 20], ["go", m(43), m(67)],
      ["until", g => turned(g, 1), 20], ["go", m(63), m(67)],
      ["until", g => turned(g, 2), 20], ["go", m(84), m(67)], ["go", m(96), m(67)], ["go", m(101.5), m(52)],
      ...alleyB(),
      ...site(),
    ] },
    { name: "후드 없이 골목을 곧장", bad: true, steps: [
      ["go", m(96), m(63)], ["go", m(101.5), m(52)], ...alleyB(), ...site(),
    ] },
  ],
}));
function turned(g, i) { const c = g.S.crs[i]; return c.wp === 1 && c.waitT > 0.25 * g.C.waitK; }
function alleyB() {
  return [
    // follow the alley-B shadow in while it walks up, hide by the lit side door, fetch the fuse while it stands at the bottom facing the yard
    ["until", g => { const c = g.S.crs[3]; return c.wp === 1 && c.y < g.lv.Y(m(35)); }, 30], ["go", m(111), m(45)], ["go", m(111), m(30)], ["go", m(117), m(30)], ["go", m(118), m(24.5)],
    ["until", g => { const c = g.S.crs[3]; return c.wp === 0 && c.waitT > 0.2; }, 30], ["go", m(117), m(30)], ["go", m(111), m(30)], ["go", m(111), m(13)], ["go", m(111), m(30)], ["go", m(117), m(30)], ["go", m(118), m(24.5)],
    ["until", g => { const c = g.S.crs[3]; return c.wp === 1 && c.y < g.lv.Y(m(26)); }, 30], ["go", m(117), m(30)], ["go", m(111), m(30)], ["go", m(111), m(45)], ["go", m(103), m(50)], ["use", "s1"],
    ["until", g => { const c = g.S.crs[3]; return c.wp === 1 && c.y < g.lv.Y(m(33)); }, 30],
  ];
}
function site() {
  const away = g => { const c = g.S.crs[4]; return c.wp === 0 && c.waitT > 0.3 * g.C.waitK; };
  return [
    ["go", m(132), m(55)], ["go", m(158), m(55)], ["use", "w1"], ["go", m(178), m(55)], ["use", "w3"],
    ["go", m(168), m(55)], ["use", "w2"], ["go", m(188), m(55)], ["use", "w4"],
    ["go", m(178), m(55)], ["use", "w3"], ["until", away, 25], ["go", m(198), m(55)], ["use", "w5"],
    ["go", m(188), m(55)], ["use", "w4"], ["until", away, 25], ["go", m(208), m(55)], ["use", "w6"],
    ["until", away, 25], ["go", m(231), m(55)], ["go", m(231), m(46)],
  ];
}
})();
