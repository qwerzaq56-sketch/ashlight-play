// 37 (story map 9) 담장길 · 개천 · 시장 앞 큰길 — the light throw: a bolt lights a dead street lamp far ahead
// (a lit lamp is a safe stepping stone), or stuns the first shadow it meets for a moment. Each throw costs one cell;
// cells refill under the lamps that were already lit. Keep the throws away from the shadows: a burst makes the
// ones near it come and look.
// Layout follows map 9 of "애쉬라이트 맵 평면도 · 근접 공격판" (metres x 30 = cm).
(function () {
const S = 30, m = v => Math.round(v * S);
const R = (x, y, w, h, k) => [m(x), m(y), m(x + w), m(y + h)].concat(k ? [k] : []);
const dead = (id, x, y, r, name) => ({ id, x: m(x), y: m(y), kind: "dead", shoot: true, shotDur: 150, r, name });
LAB_LEVEL(WIDEN({
  id: "s9stone", n: 37, title: "본편 9 · 빛 던지기",
  place: "초등학교 담장길, 어두운 운동장, 개천과 징검다리, 셔터 내린 전통시장 앞 큰길.",
  gimmick: "빛 던지기", gimmickWhat: "빛 던지기(우클릭)는 꺼진 가로등을 멀리서 켜거나, 맞은 그림자를 잠깐 멈춘다. 한 번에 빛 1칸. 켜진 가로등 밑에서는 빛이 다시 찬다. 터지는 빛 가까이에 있던 그림자는 무슨 일인지 보러 온다.",
  startNote: "빛 3칸 · 운동장에 그림자 둘(담장 너머로 본다), 둑길에 하나, 큰길 옆 골목 틈에 하나",
  feel: "불만 있으면 어디든 갈 수 있다",
  size: [m(260), m(100)],
  start: { x: m(2), y: m(74), cells: 3, max: 3, face: 0 },
  allowShoot: true,
  walls: [
    R(0, 0, 100, 26), R(88, 26, 2, 44), R(0, 68, 28, 2, "fence"), R(32, 68, 26, 2, "fence"), R(62, 68, 26, 2, "fence"),
    R(0, 78, 260, 22), R(90, 38, 58, 16, "water"), R(152, 38, 28, 16, "water"),
    R(100, 14, 76, 16), R(182, 14, 20, 16), R(208, 14, 52, 16), R(202, 24, 6, 6), R(180, 30, 80, 48),
  ],
  lamps: [
    { id: "g0", x: m(7), y: m(74), kind: "fixed", r: 150, name: "소녀의 등" },
    dead("d1", 21, 74, 150, "담장길 등"), dead("d2", 35, 74, 150, "담장길 등"), dead("d3", 49, 74, 150, "담장길 등"), dead("d4", 63, 74, 150, "담장길 등"), dead("d5", 77, 74, 150, "담장길 등"),
    { id: "h0", x: m(100), y: m(74), kind: "fixed", r: 150, name: "둔치 등" },
    dead("wv", 150, 60, 180, "물가 등"),
    dead("k0", 115, 34, 200, "둑길 등"), dead("k1", 150, 34, 200, "둑길 등"), dead("k2", 172, 34, 200, "둑길 등"),
    dead("r2", 190, 7, 390, "큰 가로등"), dead("r3", 215, 7, 390, "큰 가로등"), dead("r4", 240, 7, 390, "큰 가로등"),
  ],
  chargers: [
    { id: "c0", x: m(4), y: m(74), r: 150 }, { id: "c1", x: m(100), y: m(74), r: 150 },
    { id: "c2", x: m(150), y: m(62), r: 150 }, { id: "c3", x: m(179), y: m(9), r: 150 },
  ],
  creatures: [
    { x: m(20), y: m(64), face: 0, path: [[m(16), m(64), 0, 1.5], [m(44), m(64), 180, 1.5]] },
    { x: m(60), y: m(64), face: 0, path: [[m(50), m(64), 0, 1.5], [m(84), m(64), 180, 1.5]] },
    { x: m(110), y: m(34), face: 0, path: [[m(96), m(34), 0, 2], [m(124), m(34), 180, 2]] },
    { x: m(205), y: m(22), face: -1.57, path: [[m(205), m(22), 270, 3], [m(205.1), m(22), 0, 3.2]] },
  ],
  goal: { x: m(257), y: m(7), r: 130, name: "큰길 끝 (→ 10)" },
  intro: [
    "학교 담장길. 가로등이 하나만 켜져 있다. 그 밑에 소녀가 서 있다.",
    "담장 너머 운동장은 깜깜하다. 무언가가 담장을 따라 오간다.",
  ],
  beats: [
    { on: "shotlamp", text: "던진 빛이 꺼진 가로등에 닿자 불이 들어왔다." },
    { on: "stun", text: "빛에 맞은 그림자가 잠깐 멈췄다." },
    { x: m(130), y: m(70), r: 220, text: "개천 건너 둑길이 깜깜하다. 징검다리 끝에 가로등이 있다." },
    { x: m(179), y: m(12), r: 200, text: "시장 앞 큰길. 큰 가로등이 줄지어 꺼져 있다." },
  ],
  ending: ["큰길 끝. 건널목 너머로 철길 둑이 보인다."],
  tips: [[m(21), m(71), "꺼진 등: 빛 던지기로 켜기"], [m(150), m(56), "물가 등"], [m(150), m(46), "징검다리"], [m(190), m(11), "큰 가로등"]],
  timeLimit: 300,
  plans: [
    { name: "등마다 던져 켜며 징검다리, 큰길도 켜며 가고 골목 틈 그림자는 등 밑에서 피하기", steps: [
      ...lane(),
      ...rest(false),
    ] },
    { name: "담장길은 같고, 큰길은 불 켜지 않고 골목 틈 그림자가 벽 볼 때 지나기", steps: [
      ...lane(),
      ...rest(true),
    ] },
    { name: "빛 던지기 없이 걸어가기", bad: true, steps: [["go", m(100), m(74)], ["go", m(150), m(66)], ["go", m(150), m(36)], ["go", m(179), m(34)], ["go", m(179), m(9)], ["go", m(257), m(7)]] },
  ],
}));
function lane() {
  return [
    ["shoot", m(21), m(74)], ["wait", 0.6], ["shoot", m(35), m(74)], ["until", g => g.S.pl.cells >= 3, 6],
    ["go", m(21), m(74)], ["go", m(35), m(74)], ["shoot", m(49), m(74)], ["wait", 0.6], ["shoot", m(63), m(74)],
    ["go", m(49), m(74)], ["go", m(63), m(74)], ["shoot", m(77), m(74)], ["go", m(77), m(74)], ["go", m(100), m(74)],
  ];
}
function rest(sneak) {
  return [
    ["until", g => g.S.pl.cells >= 3, 6], ["go", m(128), m(74)], ["shoot", m(150), m(60)], ["go", m(150), m(62)],
    ["until", g => g.S.pl.cells >= 3 && Math.abs(g.S.crs[2].x - g.lv.X(m(150))) > 680, 20], ["shoot", m(150), m(34)], ["go", m(150), m(52)], ["go", m(150), m(36)],
    ["shoot", m(172), m(34)], ["go", m(172), m(34)], ["go", m(179), m(28)], ["go", m(179), m(9)], ["until", g => g.S.pl.cells >= 3, 6],
    ...(sneak ? [
      ["go", m(185), m(6)], ["until", g => { const c = g.S.crs[3]; return c.mode === "patrol" && c.wp === 1 && c.waitT > 0.2 * g.C.waitK; }, 25], ["go", m(222), m(6)], ["shoot", m(240), m(7)], ["go", m(240), m(7)],
    ] : [
      ["shoot", m(190), m(7)], ["wait", 0.6], ["go", m(190), m(7)], ["shoot", m(215), m(7)], ["wait", 0.4], ["go", m(215), m(7)],
      ["until", g => g.S.crs[3].mode === "patrol" && g.S.crs[3].wp === 0, 25], ["shoot", m(240), m(7)], ["go", m(240), m(7)],
    ]),
    ["go", m(257), m(7)],
  ];
}
})();
