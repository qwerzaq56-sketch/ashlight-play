// Sound effects for the story player: WebAudio synth, plus recorded files in audio/sfx where one was picked (FX table).
// story.js calls SFX.events(g, evs) after every sim step and SFX.frame(g, dt, on) once per drawn frame.
// One-shots come from sim events (g.ev); the steady layers (wind, lamp hum, shadow presence) and footsteps come from the state.
(function () {
  // four volume sliders (0..1): everything, footsteps, the steady background, one-shot effects
  const MIXN = { all: "전체", music: "음악", voice: "목소리", step: "발소리", amb: "배경", fx: "효과" };
  const MIX = Object.assign({ all: 0.7, music: 0.5, voice: 0.9, step: 0.7, amb: 0.6, fx: 0.8 }, JSON.parse(localStorage.getItem("ashlight_sfxmix") || "{}"));
  // background music (made with Suno): one looping track while playing, dipped while a shadow chases
  const BGMS = { a: ["곡 A", "audio/bgm_night.mp3"], b: ["곡 B", "audio/bgm_night_b.mp3"] };
  let bgmK = BGMS[localStorage.getItem("ashlight_bgm")] ? localStorage.getItem("ashlight_bgm") : "a";
  let music = null, musicK = 0;
  let ac = null, master = null, bus = {}, noiseBuf = null, loops = null, stepN = 0;

  function start() {
    if (ac) { if (ac.state === "suspended") ac.resume(); return; }
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = MIX.all; master.connect(ac.destination);
    for (const k of ["music", "voice", "step", "amb", "fx"]) { bus[k] = ac.createGain(); bus[k].gain.value = MIX[k]; bus[k].connect(master); }
    music = new Audio(BGMS[bgmK][1]); music.loop = true; music.crossOrigin = "anonymous";
    const src = ac.createMediaElementSource(music); musicK = ac.createGain(); musicK.gain.value = 0; src.connect(musicK); musicK.connect(bus.music);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    loops = { wind: loopNoise("lowpass", 380, 0.7), hum: loopHum(), dread: loopDread() };
    loadFiles();
  }
  // audio may only start after a user gesture
  addEventListener("keydown", start); addEventListener("pointerdown", start);

  // ---- building blocks ----
  function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  function tone(f, dur, o) {
    o = o || {}; const t = ac.currentTime + (o.at || 0), s = ac.createOscillator(), g = ac.createGain();
    s.type = o.type || "sine"; s.frequency.setValueAtTime(f, t); if (o.to) s.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    env(g, t, o.a || 0.005, o.vol || 0.2, dur); s.connect(g); g.connect(o.out || bus.fx); s.start(t); s.stop(t + dur + 0.05);
  }
  function noise(dur, o) {
    o = o || {}; const t = ac.currentTime + (o.at || 0), s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.playbackRate.value = o.rate || 1; f.type = o.type || "bandpass"; f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + dur); f.Q.value = o.q || 1;
    env(g, t, o.a || 0.003, o.vol || 0.2, dur); s.connect(f); f.connect(g); g.connect(o.out || bus.fx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  function loopNoise(type, f, q) {
    const s = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0;
    s.connect(fl); fl.connect(g); g.connect(bus.amb); s.start(); return { g, f: fl };
  }
  function loopHum() {   // mains buzz of a lit lamp: 100 Hz with a few harmonics, slightly filtered
    const g = ac.createGain(), fl = ac.createBiquadFilter(); g.gain.value = 0; fl.type = "lowpass"; fl.frequency.value = 900;
    for (const [f, v] of [[100, 1], [200, 0.5], [300, 0.25], [400, 0.12]]) { const o = ac.createOscillator(), og = ac.createGain(); o.type = "sawtooth"; o.frequency.value = f; og.gain.value = v * 0.25; o.connect(og); og.connect(fl); o.start(); }
    fl.connect(g); g.connect(bus.amb); return { g };
  }
  function loopDread() {  // low breathing rumble of a shadow, swelling when one is close or chasing
    const g = ac.createGain(), fl = ac.createBiquadFilter(), lfo = ac.createOscillator(), lg = ac.createGain(); g.gain.value = 0;
    fl.type = "lowpass"; fl.frequency.value = 160; fl.Q.value = 6;
    for (const f of [41, 43.5, 61]) { const o = ac.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.connect(fl); o.start(); }
    const n = ac.createBufferSource(), nf = ac.createBiquadFilter(), ng = ac.createGain(); n.buffer = noiseBuf; n.loop = true; nf.type = "bandpass"; nf.frequency.value = 220; nf.Q.value = 2; ng.gain.value = 0.5;
    n.connect(nf); nf.connect(ng); ng.connect(fl); n.start();
    lfo.frequency.value = 0.35; lg.gain.value = 90; lfo.connect(lg); lg.connect(fl.frequency); lfo.start();
    fl.connect(g); g.connect(bus.amb); return { g, fl };
  }
  const set = (p, v, k) => p.setTargetAtTime(v, ac.currentTime, k || 0.3);

  // ---- one-shots, by sim event ----
  const lampOn = (k) => { noise(0.04, { f: 3000, q: 2, vol: 0.25 * k }); tone(100, 0.5, { type: "sawtooth", vol: 0.05 * k, a: 0.08 }); tone(420, 0.35, { to: 880, vol: 0.06 * k, a: 0.05 }); };
  const clink = (k, f) => { tone(f || 1900, 0.18, { type: "triangle", vol: 0.12 * k }); tone((f || 1900) * 1.47, 0.12, { type: "triangle", vol: 0.06 * k, at: 0.015 }); };
  const S1 = {
    throw: k => noise(0.22, { type: "bandpass", f: 500, to: 2200, q: 1.5, vol: 0.18 * k, a: 0.04 }),
    lob: k => noise(0.3, { type: "bandpass", f: 400, to: 1600, q: 1.5, vol: 0.18 * k, a: 0.05 }),
    land: k => { noise(0.08, { f: 1800, q: 3, vol: 0.35 * k }); tone(260, 0.06, { type: "square", vol: 0.05 * k }); noise(0.06, { f: 1400, q: 3, vol: 0.15 * k, at: 0.09 }); },
    stun: k => { tone(900, 0.4, { to: 120, type: "sawtooth", vol: 0.08 * k }); noise(0.3, { f: 3000, q: 4, vol: 0.12 * k }); },
    shoot: k => { tone(1400, 0.25, { to: 300, type: "square", vol: 0.05 * k }); noise(0.15, { f: 5000, q: 1, vol: 0.08 * k }); },
    whiff: k => noise(0.25, { f: 700, to: 300, q: 1, vol: 0.1 * k, a: 0.05 }),
    hit: k => { tone(90, 0.45, { to: 40, type: "sine", vol: 0.5 * k }); noise(0.25, { type: "lowpass", f: 900, vol: 0.35 * k }); tone(200, 0.3, { to: 70, type: "sawtooth", vol: 0.08 * k }); },
    caught: k => { tone(70, 1.4, { to: 30, vol: 0.55 * k }); noise(1.2, { type: "lowpass", f: 600, to: 80, vol: 0.4 * k, a: 0.02 }); tone(140, 1.2, { to: 50, type: "sawtooth", vol: 0.08 * k }); },
    kill: k => { noise(1.2, { type: "bandpass", f: 2500, to: 150, q: 2, vol: 0.25 * k, a: 0.02 }); tone(300, 1, { to: 50, type: "sawtooth", vol: 0.06 * k }); },
    heard: k => { noise(0.7, { type: "bandpass", f: 260, to: 520, q: 6, vol: 0.25 * k, a: 0.2 }); tone(55, 0.8, { to: 70, type: "sawtooth", vol: 0.08 * k, a: 0.2 }); },
    spotted: k => { noise(0.9, { type: "bandpass", f: 700, to: 2600, q: 8, vol: 0.3 * k, a: 0.08 }); tone(180, 0.9, { to: 520, type: "sawtooth", vol: 0.08 * k, a: 0.1 }); tone(60, 1, { type: "sawtooth", vol: 0.12 * k, a: 0.05 }); },
    lost: k => noise(1.2, { type: "bandpass", f: 400, to: 120, q: 5, vol: 0.18 * k, a: 0.2 }),
    creep: k => noise(0.8, { type: "bandpass", f: 180, to: 260, q: 8, vol: 0.12 * k, a: 0.3 }),
    lampout: k => { noise(0.05, { f: 2500, q: 2, vol: 0.3 * k }); tone(100, 0.6, { to: 40, type: "sawtooth", vol: 0.08 * k }); },
    relight: lampOn, ignite: lampOn, plant: lampOn, shotlamp: lampOn,
    off: k => { tone(1500, 0.03, { type: "square", vol: 0.08 * k }); tone(500, 0.4, { to: 120, vol: 0.06 * k }); },
    fusepick: k => clink(k, 1700), take: k => clink(k, 1500), pull: k => { clink(k, 1300); noise(0.05, { f: 2500, q: 2, vol: 0.2 * k }); },
    put: k => { tone(160, 0.12, { type: "square", vol: 0.12 * k }); noise(0.05, { f: 3000, q: 2, vol: 0.25 * k, at: 0.04 }); tone(100, 0.4, { type: "sawtooth", vol: 0.05 * k, at: 0.06, a: 0.05 }); },
    reinsert: k => S1.put(k),
    switch: k => { tone(2200, 0.02, { type: "square", vol: 0.15 * k }); tone(140, 0.08, { type: "square", vol: 0.1 * k, at: 0.01 }); },
    crack: k => { noise(0.12, { f: 2200, q: 2, vol: 0.3 * k }); tone(900, 0.05, { type: "square", vol: 0.04 * k }); },
    break: k => { for (let i = 0; i < 6; i++) noise(0.1 + Math.random() * 0.2, { f: 2500 + Math.random() * 4000, q: 6, vol: 0.18 * k, at: i * 0.03 }); noise(0.4, { type: "lowpass", f: 800, vol: 0.25 * k }); },
    spark: k => { for (let i = 0; i < 4; i++) noise(0.03, { f: 4000 + Math.random() * 3000, q: 3, vol: 0.15 * k, at: Math.random() * 0.2 }); },
    mend: k => noise(0.4, { f: 600, to: 1200, q: 3, vol: 0.06 * k, a: 0.1 }),
    hide: k => noise(0.35, { f: 1200, q: 0.8, vol: 0.12 * k, a: 0.05 }),
    unhide: k => noise(0.3, { f: 1500, q: 0.8, vol: 0.1 * k, a: 0.04 }),
    creak: k => { tone(180, 0.5, { to: 140, type: "sawtooth", vol: 0.05 * k, a: 0.05 }); noise(0.5, { f: 600, q: 12, vol: 0.12 * k, a: 0.05 }); },
    moth: k => { for (let i = 0; i < 5; i++) noise(0.04, { f: 300, q: 1, vol: 0.06 * k, at: i * 0.05 }); },
    fell: k => { tone(80, 0.3, { to: 45, vol: 0.4 * k }); noise(0.2, { type: "lowpass", f: 700, vol: 0.3 * k }); },
    checkpoint: k => { tone(660, 0.6, { vol: 0.08 * k }); tone(990, 0.8, { vol: 0.06 * k, at: 0.12 }); },
    win: k => [523, 659, 784, 1046].forEach((f, i) => tone(f, 1.2, { vol: 0.08 * k, at: i * 0.14 })),
  };

  // ---- recorded sounds (Stable Audio Open / Qwen3-TTS, picked 12-03 from audio/sfx_cand, see sfx_cand.html) ----
  // name -> AudioBuffer once decoded; until a file is loaded its synth sound above plays instead
  const FILES = ["hum_street", "hum_head", "lamp_on_1", "lamp_on_2", "flicker", "cool", "heartbeat", "near_1", "near_2", "near_3",
    "detect", "spotted", "lost_1", "lost_2", "lost_3", "lost_4", "shadow_step_1", "shadow_step_2", "kid_huh", "kid_hmm", "kid_pant",
    "kid_pant_2", "kid_huh_2", "kid_hmm_2", "kid_scared", "kid_hide", "kid_sigh"];
  const buf = {};
  function loadFiles() {
    for (const n of FILES) fetch("audio/sfx/" + n + ".mp3").then(r => r.arrayBuffer()).then(b => ac.decodeAudioData(b)).then(d => { buf[n] = d; }).catch(e => console.warn("sfx", n, e));
  }
  const pickOf = (names) => { const ok = [].concat(names).filter(n => buf[n]); return ok.length ? ok[Math.floor(Math.random() * ok.length)] : null; };
  // one-shot from a pool of files (random); false when none is loaded
  function playFile(names, vol, o) {
    o = o || {}; const n = pickOf(names); if (!n) return false;
    const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = buf[n]; s.playbackRate.value = o.rate || 1; g.gain.value = vol;
    s.connect(g); g.connect(o.out || bus.fx); s.start(ac.currentTime + (o.at || 0)); return true;
  }
  // endless layer from a pool: each clip crossfades into the next (random from the pool), so neither a clip's
  // own seam nor mp3 padding is heard; the level is the layer's gain L.g
  function filePool(names, out, xf) { const L = { g: ac.createGain(), names, next: 0, xf: xf || 0.8 }; L.g.gain.value = 0; L.g.connect(out); return L; }
  function tickPool(L) {   // every frame; schedules the next clip a little ahead of time
    if (ac.currentTime < L.next - 0.5) return false;
    const n = pickOf(L.names); if (!n) return false;
    const t = Math.max(ac.currentTime + 0.02, L.next), d = buf[n].duration, s = ac.createBufferSource(), e = ac.createGain();
    s.buffer = buf[n]; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(1, t + L.xf);
    e.gain.setValueAtTime(1, t + d - L.xf); e.gain.linearRampToValueAtTime(0, t + d);
    s.connect(e); e.connect(L.g); s.start(t); s.stop(t + d + 0.05); L.next = t + d - L.xf; return true;
  }
  let pools = null;
  const poolsOn = () => pools || (pools = { street: filePool(["hum_street"], bus.amb), head: filePool(["hum_head"], bus.amb),
    near: filePool(["near_1", "near_2", "near_3"], bus.amb, 1.2), steps: filePool(["shadow_step_1", "shadow_step_2"], bus.amb, 0.6) });
  let bpm = 75, heartNext = 0, hideNext = 0, scaredT = -99, sighT = -99, pantNext = 0, wasWinded = false, huhT = -99, stillT = 0, hmmT = -99;
  // events with a recorded sound: return true when it played, false to fall back to the synth one in S1
  const FX = {
    relight: k => playFile(["lamp_on_1", "lamp_on_2"], 0.7 * k), ignite: k => FX.relight(k), plant: k => FX.relight(k), shotlamp: k => FX.relight(k),
    lampout: k => playFile("flicker", 0.7 * k),
    spark: k => playFile("flicker", 0.5 * k, { rate: 1.1 }),
    off: k => { S1.off(k); playFile("cool", 0.5 * k, { at: 0.1 }); return true; },   // switch click (synth), then the lamp ticking as it cools
    heard: k => {   // a shadow perks up; the boy goes "huh?" (at most every 10 s)
      if (ac.currentTime - huhT > 10 && playFile(["kid_huh", "kid_huh_2"], 0.9, { out: bus.voice, at: 0.5 })) huhT = ac.currentTime;
      return playFile("detect", 0.8 * k);
    },
    spotted: k => {   // chase starts: the shriek, then the boy's frightened breath
      if (ac.currentTime - scaredT > 8 && playFile("kid_scared", 0.8, { out: bus.voice, at: 0.7 })) scaredT = ac.currentTime;
      return playFile("spotted", 0.9 * Math.max(k, 0.5));
    },
    lost: k => {   // the shadow gives up; the boy sighs with relief a moment later
      if (ac.currentTime - sighT > 15 && playFile("kid_sigh", 0.8, { out: bus.voice, at: 1.4 })) sighT = ac.currentTime;
      return playFile(["lost_1", "lost_2", "lost_3", "lost_4"], 0.8 * k);
    },
  };

  // distance falloff for events that carry a position (sim units are cm)
  function gainAt(g, e) {
    if (e.x === undefined || !g || !g.S || !g.S.pl) return 1;
    const d = Math.hypot(e.x - g.S.pl.x, e.y - g.S.pl.y);
    return Math.max(0.15, 1 - d / 2500);
  }
  function events(g, evs) {
    if (!ac || !evs) return;
    for (const e of evs) { const k = gainAt(g, e); if (FX[e.type] && FX[e.type](k)) continue; const f = S1[e.type]; if (f) f(k); }
  }

  // ---- steady layers and footsteps ----
  function frame(g, dt, on) {
    if (!ac) return;
    const P = poolsOn();
    if (!on || !g || !g.S) { set(loops.wind.g.gain, 0); set(loops.hum.g.gain, 0); set(loops.dread.g.gain, 0); for (const k in P) set(P[k].g.gain, 0); if (musicK) set(musicK.gain, 0, 0.8); return; }
    for (const k in P) tickPool(P[k]);
    if (music && music.paused) music.play().catch(() => {});
    const S = g.S, p = S.pl, L = window.Lab;
    set(loops.wind.g.gain, 0.16); set(loops.wind.f.frequency, 300 + 150 * Math.sin(S.t * 0.13) + 80 * Math.sin(S.t * 0.41));
    // nearest lit lamp
    let dl = 1e9; for (const l of g.lv.lamps || []) if (L && L.lampOn(g, l)) dl = Math.min(dl, Math.hypot(l.x - p.x, l.y - p.y));
    const lampNear = Math.max(0, 1 - dl / 800);
    // street lamp hum: only right under a lamp, quiet (12-03: the louder, wider one grated)
    const under = Math.max(0, 1 - dl / 500);
    if (buf.hum_street) { set(loops.hum.g.gain, 0); set(P.street.g.gain, 0.12 * under * under); } else set(loops.hum.g.gain, 0.14 * lampNear);
    set(P.head.g.gain, !p.off && !p.cover && !p.hide ? 0.07 : 0, 0.15);   // the boy's own head lamp, quiet and always there while lit
    // shadows: nearest awake one, louder when chasing
    let dc = 1e9, chase = false, walks = false, search = false;
    for (const c of S.crs || []) {
      if (c.mode === "gone") continue; const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < dc) { dc = d; walks = c.mode !== "stun"; } if (c.mode === "chase") chase = true; if (c.mode === "search") search = true;
    }
    const near = Math.max(0, 1 - dc / 1500);
    if (buf.near_1) { set(loops.dread.g.gain, 0); set(P.near.g.gain, (chase ? 0.35 : 0) + 0.55 * near * near, 0.4); }
    else { set(loops.dread.g.gain, (chase ? 0.22 : 0) + 0.18 * near * near, 0.4); set(loops.dread.fl.frequency, chase ? 260 : 160, 0.5); }
    set(P.steps.g.gain, walks ? 0.6 * near * near * (chase ? 1.3 : 1) : 0, 0.3);   // the shadow's own steps, only near
    // heart: heard only once a shadow has noticed the boy (chase, or searching after losing him), not for being near.
    // 12-03 (2nd): it starts at a calm resting beat (~75 bpm, "두근. 두근.") and only speeds up when actually chased
    // (~120, up to ~145 close) or while running/winded, so a chase stands out against it. It rises gradually and
    // settles slowly; after the danger it stays audible while still above ~95 bpm. Each beat is the recorded thump
    // played twice: lub, then a softer, higher dub ~0.3 s later (a little sooner when fast).
    const now = ac.currentTime, alert = chase || search;
    const tgt = Math.min(170, (chase ? 120 + 25 * near : 75) + (alert && p.running ? 15 : 0) + (p.winded ? 10 : 0));
    bpm += Math.max(-4 * dt, Math.min(12 * dt, tgt - bpm));
    const lv = Math.min(1, alert ? 0.45 + 0.55 * Math.max(0, (bpm - 75) / 70) : (bpm - 95) / 40);
    if (lv > 0.04 && buf.heartbeat && now >= heartNext) {
      const iv = 60 / bpm, dub = 0.32 - 0.08 * Math.min(1, (bpm - 80) / 90), v = 0.5 + 1.1 * lv;
      playFile("heartbeat", v); playFile("heartbeat", v * 0.65, { at: dub, rate: 1.12 });
      heartNext = Math.max(now, heartNext) + iv;
    } else if (lv <= 0.04) heartNext = now;
    // hiding with a shadow near: held, shaky breaths now and then
    if (p.hide && near > 0.1 && now >= hideNext) { if (playFile("kid_hide", 0.6, { out: bus.voice })) hideNext = now + 6 + Math.random() * 3; }
    // the boy: panting while winded (the red stamina bar); a little "hmm" after standing still a while, when nothing is near
    // panting: once when the bar turns red, then now and then (4-6 s) while it stays red (12-03: back-to-back panting grated)
    if (p.winded && !wasWinded) pantNext = now;
    wasWinded = p.winded;
    if (p.winded && now >= pantNext) { const n = pickOf(["kid_pant", "kid_pant_2"]); if (n) { const r = 0.93 + Math.random() * 0.12; playFile(n, 0.5, { out: bus.voice, rate: r }); pantNext = now + buf[n].duration / r + 2.5 + Math.random() * 2; } }
    stillT = p.moving || chase || near > 0.2 ? 0 : stillT + dt;
    if (stillT > 8 && now - hmmT > 40 && playFile(["kid_hmm", "kid_hmm_2"], 0.8, { out: bus.voice })) { hmmT = now; stillT = 0; }
    if (musicK) set(musicK.gain, chase ? 0.35 : 1, chase ? 0.3 : 1.5);
  }

  // one footfall; view3d calls this when a foot of the child's walk or run clip comes down on the ground
  function step(run) {
    if (!ac || ac.state !== "running") return;
    stepN++; const k = run ? 1 : 0.6, alt = stepN % 2 ? 1 : 0.88, o = bus.step;
    tone(95 * alt, 0.09, { to: 55, vol: 0.45 * k, out: o }); noise(0.08, { type: "lowpass", f: 900 * alt, vol: 0.55 * k, out: o }); noise(0.05, { f: 2800 * alt, q: 1.5, vol: 0.12 * k, at: 0.01, out: o });
  }
  function setMix(k, v) {
    MIX[k] = +v; localStorage.setItem("ashlight_sfxmix", JSON.stringify(MIX)); start();
    const n = k === "all" ? master : bus[k]; if (n) { n.gain.cancelScheduledValues(0); n.gain.value = MIX[k]; }
  }
  // slider row for a panel; oninput applies while dragging
  function sliders() {
    return Object.entries(MIXN).map(([k, t]) => `<label style="display:inline-flex;align-items:center;gap:6px;margin-right:10px">${t}<input type="range" min="0" max="100" value="${Math.round(MIX[k] * 100)}" style="width:90px" oninput="SFX.setMix('${k}', this.value / 100)"></label>`).join("");
  }
  // which of the two Suno tracks plays; buttons for the sound panel
  function setBgm(k) { if (!BGMS[k]) return; bgmK = k; localStorage.setItem("ashlight_bgm", k); if (music) { music.src = BGMS[k][1]; music.play().catch(() => {}); } }
  function bgmButtons() { return Object.entries(BGMS).map(([k, v]) => `<button class="${k === bgmK ? "cur" : ""}" onclick="SFX.setBgm('${k}'); this.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('cur', b === this))">${v[0]}</button>`).join(" "); }
  // voiced lines (Qwen3-TTS, audio/voice/<key>.mp3, listed in window.VOICES): one at a time, a new line cuts the last
  const vkey = (sp, text) => { let h = 0x811c9dc5; for (const c of sp + "|" + text) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
  let vcur = null, vlim = null;
  const VGAIN = { "감시카메라": 1.4 };
  function voice(sp, text) {
    if (vcur) { vcur.pause(); vcur = null; }
    if (!sp || !text || !window.VOICES) return;
    const k = vkey(sp, text); if (!VOICES[k]) return;
    start(); if (!ac) return;
    const a = new Audio("audio/voice/" + k + ".mp3"); a.crossOrigin = "anonymous";
    // per-speaker gain (the camera takes came out ~3 dB under the others), then a limiter so the boost can't clip
    if (!vlim) { vlim = ac.createDynamicsCompressor(); vlim.threshold.value = -3; vlim.knee.value = 0; vlim.ratio.value = 20; vlim.attack.value = 0.002; vlim.release.value = 0.1; vlim.connect(bus.voice); }
    const g = ac.createGain(); g.gain.value = VGAIN[sp] || 1; g.connect(vlim);
    ac.createMediaElementSource(a).connect(g); a.play().catch(() => {}); vcur = a;
  }
  window.SFX = { setBgm, bgmButtons, get bgm() { return bgmK; }, voice, vkey, events, frame, step, MIX, setMix, sliders, get dbg() { return { ac, master, bus, loops, buf, pools, bpm }; }, play(type) { start(); if (S1[type]) S1[type](1); } };
})();
