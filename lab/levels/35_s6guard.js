// 35 (story map 6) 지키는 배전함 — the big lamp over the exit stairs needs a fuse in box A (guarded by three shadows)
// or box B (round the back alley). The flash (a one-cell melee: a short stun, then the light is spent) is the joker
// shortcut to A. Upstairs one fuse is moved box to box: the road ahead lights up, the road behind goes dark.
// Layout follows map 6 of "애쉬라이트 맵 평면도 · 근접 공격판" (metres x 30 = cm).
(function () {
const S = 30, m = v => Math.round(v * S);
const R = (x, y, w, h, k) => [m(x), m(y), m(x + w), m(y + h)].concat(k ? [k] : []);
const P = (x, y) => [m(x), m(y)];
LAB_LEVEL(WIDEN({
  id: "s6guard", n: 35, title: "본편 6 · 지키는 배전함",
  place: "쌈지 공터 위쪽 골목. 출구 계단이 깜깜하다. 계단 아래 배전함 앞을 그림자 셋이 막고 서 있다.",
  gimmick: "섬광(조커) · 전환 스위치", gimmickWhat: "막다른 골목의 퓨즈를 배전함 A나 B에 꽂으면 큰 가로등이 켜져 계단이 보인다. A 앞의 그림자는 섬광(F 짧게 · 빛 1칸)으로 잠깐 물릴 수 있지만 없앨 수는 없고, 쓰면 빛이 바닥난다. 윗길은 전환 스위치를 넘길 때마다 전기가 앞길로 넘어가 앞이 켜지고 뒤가 꺼진다.",
  startNote: "빛 1칸(섬광 한 번) · 퓨즈 없음 · 배전함 A 앞에 그림자 셋, 윗길 막다른 틈마다 하나",
  feel: "돌아갈지, 몸으로 뚫을지",
  size: [m(150), m(80)],
  start: { x: m(1.5), y: m(73), cells: 1, max: 1, face: 0 },
  walls: [
    R(0, 30, 6, 22), R(0, 52, 3, 6), R(0, 58, 6, 12), R(12, 30, 34, 4), R(14, 40, 10, 30), R(24, 40, 6, 8), R(30, 40, 16, 30), R(52, 30, 18, 22), R(58.6, 52, 11.4, 6), R(52, 58, 18, 22), R(0, 76, 52, 4),
    R(0, 0, 24, 22), R(29, 0, 27, 22), R(56, 0, 94, 4), R(62, 10, 18, 20), R(85, 10, 65, 20), R(70, 30, 80, 50), R(0, 22, 6, 8),
    R(46, 30, 6, 4), R(24, 0, 5, 7), R(80, 24, 5, 6),
  ],
  gates: [{ id: "stairs", box: [m(6), m(30.5), m(12), m(33.5)], lamp: "big", name: "깜깜한 계단 (큰 가로등이 켜져야 보임)", h: 240 }],
  lamps: [
    { id: "l0", x: m(3), y: m(73), kind: "fixed", r: 140, name: "골목 등" },
    { id: "l1", x: m(27), y: m(67), kind: "fixed", r: 140, name: "막다른 골목 등" },
    { id: "big", x: m(9), y: m(37), kind: "socket", r: 220, name: "큰 가로등" },
    { id: "a1", x: m(22), y: m(26), kind: "fixed", on: false, r: 200, name: "윗길 A 등" },
    { id: "a2", x: m(44), y: m(26), kind: "fixed", on: false, r: 200, name: "윗길 A 등" },
    { id: "b1", x: m(71), y: m(7), kind: "fixed", on: false, r: 200, name: "윗길 B 등" },
    { id: "b2", x: m(100), y: m(7), kind: "fixed", on: false, r: 220, name: "윗길 B 등" },
    { id: "c1", x: m(130), y: m(7), kind: "fixed", on: false, r: 330, name: "쉼터 큰 가로등" },
  ],
  slots: [
    { id: "sA", x: m(3.4), y: m(55), powers: ["lamp:big"], name: "배전함 A", fixed: true },
    { id: "sB", x: m(49), y: m(37), powers: ["lamp:big"], name: "배전함 B", fixed: true },
  ],
  switches: [
    { id: "q1", x: m(9), y: m(25), lamps: ["a1", "a2"], name: "전원 스위치 ① (윗길 A가 켜짐)" },
    { id: "q2", x: m(65), y: m(7), lamps: ["a1", "a2", "b1", "b2"], name: "전환 스위치 ② (전기를 앞길로: 앞이 켜지고 뒤가 꺼짐)" },
    { id: "q3", x: m(110), y: m(7), lamps: ["b1", "b2", "c1"], name: "전환 스위치 ③ (전기를 쉼터로)" },
  ],
  cables: [
    { pts: [P(3.4, 55), P(3.4, 52), P(6.5, 49), P(6.5, 37), P(9, 37)], on: "slot:sA", col: 0xffa040 },
    { pts: [P(49, 37), P(49, 32), P(9, 32), P(9, 37)], on: "slot:sB", col: 0xffa040 },
  ],
  pickups: [{ id: "fz", x: m(27), y: m(51), kind: "fuse" }],
  chargers: [{ id: "cp0", x: m(1.5), y: m(73), r: 150, fill: false }, { id: "cp1", x: m(9), y: m(27), r: 140, fill: false }, { id: "cp2", x: m(118), y: m(7), r: 160, fill: false }],
  creatures: [
    { x: m(4.9), y: m(53.7), face: 3.14, path: [[m(4.9), m(53.7), 180]] },
    { x: m(4.9), y: m(56.3), face: 3.14, path: [[m(4.9), m(56.3), 180]] },
    { x: m(5.4), y: m(55), face: 3.14, path: [[m(5.4), m(55), 180]] },
    { x: m(26.5), y: m(12), face: 1.57, path: [[m(26.5), m(9.5), 270, 4], [m(26.5), m(20.5), 90, 3]] },
    { x: m(57), y: m(55), face: 3.14, path: [[m(57), m(55), 180, 3], [m(57.6), m(55), 0, 3.5]] },
    { x: m(82.5), y: m(20), face: -1.57, path: [[m(82.5), m(11.5), 270, 3], [m(82.5), m(22.5), 90, 4]] },
  ],
  goal: { x: m(146), y: m(7), r: 130, name: "쉼터 (→ 7)" },
  intro: [
    "출구 계단이 너무 깜깜하다. 큰 가로등이 꺼져 있다.",
    "계단 아래 벽 틈 배전함에 그림자 셋이 붙어 서 있다. 배전함을 지키는 것 같다.",
    "막다른 골목 어딘가에 퓨즈가 있을지도 모른다. 뒷골목에도 배전함이 하나 더 있다.",
  ],
  beats: [
    { on: "fusepick", text: "퓨즈다. 큰 가로등에 이어진 배전함이 둘 있었다." },
    { on: "stun", text: "팡. 그림자가 움찔 물러났다. 불이 꺼질 듯 약해졌다." },
    { on: "put", text: "큰 가로등이 켜졌다. 계단이 보인다." },
    { on: "switch", text: "스위치를 넘기자 앞길이 켜지고 뒷길이 꺼졌다. 전기가 한쪽에만 가나 보다." },
    { x: m(26.5), y: m(26), r: 200, text: "막다른 틈 안에 무언가가 서성인다." },
    { x: m(49), y: m(70), r: 220, text: "뒷골목 벽 틈에 하나가 서 있다. 골목을 보다가, 벽을 보다가 한다." },
  ],
  ending: ["쉼터의 큰 가로등 밑. 평상이 놓여 있다. 숨을 고른다."],
  tips: [[m(27), m(55), "퓨즈"], [m(9), m(59), "배전함 A (그림자가 지킴)"], [m(49), m(40), "배전함 B (돌아가는 길)"], [m(9), m(21), "스위치 ① → ② → ③ 차례로 넘기기"]],
  timeLimit: 260,
  plans: [
    { name: "정공법: 뒷골목 배전함 B, 윗길은 스위치를 넘기며", steps: [
      ["go", m(27), m(72)], ["go", m(27), m(52)], ["go", m(27), m(72)], ["go", m(49), m(72)], ["go", m(49), m(66)],
      ["until", g => { const c = g.S.crs[4]; return c.wp === 1 && c.waitT > 0.4; }, 25], ["go", m(49), m(40)], ["use", "sB"],
      ["go", m(9), m(37)], ["go", m(9), m(27)], ["use", "q1"],
      ["until", g => { const c = g.S.crs[3]; return c.wp === 0 || c.y < g.lv.Y(m(15)); }, 20], ["go", m(22), m(27)], ["go", m(44), m(27)], ["go", m(59), m(27)], ["go", m(59), m(8)], ["use", "q2"],
      ["until", g => { const c = g.S.crs[5]; return c.wp === 1 && c.waitT > 0.3; }, 25], ["go", m(71), m(7)], ["go", m(100), m(7)], ["go", m(110), m(7)], ["use", "q3"], ["go", m(146), m(7)],
    ] },
    { name: "조커: 섬광으로 A 앞을 물리고 지름길, 윗길은 틈이 비었을 때", steps: [
      ["go", m(27), m(72)], ["go", m(27), m(52)], ["go", m(27), m(72)], ["go", m(12.8), m(73)], ["go", m(12.8), m(55)],
      ["strike", 1, 2], ["use", "sA"], ["go", m(9), m(40), { run: true }], ["go", m(9), m(27)],
      ["until", g => { const c = g.S.crs[3]; return c.wp === 0 && c.y < g.lv.Y(m(13)) && c.waitT > 0.3; }, 25], ["go", m(35), m(27)], ["go", m(59), m(27)], ["go", m(59), m(8)],
      ["until", g => { const c = g.S.crs[5]; return c.wp === 1 && c.y > g.lv.Y(m(20)) && c.waitT > 0.3; }, 25], ["go", m(92), m(7)], ["go", m(146), m(7)],
    ] },
    { name: "섬광 없이 A로 곧장", bad: true, steps: [
      ["go", m(27), m(72)], ["go", m(27), m(52)], ["go", m(27), m(72)], ["go", m(9), m(73)], ["go", m(9), m(56)], ["use", "sA"], ["go", m(9), m(27)], ["go", m(59), m(27)], ["go", m(59), m(8)], ["go", m(146), m(7)],
    ] },
  ],
}));
})();
