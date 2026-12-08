// 12-08: loading screen between a chapter card and play. The level build is quick, but the first render compiles the new
// shaders (0.8-2.5 s, the page stalls) and prop glbs may still be arriving; play used to pop in right after that stall.
// LOAD.run(fn): black screen with a bar -> fn() (the build) -> renderer.compile + one render -> wait for this level's prop
// files (TOWN.WAIT, at most 8 s) -> fade in. LOAD.busy is true until the fade is half done; story.js holds the sim meanwhile.
// The bar moves by a CSS transform transition, which the compositor keeps playing while the main thread is stalled.
(function () {
  const css = `
#ld{position:fixed;inset:0;z-index:60;background:#05060a;display:flex;flex-direction:column;align-items:center;justify-content:center;
  opacity:0;pointer-events:none;transition:opacity .6s ease;font-family:inherit;color:#c9c3b4}
#ld.on{opacity:1;pointer-events:auto}
#ld .t{font-size:15px;letter-spacing:.3em;margin-bottom:18px;opacity:.8}
#ld .b{width:min(360px,60vw);height:3px;background:#1d1f26;border-radius:2px;overflow:hidden}
#ld .f{height:100%;width:100%;background:linear-gradient(90deg,#8a6a2c,#f2c66a);transform-origin:0 50%;transform:scaleX(0)}
#ld .g{margin-top:14px;font-size:12px;opacity:.45;letter-spacing:.1em}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const el = document.createElement("div"); el.id = "ld";
  el.innerHTML = `<div class="t">불러오는 중</div><div class="b"><div class="f"></div></div><div class="g"></div>`;
  (document.body ? Promise.resolve() : new Promise(r => addEventListener("DOMContentLoaded", r))).then(() => document.body.appendChild(el));
  const bar = el.querySelector(".f"), note = el.querySelector(".g");
  const frame = () => new Promise(r => { requestAnimationFrame(() => r()); setTimeout(r, 60); });   // rAF is slow in a hidden tab
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let shown = 0;
  function to(v, sec) {   // move the bar to v (0..1) over sec seconds; never backwards
    v = Math.max(shown, Math.min(1, v)); shown = v;
    bar.style.transition = `transform ${sec}s cubic-bezier(.2,.7,.3,1)`; bar.style.transform = `scaleX(${v})`;
  }
  const LOAD = window.LOAD = {
    busy: false,
    async run(fn) {
      if (LOAD.busy) return;
      LOAD.busy = true; shown = 0; const tStart = performance.now();
      bar.style.transition = "none"; bar.style.transform = "scaleX(0)"; note.textContent = "";
      el.style.transition = "none"; el.classList.add("on"); void el.offsetWidth; el.style.transition = "";
      to(0.15, 0.3); await frame(); await frame();
      try { fn(); } catch (e) { console.error(e); }
      to(0.35, 0.3); note.textContent = "장면을 준비하는 중"; await frame(); await frame();
      to(0.8, 2.2);   // keeps moving while compile stalls the page
      await frame();
      try { const V = window.V3; if (V && V.renderer && V.scene && V.cam) V.renderer.compile(V.scene, V.cam); if (V && V.render) V.render(); } catch (e) { console.warn(e); }
      const W = window.TOWN && TOWN.WAIT, n0 = W ? W.length : 0, t0 = performance.now();
      if (n0) note.textContent = "소품을 놓는 중";
      while (W && W.length && performance.now() - t0 < 8000) { to(0.8 + 0.15 * (1 - W.length / n0), 0.3); await wait(100); }
      const left = 1200 - (performance.now() - tStart);   // a screen that only blinks reads as a glitch
      to(1, Math.max(0.35, left / 1000)); note.textContent = ""; await wait(Math.max(420, left + 80));
      el.classList.remove("on");
      await wait(300); LOAD.busy = false;
    }
  };
})();
