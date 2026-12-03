// 38 (story map 10) 철길 건널목 · 굴다리 갈림 — two ways over the railway embankment: light the crossing
// (warning lamp and the lamps beyond it by throwing light, then wait for the train), or put the hood on and slip
// through the underpass past the shadows standing in its wall recesses. Both end on the upper road, where one shadow
// walks back and forth near the stairs up to the village hall.
// Layout follows map 10 of "애쉬라이트 맵 평면도 · 근접 공격판" (metres x 30 = cm).
(function () {
const S = 30, m = v => Math.round(v * S);
const R = (x, y, w, h, k) => [m(x), m(y), m(x + w), m(y + h)].concat(k ? [k] : []);
const dead = (id, x, y, r, name) => ({ id, x: m(x), y: m(y), kind: "dead", shoot: true, shotDur: 150, r, name });
LAB_LEVEL(WIDEN({
  id: "s10cross", n: 38, title: "본편 10 · 건널목과 굴다리",
  place: "마을 공영주차장, 철길 둑 아래 길, 경고등이 꺼진 건널목, 그림자가 서 있는 굴다리, 둑 너머 길.",
  gimmick: "빛 던지기 또는 후드 (방법 고르기)", gimmickWhat: "건널목은 꺼진 경고등을 빛 던지기로 켜고, 열차가 지나가고 건너편 길의 그림자가 서쪽 끝에 서 있을 때 건너서, 둑 너머 등을 켜고 그 밑으로 간다. 굴다리(계단 바로 옆)는 벽 틈의 그림자가 지켜봐서 후드를 쓰고 반대쪽 벽에 붙어 지나간다. 어느 쪽이든 둑 너머 길의 그림자가 계단 쪽을 오간다.",
  startNote: "빛 3칸 · 후드 · 둑 아래 길 대문 틈에 그림자 하나, 굴다리 벽 틈에 하나, 건널목 건널목 건너편 길에 하나(출구 앞을 오간다), 둑 너머 길에 하나 · 열차 14초마다",
  feel: "밝게 건널지, 숨어서 지날지",
  size: [m(200), m(100)],
  start: { x: m(18), y: m(86), cells: 3, max: 3, face: 0 },
  allowShoot: true, allowCover: true,
  walls: [
    R(0, 0, 137, 14), R(143, 0, 57, 14), R(0, 14, 95, 8), R(0, 40, 40, 8), R(152, 40, 48, 8),
    R(0, 22, 104, 18), R(112, 22, 32, 18), R(152, 22, 8, 7), R(152, 33, 8, 7), R(160, 22, 40, 18),
    R(0, 48, 10, 52), R(10, 48, 30, 4), R(52, 48, 30, 4), R(10, 92, 72, 8), R(82, 48, 4, 52), R(86, 54, 4, 46), R(90, 48, 110, 52), R(10, 52, 10, 8),
    R(26, 55, 2, 4.6), R(34, 55, 2, 4.6), R(55, 55, 2, 4.6), R(63, 55, 2, 4.6), R(26, 78, 2, 4.6), R(34, 78, 2, 4.6), R(55, 78, 2, 4.6), R(63, 78, 2, 4.6),
  ],
  trains: [{ id: "t1", box: [m(104), m(29), m(112), m(33)], period: 14, dur: 5, t0: 3, name: "선로 (열차가 14초마다 지남)" }],
  lamps: [
    { id: "g", x: m(14), y: m(88), kind: "fixed", r: 170, name: "소녀의 등" },
    { id: "u0", x: m(148), y: m(45), kind: "fixed", r: 50, name: "굴다리 입구 등" }, { id: "u1", x: m(150), y: m(20), kind: "fixed", r: 50, name: "굴다리 출구 등" },
    Object.assign(dead("w", 108, 44, 180, "건널목 경고등"), { shotDur: 40 }), dead("a1", 108, 18, 180, "둑 너머 등"), Object.assign(dead("a2", 125, 18, 210, "둑 너머 등"), { shotDur: 18 }),
  ],
  chargers: [{ id: "c0", x: m(16), y: m(86), r: 160 }],
  creatures: [
    { x: m(155), y: m(31), face: 3.14, path: [[m(155), m(31), 180]] },
    { x: m(88), y: m(52.8), face: -1.57, path: [[m(88), m(52.8), 270, 3], [m(88), m(52.9), 90, 3]] },
    { x: m(170), y: m(18), face: 0, path: [[m(145), m(18), 180, 1.5], [m(184), m(18), 0, 1.5]], speed: 1.15 },
    { x: m(100), y: m(17), face: 1.57, path: [[m(100), m(17), 90, 2.5], [m(117), m(17), 90, 2.5]] },
  ],
  goal: { x: m(140), y: m(3), r: 120, name: "마을회관 계단 (→ 11)" },
  intro: [
    "마을 공영주차장. 소녀가 제 등 밑에 서 있다. 카메라는 차 사이 어둠에 있다.",
    "철길 둑을 넘어야 한다. 건널목은 경고등이 꺼져 있고, 굴다리 안에는 무언가가 서 있다.",
  ],
  beats: [
    { on: "shotlamp", text: "경고등에 불이 들어왔다. 건널목이 보인다." },
    { on: "train", text: "열차가 지나간다. 지나가고 나서 건너자." },
    { on: "cover", text: "후드를 썼다. 굴다리 안 그림자가 아직 모른다." },
    { x: m(140), y: m(20), r: 260, text: "계단 앞을 하나가 오간다." },
  ],
  ending: ["마을회관으로 오르는 계단. 위가 이상하게 밝다."],
  tips: [[m(108), m(47), "건널목 경고등"], [m(148), m(48), "굴다리 → 계단"], [m(140), m(11), "계단"]],
  timeLimit: 260,
  plans: [
    { name: "빛: 경고등 밑에서 열차와 건너편 그림자를 기다렸다 건너 둑 너머 등 밑으로", steps: [
      ["go", m(46), m(50)], ["go", m(80), m(43)], ["until", g => { const c = g.S.crs[1]; return c.wp === 1 && c.waitT > 0.2 * g.C.waitK; }, 20], ["go", m(96), m(43)], ["shoot", m(108), m(44)], ["go", m(108), m(42)],
      ["until", g => { const c = g.S.crs[3]; return !g.S.trainOn.t1 && trainGap(g) > 3 && c.wp === 0 && c.mode === "patrol" && c.x < g.lv.X(m(112)); }, 40], ["go", m(110), m(21)], ["shoot", m(125), m(18)], ["go", m(125), m(18)],
      ...stairs(),
    ] },
    { name: "후드: 굴다리 서쪽 벽에 붙어 지나고, 출구 등 밑에서 둑 너머 길 그림자가 멀어지면 계단으로", steps: [
      ["go", m(46), m(50)], ["go", m(80), m(43)], ["until", g => { const c = g.S.crs[1]; return c.wp === 1 && c.waitT > 0.2 * g.C.waitK; }, 20], ["cover", 1], ["go", m(96), m(43)], ["go", m(128), m(43)], ["go", m(145.5), m(44)], ["go", m(145.5), m(38)], ["go", m(145.5), m(23)], ["go", m(149), m(20)],
      ["until", g => { const c = g.S.crs[2]; return c.wp === 1 && c.x > g.lv.X(m(160)); }, 40], ["go", m(141), m(15)], ["go", m(140), m(3)],
    ] },
    { name: "후드 없이 굴다리로", bad: true, steps: [
      ["go", m(46), m(50)], ["go", m(148), m(44)], ["go", m(148), m(20)], ["go", m(140), m(3)],
    ] },
  ],
}));
function trainGap(g) { const o = g.lv.trains[0], ph = ((g.S.t + o.t0) % o.period + o.period) % o.period; return o.period - ph; }
function stairs() {
  return [
    ["until", g => { const c = g.S.crs[2]; return c.wp === 1 && c.x > g.lv.X(m(152)); }, 30], ["go", m(140), m(15)], ["go", m(140), m(3)],
  ];
}
})();
