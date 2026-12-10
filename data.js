// 「전등을 단 아이」 main story, maps 1..15 in order. Story text follows the sheet tab 'AI 스토리라인 (근접 공격)',
// the Claude dialogue docs (old numbers) and the 'AI 현실감' RL table. Puzzle maps 4 6 8 9 10 reuse the lab levels
// (Proto/lab/levels/34..38); the rest are small walk maps written here (metres x 30 = cm, same as the lab).
(function () {
const S = 30, m = v => Math.round(v * S);
const R = (x, y, w, h, k) => [m(x), m(y), m(x + w), m(y + h)].concat(k ? [k] : []);
const lamp = (id, x, y, r, extra) => Object.assign({ id, x: m(x), y: m(y), kind: "fixed", r }, extra || {});
// walk maps keep their lamp radii as written (WIDEN grows lamp r for the lab puzzle maps only)
const walk = o => { const lv = Object.assign({ creatures: [], lamps: [], walls: [], slots: [], switches: [], pickups: [], gates: [], chargers: [], plans: [] }, o); WIDEN(lv, true); return lv; };

// the town road (maps 1-3 and 14-15 share it): a long road with houses on both sides
// the town street (maps 1-3, 14): parked cars along the south wall, away from the lamp poles on the north side
// (marked "car"; WIDEN gives them a real car's footprint)
const townWalls = (w, cars) => [R(0, 0, w, 8), R(0, 24, w, 8)].concat((cars || [30, 50, 70, 92, 110]).filter(x => x + 10 < w - 4).map(x => R(x, 21, 6, 3, "wall").concat([145, "car", -1])));

const INTRO = [
  "영어 학원이 끝난 건 밤 아홉 시가 넘어서였다.",
  "엄마는 오늘 늦는다고 했다. 혼자 집에 가야 한다. 매일 걷는 길이라 괜찮다고 했다.",
  "학원 건물 계단을 내려오자 읍내 큰길이 조용했다. 가게 셔터는 반쯤 내려가 있고, 집집마다 창문 불빛과 달빛이 길 위에 내려앉아 있었다.",
  "가방 끈을 고쳐 멨다. 머리의 전구는 꺼져 있다. 밤길에도 켜 본 적은 별로 없다.",
  "집까지는 큰길을 따라 쭉 가다가 언덕 골목으로 올라가면 된다.",
  "(WASD 또는 방향키로 걷고, Shift로 뜁니다. Space · Enter로 글을 넘깁니다.)",
];

const MEMORY = {   // bear hug (B): one memory line per map, from map 4 on
  m4: "아빠가 사 준 곰. 이름은 아직 없다. 안으면 털에서 집 냄새가 난다.",
  m5: "놀이터에서 밤늦게 놀다 혼난 적이 있다. 그때도 이 곰을 안고 있었다.",
  m6: "아빠는 퓨즈 가는 걸 보여 준 적이 있다. 딸깍 소리가 나면 된 거래.",
  m7: "아빠는 늦게 오는 날이면 현관 불을 켜 두었다.",
  m8: "빨래 걷는 엄마 옆에서 이불 냄새를 맡았던 날.",
  m9: "아빠랑 개천 징검다리를 건넌 적이 있다. 한 칸씩, 천천히.",
  m10: "기차 소리가 나면 아빠는 손을 꼭 잡았다.",
  m11: "곰을 꼭 안았다. 손이 떨린다.",
  m12: "곰을 꼭 안았다. 아무 기억도 떠오르지 않는다.",
  m13: "곰을 꼭 안았다.",
  m14: "아빠도 처음엔 무서웠대. 불 켜는 거.",
};

// realism landmarks: stand still near one for a moment. Texts from the sheet tab 'AI 현실감'.
const RL = {
  RL01: { name: "차 밑 고양이", see: "주차된 차 밑에서 고양이 꼬리가 살랑거린다. 발목을 스치고 지나간다.", line: "...간지러워." },
  RL02: { name: "전깃줄 · 별똥별", see: "전깃줄 사이로 별 하나가 길게 떨어진다.", line: "별똥별이다! 소원 빌어야지." },
  RL03: { name: "부엌 창", see: "어느 집 부엌 창에서 찌개 끓는 냄새가 새어 나온다.", line: "...배고파." },
  RL04: { name: "빨랫줄 이불", see: "빨랫줄에 걸린 이불에서 햇볕 냄새가 난다.", line: "우리 집 냄새." },
  RL05: { name: "키 재기 낙서", see: "담벼락에 연필로 그은 키 재기 금이 층층이 있다. 맨 위 금보다 머리가 조금 높다.", line: "또 컸다." },
  RL06: { name: "그네", see: "빈 그네가 바람에 끼익 흔들린다.", line: "낮에 탔는데." },
  RL08: { name: "군고구마", see: "셔터 내린 가게 앞 드럼통에서 군고구마 냄새가 아직 남아 있다.", line: "...내일 사 달라고 해야지." },
  RL09: { name: "처마 물방울", see: "처마 끝에서 물방울이 목덜미로 똑 떨어진다.", line: "앗, 차가워.", onEnter: true },
  RL10: { name: "깻잎", see: "담장 밑 텃밭에서 깻잎 냄새가 훅 올라온다.", line: "할머니 냄새." },
  RL11: { name: "피아노", see: "위층 창문에서 피아노 소리가 난다. 같은 데서 자꾸 틀린다.", line: "...또 틀렸다." },
};

// talk: { who, lines:[[speaker,text]...], ask:true → 찬성/반대/침묵, stat: "opt"|"pes", choices:[[player, reply] x3], after:[[speaker,text]] }
const T = {
  m5: { who: "소녀", stat: "opt", lines: [["소녀", "여기는 되게 밝아!"], ["소녀", "와, 너도 머리에 불 켜져 있네? 우리 똑같다!"], ["나", "...너 혼자 여기 있었어?"], ["소녀", "응! 여기가 제일 밝거든."], ["소녀", "이거 봐, 예쁘지? 내 보물이야."], ["소녀", "있잖아, 저 너머에 엄청 밝아지는 데가 있대."], ["소녀", "거기 가면 꺼진 데 전부 다시 켤 수 있어. 그럼 다들 밤에도 나와서 놀 거야!"]],
    choices: [["나도 같이 갈래!", "그치? 우리 둘이면 금방이야!"], ["그렇게까지 밝아야 해?", "당연하지! 밝으면 다 좋아지는걸!"], ["......", "뭐야, 부끄러워? 괜찮아, 밝으니까 다 보여!"]] },
  m7: { who: "감시카메라", stat: "pes", lines: [["감시카메라", "빛이 강하면, 선명하게 볼 수 있어. 하지만 본인이 보이는 것도 좋을까?"], ["감시카메라", "그 불, 안 꺼지지? 후드를 써서 가려. 빛이 새면 저것들이 모여."]],
    choices: [["...응. 가리면 되는구나.", "그래. 계속 그렇게 다녀."], ["이러면 앞이 안 보여.", "보이는 것보다, 안 보이는 게 나아."], ["......", "...대답은 됐어. 가."]] },
  m8a: { who: "감시카메라", stat: "pes", lines: [["나", "...어?"], ["감시카메라", "쯧. 누가 켜래."], ["감시카메라", "여기 불은, 켜도 되는 데만 켜져."]],
    choices: [["...응. 안 켤게.", "그래."], ["내가 켠 거야. 왜 꺼?", "켜는 건 아무나 해."], ["......", "...가."]] },
  m8b: { who: "감시카메라", stat: "pes", lines: [["나", "또 꺼졌어."], ["감시카메라", "다 켜려고 하지 마. 이 골목은 늘 그랬어."], ["감시카메라", "하나 켜면 하나 나가고..."], ["감시카메라", "더 밝아질수록, 더 많이 잃어. 난 그걸 여기서 계속 봤어."]],
    choices: [["...그럼 조금만 켤게.", "그래. 그 정도면 돼."], ["그래도 밝은 게 좋아.", "다들 그렇게 말했어."], ["......", "...가 봐. 길은 열렸어."]] },
  m9a: { who: "소녀", stat: "opt", lines: [["소녀", "어? 너 그거 뭐야, 후드? ...뭐 어때!"], ["소녀", "이거 빌려줄게. 던져 봐!"], ["소녀", "놀이 하자. 불 꺼진 데는 용암이야! 밟으면 끝!"]],
    choices: [["응. 재밌어.", "그치? 다음엔 더 멀리까지 가자!"], ["그냥 걸어가도 되잖아.", "에이, 그럼 재미없지! 용암이라니까~"], ["......", "뭐야, 너 방금 용암 밟았지? 아웃~!"]] },
  m9b: { who: "소녀", stat: "opt", lines: [["소녀", "우와아!"], ["소녀", "봐, 다 켜니까 엄청 예쁘지?"], ["소녀", "동네 전부 이렇게 하면... 밤이 없어지는 거지!"], ["소녀", "더, 더 밝게!"]],
    choices: [["응. 밤 없으면 좋겠다.", "그치! 우리가 다 켜자!"], ["밤도... 괜찮은데.", "에이~ 밝은 게 훨씬 재밌어! 두고 봐!"], ["......", "에이, 대답 좀 해~ 이렇게 밝은데!"]] },
  m10g: { who: "소녀", stat: "opt", lines: [["소녀", "여기도 다 켜면 되잖아! 같이 던지자!"], ["소녀", "저기 저 빨간 불 봤어? 맨날 숨으라고만 해."], ["소녀", "숨는 건 재미없어. 다 켜면 숨을 일도 없잖아!"]],
    choices: [["맞아. 다 켜자.", "그치? 역시 너는 내 편!"], ["근데, 저 불 말도 맞는 것 같아.", "에이, 걱정 마! 다 켜면 다 괜찮아질 거야!"], ["......", "대답 안 해도 알아. 너도 밝은 게 좋지?"]] },
  m10c: { who: "감시카메라", stat: "pes", lines: [["감시카메라", "그거, 어디서 났어?"], ["감시카메라", "저 아이, 오래 봤어. 늘 제일 밝은 데에만 서 있지."], ["감시카메라", "켤수록 저것들이 늘어나."]],
    choices: [["...저러다 다치겠다.", "말린다고 듣는 애였으면 좋았겠지."], ["밝은 게 뭐가 나빠.", "밝은 애들이 먼저 꺼져."], ["......", "...보면 알게 될 거야."]] },
  // 11-1 (12-09 new draft, sheet tab 「절정~결말 상세 (11~15)」): the super fuse; silence gets no reply
  m11a: { who: "소녀", stat: "opt", lines: [["소녀", "왔다! 기다렸어."], ["소녀", "이거 봐. 우리 아빠 거야. 슈퍼 퓨즈."], ["소녀", "아빠는 전기 고치는 사람이야. 이거면 여기 불이 다 켜진대."]],
    choices: [["켜 보자.", "응!"], ["하지 마.", "괜찮아. 밝으면 아무것도 안 와."], ["......", ""]] },
};

const NIGHT14 = [   // map 14: one line per still moment, realism +1 each
  ["전깃줄 사이로 별이 보인다."],
  ["담장 위에 고양이 눈 두 개가 보인다."],
  ["풀벌레 소리가 들린다.", "이 소리... 아까도 있었어."],
  ["어느 집에서 그릇 달그락거리는 소리가 들린다."],
  ["누가 피아노를 치다 틀리고, 다시 처음부터 치는 소리가 들린다."],
  ["발끝에 밤이슬이 차갑게 느껴진다."],
  ["바람에서 햇볕에 말린 이불 냄새가 난다."],
  ["밭 쪽에서 깻잎 냄새가 난다."],
  ["어디선가 달큰한 군고구마 냄새가 난다."],
  ["동네 전체가 숨 쉬고 있는 게 느껴진다."],
];

// ---------------- chapters ----------------
const CH = [];
// 1 — the road home (the old maps 1-3 as one road): house windows and the moon at first; the town goes dark as you walk
// until only one far streetlamp is left. It dies when you reach it and a farther one is on; three times, and the last
// one leaves only the head lamp (F). The lamp row along the north side is gone: just these three lamps.
CH.push({ id: "m1", n: "1", title: "집으로 가는 길", sub: "일상 · 발단", headlamp: false,
  level: walk({ id: "st1", size: [m(300), m(32)], start: { x: m(3), y: m(16), cells: 0, max: 0, face: 0 }, goal: { x: m(297), y: m(16), r: 150 },
    walls: townWalls(300, [30, 50, 70, 92, 110, 160, 180, 220, 240, 280]),
    lamps: ["L1", "L2", "L3"].map((id, i) => lamp(id, 137 + i * 60, 9.5, 300, { name: "가로등", h: 520, big: 1 })) }),
  windows: [[20, 8], [44, 8], [62, 24], [86, 8], [104, 24], [126, 8]],
  start: [["나", "학원 끝! 오늘은 혼자 가는 날."], ["나", "집집마다 불 켜져 있네. 다들 저녁 먹나 봐."], ["나", "우리 집도 불 켜져 있으면 좋겠다."], ["나", "...엄마는 늦는댔지. 큰길 따라 쭉 가면 돼."], ["", "(아직 열리지 않은 조작키는 눌러도 반응이 없다.)"]],
  onLight: [["나", "와..."], ["나", "보인다!"], ["나", "여기... 우리 동네 맞아?"]],
  rl: [{ id: "RL02", x: 74, y: 12 }] });
// 4 — puzzle: hillside alley (+ the bear)
CH.push({ id: "m4", n: "2", title: "언덕 위 골목", sub: "전개 · 퍼즐", lab: "s4alley", headlamp: true,
  start: [["나", "뭔가 평소랑 다른 것 같아..."]],
  bear: { x: 22, y: 90.5 },
  cars: [{ x: 30, y: 92, along: "x", side: -1, col: 0xd8d8d8 }],   // parked against the south wall of the first alley (the cat is under it)
  rl: [{ id: "RL01", x: 30, y: 88 }] });
// 5 — the lit girl and the flash
CH.push({ id: "m5", n: "3", title: "불 켜진 소녀", sub: "전개 · 대화", headlamp: true, girl: { x: 30, y: 16 },
  level: walk({ id: "st5", size: [m(70), m(32)], start: { x: m(2), y: m(16), cells: 1, max: 1, face: 0 }, goal: { x: m(68), y: m(16), r: 130 },
    walls: [R(0, 0, 70, 6), R(0, 26, 70, 6), R(0, 6, 12, 6), R(0, 20, 12, 6), R(58, 6, 12, 7), R(58, 19, 12, 7)],
    lamps: [lamp("big", 30, 16, 420, { name: "유난히 밝은 가로등" })],
    creatures: [{ x: m(46), y: m(9), face: 3.14, path: [[m(46), m(9), 180, 3], [m(44.5), m(14), 180, 2], [m(46), m(23), 180, 3]] }] }),
  start: [["", "유난히 밝은 가로등. 그 밑에 머리에 불을 단 여자아이가 서 있다."]],
  rl: [{ id: "RL03", x: 22, y: 7.5 }] });
// 6 — puzzle: the guarded box
CH.push({ id: "m6", n: "4", title: "지키는 배전함", sub: "전개 · 퍼즐", lab: "s6guard", headlamp: true, flash: true,
  start: [["나", "계단이 깜깜해. 큰 가로등을 켜야 하나 봐."]] });
// 7 — the camera and the hood: the alley is full of shadows (backs turned); with the hood on they slip into the wall niches
CH.push({ id: "m7", n: "5", title: "막힌 골목 · 감시카메라", sub: "전개 · 대화", headlamp: true, flash: true, camera: { x: 34, y: 8.3 },
  level: walk({ id: "st7", size: [m(100), m(26)], start: { x: m(2), y: m(13), cells: 1, max: 1, face: 0 }, goal: { x: m(98), y: m(13), r: 130 }, allowCover: true,
    walls: [R(0, 0, 100, 5), R(0, 5, 44, 3), R(47, 5, 13, 3), R(63, 5, 37, 3), R(0, 21, 100, 5), R(0, 18, 52, 3), R(55, 18, 13, 3), R(71, 18, 29, 3)],
    lamps: [lamp("l0", 4, 13, 150)],
    // shadows crouch in the wall gaps, two per gap, facing the alley; they sleep until the child walks past a gap unhooded (story.js m7)
    creatures: [[44.8, 6.5, 90], [46.2, 6.5, 90], [52.8, 19.5, 270], [54.2, 19.5, 270], [60.8, 6.5, 90], [62.2, 6.5, 90], [68.8, 19.5, 270], [70.2, 19.5, 270]].map(([x, y, f]) => ({ x: m(x), y: m(y), face: f * Math.PI / 180, sleep: 1e9, path: [[m(x), m(y), f]] })) }),
  start: [["", "골목 양옆 벽 틈이 깊고 어둡다. 틈마다 무언가 웅크리고 있다."]],
  rl: [{ id: "RL05", x: 82, y: 9 }] });
// 8 — puzzle: washing-line alley
CH.push({ id: "m8", n: "6", title: "빨랫줄 골목", sub: "전개 · 퍼즐", lab: "s8wash", headlamp: true, flash: true, hood: true,
  start: [["나", "빛이 새면... 저것들이 본다고 했어. 후드(C)."]],
  rl: [{ id: "RL04", x: 10, y: 62 }, { id: "RL09", x: 104, y: 50 }, { id: "RL11", x: 190, y: 57 }] });
// 9 — puzzle: the light throw
CH.push({ id: "m9", n: "7", title: "불빛 징검다리", sub: "전개 · 퍼즐", lab: "s9stone", headlamp: true, flash: true, hood: true, girl: { x: 7, y: 77 },
  start: [],
  rl: [{ id: "RL10", x: 4, y: 76 }, { id: "RL06", x: 120, y: 63 }, { id: "RL08", x: 250, y: 9 }] });
// 10 — puzzle: two ways
CH.push({ id: "m10", n: "8", title: "건널목과 굴다리", sub: "전개 · 퍼즐 (대화)", lab: "s10cross", headlamp: true, flash: true, hood: true, throw: true,
  girl: { x: 20, y: 84 }, camera: { x: 20, y: 55 },
  start: [["", "소녀는 주차장 끝 밝은 등 밑에, 감시카메라는 반대쪽 벽 위에 있다. 둘은 서로 쳐다보지 않는다."]] });
// 11-13 (12-09 new draft) — the village hall square, one map for the three. Plan from the page 「마을회관 맵 (11~13)」
// (10 px = 1 m): the hall on the north side with its porch, the big lamp in the middle of the square, the small lamp at
// the porch's left corner with the control panel on the porch wall, four square lamps, the camera under the eaves.
// after = false: only the big lamp and the small lamp are on, the shadows wait in the dark at the edges (11);
// after = true: everything is on after the fuse, the shadows stand round the hall front (12, 13).
// The hall lamps (win0 awn flag win1) stand for the hall windows, the porch awning light and the flagpole light.
const HALL_LIT = ["win0", "win1", "ring0", "ring1", "big", "ring3"];   // 12-10 d: ring2 (by the girl) and the small lamp (by the panel) are on from the start, the big lamp comes on with the fuse
// 12-10 k: the lamps on the girl's road to the hall (west road, junction, the yard's east side): off at first; she lights
// them one after another with the orb (story.js girlWalk), then runs
const GIRL_LIT = ["road0", "ring4", "awn"];
// 12-10: bigger (120 x 96 m), the hall alone (no buildings beside it) on a low hill at the north of the square.
// terrain: view3d lifts everything drawn on it; a "hill" is flat on top over its rect and eases down to 0 over f (m) all
// round (smoothstep), so the walk up is open on every side; the sim stays flat.
// 12-10 b: the hilltop ends 3 m in front of the porch (y 28 -> 31); a paved path climbs to the porch from the square.
// Just inside the west entrance, on the right: a wooden pyeongsang under a tree, where the girl waits.
// deco: drawn by view3d (path ribbon on the ground, tree, pyeongsang); walls tagged "deco" only collide (view3d skips them).
const HALL_SH = [[10, 50], [28, 47], [110, 54], [61, 86], [90, 84], [104, 47], [12, 86], [110, 76], [78, 87], [36, 86]];   // 11: dark edges of the square
const hall = after => walk({ id: after ? "st12" : "st11", size: [m(120), m(96)], start: { x: m(2), y: m(64.5), cells: 1, max: 1, face: 0 },
  goal: { x: m(60), y: m(94), r: 150 },
  terrain: [{ hill: 1, x0: m(31), y0: m(0), x1: m(79), y1: m(48), h: 200, f: m(16) }],
  deco: [{ kind: "path", w: m(11.7), pts: [[50, 31], [54.5, 48], [58.5, 63.1], [59.5, 81.8], [60, 96]].map(([x, y]) => [m(x), m(y)]) },   // 12-10 e: south exit -> the junction -> straight up to the panel on the porch
    { kind: "path", w: m(10.5), pts: [[0, 64.5], [45.6, 64.5], [51.3, 64.4], [55.6, 63.8], [58.4, 63.1]].map(([x, y]) => [m(x), m(y)]) },   // west entrance -> that road
    { kind: "yard", x0: m(35), y0: m(24), x1: m(75), y1: m(48) },
    { kind: "pyeong", x0: m(19.45), y0: m(77.45), x1: m(27.55), y1: m(85.35) },
    { kind: "tree", x: m(15), y: m(86), r: 480, h: 760 }],
  // the hall and its porch on the hilltop; hedges behind it and along the west and south edges, a fence east
  walls: [R(37, 8, 36, 16), R(44, 24, 16, 4),
    ...[R(0, 0, 26, 6, "hedge"), R(30, 0, 50, 5, "hedge"), R(84, 0, 36, 6, "hedge"), R(0, 6, 6, 56, "hedge"), R(0, 67, 6, 29, "hedge"), R(6, 90, 50, 2, "hedge"), R(64, 90, 50, 2, "hedge")].map(w => w.concat([150])),   // waist-high hedges
    R(114, 6, 2, 84, "fence"),
    // the pyeongsang and the tree trunk (collision only, drawn from deco); the water barrels (by the hall's west end), the clothes bin (east of the porch)
    R(19.45, 77.45, 8.1, 7.9, "low").concat([45, "deco"]), R(14.1, 85.2, 1.8, 1.6, "low").concat([80, "deco"]), R(34.3, 24.2, 2.2, 1, "low"), R(69, 25, 1.6, 1.4, "low")],
  // 12-10 c: placed by the user in the F2 editor (dir: which way the lamp's arm reaches, the pole behind it); flag dropped, ring4 added
  lamps: [lamp("big", 57.6, 85.2, 500, { name: "큰 가로등", h: 520, big: 1, dir: [0.68, -0.73] }), lamp("small", 42, 32.7, 320, { name: "작은 가로등", dir: [1, 0.05] }),
    lamp("ring0", 17.2, 18.9, 380, { name: "광장 가로등", dir: [1, 0] }), lamp("ring1", 100, 52, 380, { name: "광장 가로등" }), lamp("ring2", 14.4, 73.2, 380, { name: "광장 가로등", dir: [0, -1] }), lamp("ring3", 100, 80, 380, { name: "광장 가로등" }),
    lamp("ring4", 69.5, 65.8, 380, { name: "광장 가로등" }), lamp("road0", 31.8, 57.4, 380, { name: "길목 가로등" }),   // 12-10 k: road0 where the user added a lamp model on the slope
    lamp("win0", 14.6, 45.9, 300, { name: "회관 창", dir: [1, 0] }), lamp("awn", 64.4, 46.3, 300, { name: "차양 등", dir: [-0.97, 0.23] }), lamp("win1", 100.2, 25.1, 300, { name: "회관 창", dir: [-1, 0] })]
    .map(l => (HALL_LIT.includes(l.id) || GIRL_LIT.includes(l.id)) && !after ? Object.assign(l, { on: false }) : l),
  // 11: at the dark edges of the square, facing the big lamp; 12-13: round the hall front on the terrace, facing in
  creatures: (after ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => { const a = -0.25 + i / 9 * 3.64; return [48 + Math.cos(a) * 13, 31 + Math.sin(a) * 4.5]; }) : HALL_SH)
    .map(([x, y]) => { const f = Math.atan2((after ? 30 : 66) - y, (after ? 46 : 61) - x); return { x: m(x), y: m(y), face: f, sleep: 1e9, path: [[m(x), m(y), f * 57.3]] }; }) });
// 12-09 c: sheet rows 11-13 are one chapter on this one map (story.js cs.part 11 fuse -> 12 beside the fallen girl -> 13 choice);
// fallAt: where she lies after the blackout (story.js hallAfter hands it to view3d as girlDown)
CH.push({ id: "m11", n: "9", title: "슈퍼 퓨즈", sub: "절정 · 대화 · 컷신 · 선택", headlamp: true, flash: true, hood: true, girl: { x: 23.5, y: 76 }, camera: { x: 72, y: 24.4 },
  level: hall(false), hallPanel: { x: 49.8, y: 28.4 }, girlAt: { x: 46.5, y: 29.8 }, fallAt: { x: 44.6, y: 30.4 }, steps: { x: 56, y: 50 }, shadowsAt: HALL_SH });
// 14 — moonlight walk home
CH.push({ id: "m14", n: "10", title: "달빛 아래", sub: "결말", headlamp: false, moon: true,
  level: walk({ id: "st14", size: [m(170), m(32)], start: { x: m(3), y: m(16), cells: 1, max: 1, face: 0 }, goal: { x: m(166), y: m(16), r: 150 },
    walls: townWalls(170), lamps: [lamp("e1", 10, 9.5, 230), lamp("e2", 40, 9.5, 230), lamp("e3", 70, 9.5, 230)] }),
  windows: [[96, 8], [140, 24]] });
CH.push({ id: "m15", n: "11", title: "귀갓길 끝", sub: "결말 · 엔딩", scene: "ending" });

window.STORY = { CH, T, RL, INTRO, MEMORY, NIGHT14, HALL_LIT, GIRL_LIT, m, S };
})();
