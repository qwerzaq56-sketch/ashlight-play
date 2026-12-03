// Skinned Gaussian splats for three.js r128 (the story game's version), 4 bones per splat, linear blend.
// Not Spark: Spark needs three >= 0.180. This draws inside the game's own scene, so walls, cars and fog work on it.
//   const ss = await SkinSplat.load("rig_splats.bin");          // 'SKS1' file from make_rig_web.py / make_splats.py
//   const obj = ss.attach(scene, skinnedMesh);                  // follows that SkinnedMesh's skeleton
//   each frame, after the mixer and before renderer.render:  obj.userData.update(camera, renderer)
// Splat data lives in float textures read by index; the draw order is one instanced attribute, refreshed by a
// worker that skins the centres on the CPU and counting-sorts them by depth (one or two frames behind).
(function () {
"use strict";
const T = THREE;
// quantized files from make_quant.py ('SKQ1' splats, 'SKQT' surface stretch, 'SKQE' emission) are turned back into the
// original layout ('SKS1' / 'SKT1' / 'SKE1'), so the readers below stay as they are. Other files pass through.
function dequant(buf) {
  const tag = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  const u16 = (o, n) => new Uint16Array(buf.slice(o, o + n * 2)), u8 = (o, n) => new Uint8Array(buf, o, n);
  const head = (t, ints, bytes) => { const out = new ArrayBuffer(bytes); new Uint8Array(out).set([...t].map(c => c.charCodeAt(0))); new Uint32Array(out, 4, ints.length).set(ints); return out; };
  if (tag === "SKQ1") {
    const N = new Uint32Array(buf, 4, 1)[0], f = new Float32Array(buf.slice(8, 40)), lo = f.slice(0, 3), hi = f.slice(3, 6), slo = f[6], shi = f[7];
    let o = 40; const pq = u16(o, N * 3); o += N * 6; const sq = u8(o, N * 3); o += N * 3; const qq = u8(o, N * 4); o += N * 4; const rest = u8(o, N * 12);
    const out = head("SKS1", [N], 8 + N * 52), pos = new Float32Array(out, 8, N * 3), scl = new Float32Array(out, 8 + N * 12, N * 3), qua = new Float32Array(out, 8 + N * 24, N * 4), r = new Uint8Array(out, 8 + N * 40, N * 12);
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = pq[k * N + i] / 65535 * (hi[k] - lo[k]) + lo[k]; scl[i * 3 + k] = Math.exp(sq[k * N + i] / 255 * (shi - slo) + slo); }
      let x = qq[i] / 127.5 - 1, y = qq[N + i] / 127.5 - 1, z = qq[2 * N + i] / 127.5 - 1, w = qq[3 * N + i] / 127.5 - 1; const l = Math.hypot(x, y, z, w) || 1;
      qua[i * 4] = x / l; qua[i * 4 + 1] = y / l; qua[i * 4 + 2] = z / l; qua[i * 4 + 3] = w / l;
      for (let k = 0; k < 12; k++) r[i * 12 + k] = rest[k * N + i];
    }
    return out;
  }
  if (tag === "SKQT") {
    const [N, nv] = new Uint32Array(buf, 4, 2), f = new Float32Array(buf.slice(12, 36)), lo = f.slice(0, 3), hi = f.slice(3, 6);
    let o = 36; const vq = u16(o, nv * 3); o += nv * 6; const vjw = u8(o, nv * 8); o += nv * 8; const c3 = u8(o, N * 9); o += N * 9; const bq = u16(o, N * 3);
    const out = head("SKT1", [N, nv], 12 + nv * 20 + N * 60);
    let p = 12; const V = new Float32Array(out, p, nv * 3); p += nv * 12; const JW = new Uint8Array(out, p, nv * 8); p += nv * 8;
    const C = new Uint32Array(out, p, N * 3); p += N * 12; const Di = new Float32Array(out, p, N * 9); p += N * 36; const Ba = new Float32Array(out, p, N * 3);
    for (let v = 0; v < nv; v++) { for (let k = 0; k < 3; k++) V[v * 3 + k] = vq[k * nv + v] / 65535 * (hi[k] - lo[k]) + lo[k]; for (let k = 0; k < 8; k++) JW[v * 8 + k] = vjw[k * nv + v]; }
    for (let i = 0; i < N; i++) {
      for (let c = 0; c < 3; c++) C[i * 3 + c] = c3[(c * 3) * N + i] | c3[(c * 3 + 1) * N + i] << 8 | c3[(c * 3 + 2) * N + i] << 16;
      for (let k = 0; k < 3; k++) Ba[i * 3 + k] = bq[k * N + i] / 65535;
      // the rest frame, as make_rig_tri.py: Dm = [e1 e2 n] (columns), stored as Dm^-1 row-major; degenerate or huge = all zero
      const a = C[i * 3] * 3, b = C[i * 3 + 1] * 3, d = C[i * 3 + 2] * 3;
      const e1 = [V[b] - V[a], V[b + 1] - V[a + 1], V[b + 2] - V[a + 2]], e2 = [V[d] - V[a], V[d + 1] - V[a + 1], V[d + 2] - V[a + 2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], ln = Math.hypot(...n);
      if (!(ln > 1e-9)) continue;
      const m = [e1[0], e2[0], n[0] / ln, e1[1], e2[1], n[1] / ln, e1[2], e2[2], n[2] / ln];   // row-major
      const c00 = m[4] * m[8] - m[5] * m[7], c01 = m[5] * m[6] - m[3] * m[8], c02 = m[3] * m[7] - m[4] * m[6], det = m[0] * c00 + m[1] * c01 + m[2] * c02;
      if (!det) continue;
      const inv = [c00, m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], c01, m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], c02, m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]].map(x => x / det);
      if (inv.some(x => Math.abs(x) > 1e5)) continue;
      for (let k = 0; k < 9; k++) Di[i * 9 + k] = inv[k];
    }
    return out;
  }
  if (tag === "SKQE") {
    const N = new Uint32Array(buf, 4, 1)[0], mx = new Float32Array(buf.slice(8, 12))[0], eq = u16(12, N * 3);
    const out = head("SKE1", [N], 8 + N * 12), e = new Float32Array(out, 8, N * 3);
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) e[i * 3 + k] = eq[k * N + i] / 65535 * mx;
    return out;
  }
  return buf;
}

const VS = `
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 modelViewMatrix, projectionMatrix, modelMatrix;
// relight: baked colour x (dark + gain * sum of nearby point lights, r128 legacy falloff), capped at lmax.
// lPos: world xyz + cutoff distance; lCol: colour*intensity + decay
uniform vec4 lPos[8], lCol[8];
uniform int nL;
uniform int lSelf;  // index of the child's own lamp in lPos (-1 none): left out of the glass highlight
uniform vec3 lk;   // dark, gain, lmax
uniform vec3 lkT;  // colour of the dark base (ambient), luminance 1 (white = as before)
uniform float lsat; // saturation of the summed light colour (1 = as the lights are, 0 = white of the same luminance)
uniform sampler2D tA, tB, tC, tD, tBI, tWT, tBone, tE;
// surface stretch (optional, rig_tri.bin): mesh vertices (tV pos, tVJ joints, tVW weights) and per splat its triangle
// (tT: corner ids + good flag) and the rest frame inverse (tF0..2 = rows of Dm^-1). stretch: 0 off .. 1 full;
// sk: clamp of the stretch's diagonal (lo, hi) and of its shear (|off-diagonal|)
uniform sampler2D tV, tVJ, tVW, tT, tF0, tF1, tF2, tBa;
uniform float stretch;
uniform vec3 sk;
// sm.x: 1 = the centre follows the triangle too (posed barycentric point + F * rest offset, as the rig does; needs tBa)
// sm.y: 1 = clamp the stretch's singular values to [sm.z, sm.w] (the rig's pos/shape clamp), 0 = per-element clamp sk
uniform vec4 sm;
uniform vec2 ek;   // emission: gain (soft: 1 - exp(-e * gain)), on/off 0..1 (follows the game's lamp)
uniform vec4 ecC, ecE;   // picked glow colours: ecC.rgb middle, ecC.w 1 = use them; ecE.rgb shell, ecE.w shell brightness
uniform vec2 eo;
uniform vec4 gC;   // bulb glass sphere in rest space: centre xyz, radius w (0 = no glass)
uniform vec4 gG;   // glass look: x rim (fresnel) brightness, y highlight brightness, z face-on opacity (1 = as is), w highlight sharpness
uniform float gKr; // the same for the rim (edge reflection)
uniform float gK;  // how strongly the street lamps reaching the bulb light the highlight (1 = as their light, capped at full)
uniform vec3 gL;   // highlight light direction in view space (fixed to the camera, so the spot slides over the glass as the head turns)   // lamp off look of the glowing splats: brightness kept, share pulled to grey (1, 0 = unchanged); blended out by ek.y
uniform int texW;
uniform vec2 viewport, focal;
in vec3 position;
in float order;
out vec4 vCol; out vec2 vPos; out float vDepth;
mat4 bone(int i) { return mat4(texelFetch(tBone, ivec2(0, i), 0), texelFetch(tBone, ivec2(1, i), 0), texelFetch(tBone, ivec2(2, i), 0), texelFetch(tBone, ivec2(3, i), 0)); }
vec3 skinV(int v) {
  ivec2 q = ivec2(v % texW, v / texW);
  vec4 p = texelFetch(tV, q, 0), w = texelFetch(tVW, q, 0); ivec4 j = ivec4(texelFetch(tVJ, q, 0) + 0.5);
  return ((w.x * bone(j.x) + w.y * bone(j.y) + w.z * bone(j.z) + w.w * bone(j.w)) * vec4(p.xyz, 1.0)).xyz;
}
// eigen of a symmetric 3x3 (Jacobi sweeps): A = V diag(d) V^T
void eigSym(mat3 A, out mat3 V, out vec3 d) {
  V = mat3(1.0);
  for (int sw = 0; sw < 5; sw++) for (int k = 0; k < 3; k++) {
    int p = k == 2 ? 1 : 0, q = k == 0 ? 1 : 2;
    float apq = A[q][p];
    if (abs(apq) < 1e-14) continue;
    float th = 0.5 * (A[q][q] - A[p][p]) / apq;
    float t = th == 0.0 ? 1.0 : sign(th) / (abs(th) + sqrt(th * th + 1.0));
    float c = inversesqrt(t * t + 1.0), s = t * c;
    mat3 J = mat3(1.0); J[p][p] = c; J[q][q] = c; J[q][p] = s; J[p][q] = -s;
    A = transpose(J) * A * J; V = V * J;
  }
  d = vec3(A[0][0], A[1][1], A[2][2]);
}
// G with its singular values clamped to [lo, hi]: G V diag(clamp(s)/s) V^T
mat3 clampSV(mat3 G, float lo, float hi) {
  mat3 V; vec3 d; eigSym(transpose(G) * G, V, d);
  vec3 s = sqrt(max(d, vec3(0.0))), g;
  for (int k = 0; k < 3; k++) g[k] = s[k] > 1e-9 ? clamp(s[k], lo, hi) / s[k] : 1.0;
  return G * V * mat3(g.x, 0.0, 0.0, 0.0, g.y, 0.0, 0.0, 0.0, g.z) * transpose(V);
}
void main() {
  int id = int(order + 0.5);
  ivec2 uv = ivec2(id % texW, id / texW);
  vec4 A = texelFetch(tA, uv, 0), B = texelFetch(tB, uv, 0), C = texelFetch(tC, uv, 0), D = texelFetch(tD, uv, 0);
  vec4 bw = texelFetch(tWT, uv, 0); ivec4 bi = ivec4(texelFetch(tBI, uv, 0) + 0.5);
  mat4 M = bw.x * bone(bi.x) + bw.y * bone(bi.y) + bw.z * bone(bi.z) + bw.w * bone(bi.w);
  vec4 sp = M * vec4(A.xyz, 1.0);
  mat3 S = mat3(B.x, B.y, B.z, B.y, B.w, C.x, B.z, C.x, C.y);
  mat3 R = mat3(M);
  if (stretch > 0.0) {
    vec4 tt = texelFetch(tT, uv, 0);
    if (tt.w > 0.5) {
      ivec3 ci = ivec3(tt.xyz + 0.5);
      vec3 pa = skinV(ci.x), pb = skinV(ci.y), pc = skinV(ci.z), e1 = pb - pa, e2 = pc - pa;
      mat3 Ds = mat3(e1, e2, normalize(cross(e1, e2)));
      mat3 Dinv = transpose(mat3(texelFetch(tF0, uv, 0).xyz, texelFetch(tF1, uv, 0).xyz, texelFetch(tF2, uv, 0).xyz));
      mat3 G = transpose(R) * (Ds * Dinv);          // the surface's stretch in the rest frame (F = R G)
      if (sm.y > 0.5) G = clampSV(G, sm.z, sm.w);
      else for (int c = 0; c < 3; c++) for (int r = 0; r < 3; r++)
        G[c][r] = c == r ? clamp(G[c][r], sk.x, sk.y) : clamp(G[c][r], -sk.z, sk.z);
      R = R * ((1.0 - stretch) * mat3(1.0) + stretch * G);
      if (sm.x > 0.5) {
        vec3 ba = texelFetch(tBa, uv, 0).xyz;
        ivec2 qa = ivec2(ci.x % texW, ci.x / texW), qb = ivec2(ci.y % texW, ci.y / texW), qc = ivec2(ci.z % texW, ci.z / texW);
        vec3 r0 = ba.x * texelFetch(tV, qa, 0).xyz + ba.y * texelFetch(tV, qb, 0).xyz + ba.z * texelFetch(tV, qc, 0).xyz;
        vec3 pt = ba.x * pa + ba.y * pb + ba.z * pc + R * (A.xyz - r0);
        sp = vec4(mix(sp.xyz, pt, stretch), 1.0);
      }
    }
  }
  vec4 cam = modelViewMatrix * sp;
  float tz = -cam.z;
  if (tz < 0.05) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  mat3 W = mat3(modelViewMatrix) * R;
  mat3 Sv = W * S * transpose(W);
  // projection Jacobian (rows du, dv), camera looks down -z
  vec3 j0 = vec3(focal.x / tz, 0.0, focal.x * cam.x / (tz * tz));
  vec3 j1 = vec3(0.0, focal.y / tz, focal.y * cam.y / (tz * tz));
  vec3 s0 = Sv * j0, s1 = Sv * j1;
  float a = dot(j0, s0) + 0.3, b = dot(j0, s1), c = dot(j1, s1) + 0.3;
  float mid = 0.5 * (a + c), rad = length(vec2(0.5 * (a - c), b));
  float l1 = mid + rad, l2 = max(mid - rad, 0.1);
  vec2 v1 = abs(b) < 1e-9 ? (a >= c ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) : normalize(vec2(b, l1 - a));
  vec2 v2 = vec2(-v1.y, v1.x);
  float r1 = min(3.0 * sqrt(l1), 1024.0), r2 = min(3.0 * sqrt(l2), 1024.0);
  vec4 clip = projectionMatrix * cam;
  vec2 off = position.x * r1 * v1 + position.y * r2 * v2;
  clip.xy += off * 2.0 / viewport * clip.w;
  gl_Position = clip;
  vPos = position.xy * 3.0;
  vec3 wp = (modelMatrix * sp).xyz, L = vec3(0.0), Le = vec3(0.0);   // Le: other lamps only (street lamps), for the glass highlight
  for (int i = 0; i < 8; i++) {
    if (i >= nL) break;
    float d = distance(wp, lPos[i].xyz);
    vec3 li = lCol[i].rgb * pow(clamp(1.0 - d / lPos[i].w, 0.0, 1.0), lCol[i].w);
    L += li;
    if (i != lSelf) Le += li;
  }
  L = mix(vec3(dot(L, vec3(0.2126, 0.7152, 0.0722))), L, lsat);
  vec3 k = min(lk.x * lkT + lk.y * L, vec3(lk.z));
  vec4 eT = texelFetch(tE, uv, 0);
  vec3 e = eT.rgb;
  if (ecC.w > 0.5) {   // keep the glow's brightness, take its colour from the picks (each normalised to luminance 1)
    const vec3 W709 = vec3(0.2126, 0.7152, 0.0722);
    vec3 cm = ecC.rgb / max(dot(ecC.rgb, W709), 1e-3), cs = ecE.rgb / max(dot(ecE.rgb, W709), 1e-3);
    e = dot(e, W709) * mix(cm, cs, eT.a) * mix(1.0, ecE.w, eT.a);
  }
  vec3 c0 = vec3(C.zw, D.x);
  if (max(e.r, max(e.g, e.b)) > 1e-4) {
    vec3 cOff = mix(c0, vec3(dot(c0, vec3(0.2126, 0.7152, 0.0722))), eo.y) * eo.x;   // grey of the same luminance
    c0 = mix(cOff, c0, clamp(ek.y, 0.0, 1.0));
  }
  vec3 col = c0 * k + (1.0 - exp(-e * ek.x)) * ek.y;
  float alpha = A.w;
  if (gC.w > 0.0) {   // fake glass on the bulb's shell (glowing or not): sphere normal from the bulb centre, nothing below the neck line
    float rr = distance(A.xyz, gC.xyz) / gC.w;
    float g = smoothstep(0.55, 0.8, rr) * (1.0 - smoothstep(1.1, 1.3, rr)) * smoothstep(-0.75, -0.55, (A.y - gC.y) / gC.w);
    if (g > 0.0) {
      vec3 cS = (M * vec4(gC.xyz, 1.0)).xyz;
      vec3 nV = normalize(mat3(modelViewMatrix) * (sp.xyz - cS)), vV = normalize(-cam.xyz);
      float nd = abs(dot(nV, vV)), fr = pow(1.0 - nd, 3.0);
      float hi = pow(max(dot(nV, normalize(normalize(gL) + vV)), 0.0), gG.w < 0.0 ? 10.0 : gG.w);
      // highlight: the white one as before, plus the street lamps' colour as strong as they reach the bulb (child's own lamp left out)
      const vec3 W7 = vec3(0.2126, 0.7152, 0.0722);
      float le = dot(Le, W7);
      vec3 lC = lk.y > 0.0 ? Le / max(le, 1e-4) * lk.y * le : vec3(0.0);   // street-lamp light at this splat, lamp colour
      vec3 hC = vec3(1.0) + lC * min(gK, 8.0 / max(lk.y * le, 1e-4));
      vec3 rC = vec3(0.85, 0.92, 1.0) + lC * min(gKr, 8.0 / max(lk.y * le, 1e-4));
      col += g * (gG.x * fr * rC + gG.y * hi * hC);
      if (gG.w < 0.0) col = gG.w < -1.5 ? vec3(g, hi, fr) : nV * 0.5 + 0.5;   // debug: -1 view normal, -2 (mask, highlight, rim)
      alpha *= mix(1.0, mix(gG.z, 1.0, fr), g);   // see-through face-on, solid at the edge
    }
  }
  vCol = vec4(col, alpha);
  vDepth = tz;
}`;
const FS = `
precision highp float;
uniform vec3 fogColor, tint;
uniform float fogNear, fogFar;
in vec4 vCol; in vec2 vPos; in float vDepth;
out vec4 outColor;
void main() {
  float a = vCol.a * exp(-0.5 * dot(vPos, vPos));
  if (a < 1.0 / 255.0) discard;
  vec3 col = vCol.rgb * tint;
  col = mix(col, fogColor, smoothstep(fogNear, fogFar, vDepth));
  outColor = vec4(col, a);
}`;

// depth sort in a worker: skin the centres with the 4 bones, quantise view depth to 16 bits, counting sort far -> near
const SORT = `
function sortDepth(C, BI, WT, N, B, r, order) {   // B: 12 per bone (3x4 row-major, mesh space); r: view-depth row of modelView
  const nb = B.length / 12, R = new Float32Array(nb * 4);
  for (let i = 0; i < nb; i++) for (let k = 0; k < 4; k++) R[i * 4 + k] = r[0] * B[i * 12 + k] + r[1] * B[i * 12 + 4 + k] + r[2] * B[i * 12 + 8 + k] + (k === 3 ? r[3] : 0);
  const d = new Float32Array(N); let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < N; i++) {
    const x = C[i * 3], y = C[i * 3 + 1], z = C[i * 3 + 2]; let s = 0;
    for (let k = 0; k < 4; k++) { const w = WT[i * 4 + k]; if (!w) continue; const o = BI[i * 4 + k] * 4; s += w * (R[o] * x + R[o + 1] * y + R[o + 2] * z + R[o + 3]); }
    d[i] = s; if (s < lo) lo = s; if (s > hi) hi = s;
  }
  const K = 65536, cnt = new Uint32Array(K), q = new Uint16Array(N), sc = (K - 1) / Math.max(hi - lo, 1e-9);
  for (let i = 0; i < N; i++) { const v = ((d[i] - lo) * sc) | 0; q[i] = v; cnt[v]++; }   // camera space z: more negative = farther
  for (let i = 1; i < K; i++) cnt[i] += cnt[i - 1];
  for (let i = N - 1; i >= 0; i--) order[--cnt[q[i]]] = i;   // ascending z = far first
  return order;
}`;
const WORKER = SORT + `
let C, BI, WT, N;
onmessage = e => {
  const m = e.data;
  if (m.init) { C = m.C; BI = m.BI; WT = m.WT; N = m.N; return; }
  const t0 = performance.now(), order = sortDepth(C, BI, WT, N, m.B, m.row, m.out);
  postMessage({ order, ms: performance.now() - t0 }, [order.buffer]);
};`;
const sortDepth = new Function(SORT + "\nreturn sortDepth;")();

function tex(data, W, H) {
  const t = new T.DataTexture(data, W, H, T.RGBAFormat, T.FloatType);
  t.minFilter = t.magFilter = T.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
}

let _blank = null;
function blankE() { return _blank || (_blank = tex(new Float32Array(4), 1, 1)); }
// optional per-splat emission ('SKE1' from make_emis_web.py), same order as the splats
async function loadEmis(ss, url) {
  const buf = dequant(await (await fetch(url)).arrayBuffer()), N = new Uint32Array(buf, 4, 1)[0];
  if (N !== ss.N) throw new Error("emission count " + N + " != splats " + ss.N);
  const e = new Float32Array(buf, 8, N * 3), E = new Float32Array(ss.W * ss.H * 4);
  for (let i = 0; i < N; i++) { E[i * 4] = e[i * 3]; E[i * 4 + 1] = e[i * 3 + 1]; E[i * 4 + 2] = e[i * 3 + 2]; }
  // alpha: where the splat sits in the glow, 0 = the bright middle, 1 = the shell (rest pose, luminance-weighted centre)
  const lum = i => 0.2126 * e[i * 3] + 0.7152 * e[i * 3 + 1] + 0.0722 * e[i * 3 + 2], P = ss.pos, gi = [];
  let cx = 0, cy = 0, cz = 0, sw = 0;
  for (let i = 0; i < N; i++) { const l = lum(i); if (Math.max(e[i * 3], e[i * 3 + 1], e[i * 3 + 2]) > 1e-4) { gi.push(i); cx += P[i * 3] * l; cy += P[i * 3 + 1] * l; cz += P[i * 3 + 2] * l; sw += l; } }
  if (gi.length) {
    cx /= sw; cy /= sw; cz /= sw;
    const d = gi.map(i => Math.hypot(P[i * 3] - cx, P[i * 3 + 1] - cy, P[i * 3 + 2] - cz)), ds = d.slice().sort((a, b) => a - b);
    const d0 = ds[Math.floor(ds.length * 0.05)], d1 = ds[Math.floor(ds.length * 0.4)];
    gi.forEach((i, k) => { const t = Math.min(1, Math.max(0, (d[k] - d0) / Math.max(d1 - d0, 1e-6))); E[i * 4 + 3] = t * t * (3 - 2 * t); });
    // the glass sphere for the fake glass look: middle of the glow's box (the brightness-weighted centre sits low, on the filament)
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const i of gi) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
    const gc = lo.map((v, k) => (v + hi[k]) / 2), gd = gi.map(i => Math.hypot(P[i * 3] - gc[0], P[i * 3 + 1] - gc[1], P[i * 3 + 2] - gc[2])).sort((a, b) => a - b);
    ss.glass = [...gc, gd[Math.floor(gd.length * 0.95)]];
  }
  ss.texE = tex(E, ss.W, ss.H);
}
// optional surface stretch data ('SKT1' from make_rig_tri.py), same splat order
async function loadTri(ss, url) {
  const buf = dequant(await (await fetch(url)).arrayBuffer()), u = new Uint32Array(buf, 4, 2), N = u[0], nv = u[1];
  if (N !== ss.N) throw new Error("triangle data count " + N + " != splats " + ss.N);
  let o = 12;
  const vp = new Float32Array(buf, o, nv * 3); o += nv * 12;
  const vj = new Uint8Array(buf, o, nv * 4); o += nv * 4;
  const vw = new Uint8Array(buf, o, nv * 4); o += nv * 4;
  const cr = new Uint32Array(buf, o, N * 3); o += N * 12;
  const di = new Float32Array(buf, o, N * 9); o += N * 36;
  const ba = buf.byteLength >= o + N * 12 ? new Float32Array(buf, o, N * 3) : null;
  const W = ss.W, VH = Math.ceil(nv / W), VS = W * VH * 4, S = W * ss.H * 4;
  const P = new Float32Array(VS), J = new Float32Array(VS), Wt = new Float32Array(VS);
  for (let v = 0; v < nv; v++) for (let k = 0; k < 4; k++) { P[v * 4 + k] = k < 3 ? vp[v * 3 + k] : 1; J[v * 4 + k] = vj[v * 4 + k]; Wt[v * 4 + k] = vw[v * 4 + k] / 255; }
  const Ba = new Float32Array(S), Tt = new Float32Array(S), F0 = new Float32Array(S), F1 = new Float32Array(S), F2 = new Float32Array(S);
  for (let i = 0; i < N; i++) {
    let any = 0; for (let k = 0; k < 9; k++) any |= di[i * 9 + k] !== 0;
    Tt[i * 4] = cr[i * 3]; Tt[i * 4 + 1] = cr[i * 3 + 1]; Tt[i * 4 + 2] = cr[i * 3 + 2]; Tt[i * 4 + 3] = any ? 1 : 0;
    if (ba) for (let k = 0; k < 3; k++) Ba[i * 4 + k] = ba[i * 3 + k];
    for (let k = 0; k < 3; k++) { F0[i * 4 + k] = di[i * 9 + k]; F1[i * 4 + k] = di[i * 9 + 3 + k]; F2[i * 4 + k] = di[i * 9 + 6 + k]; }
  }
  ss.texTri = { tV: tex(P, W, VH), tVJ: tex(J, W, VH), tVW: tex(Wt, W, VH), tT: tex(Tt, W, ss.H), tF0: tex(F0, W, ss.H), tF1: tex(F1, W, ss.H), tF2: tex(F2, W, ss.H), tBa: tex(Ba, W, ss.H) };
  ss.hasBary = !!ba;
}
async function load(url) {
  const buf = dequant(await (await fetch(url)).arrayBuffer());
  const N = new Uint32Array(buf, 4, 1)[0];
  let o = 8;
  const pos = new Float32Array(buf, o, N * 3); o += N * 12;
  const scl = new Float32Array(buf, o, N * 3); o += N * 12;
  const qua = new Float32Array(buf, o, N * 4); o += N * 16;
  const rgba = new Uint8Array(buf, o, N * 4); o += N * 4;
  const bones = new Uint8Array(buf, o, N * 4); o += N * 4;
  const wts = new Uint8Array(buf, o, N * 4);
  const W = 2048, H = Math.ceil(N / W), S = W * H * 4;
  const A = new Float32Array(S), B = new Float32Array(S), C = new Float32Array(S), D = new Float32Array(S), BI = new Float32Array(S), WT = new Float32Array(S);
  const wF = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const x = qua[i * 4], y = qua[i * 4 + 1], z = qua[i * 4 + 2], w = qua[i * 4 + 3];
    const R = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
               2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
               2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
    const s0 = scl[i * 3] ** 2, s1 = scl[i * 3 + 1] ** 2, s2 = scl[i * 3 + 2] ** 2;
    const cv = (r, c) => R[r * 3] * R[c * 3] * s0 + R[r * 3 + 1] * R[c * 3 + 1] * s1 + R[r * 3 + 2] * R[c * 3 + 2] * s2;
    const j = i * 4;
    A[j] = pos[i * 3]; A[j + 1] = pos[i * 3 + 1]; A[j + 2] = pos[i * 3 + 2]; A[j + 3] = rgba[j + 3] / 255;
    B[j] = cv(0, 0); B[j + 1] = cv(0, 1); B[j + 2] = cv(0, 2); B[j + 3] = cv(1, 1);
    C[j] = cv(1, 2); C[j + 1] = cv(2, 2); C[j + 2] = rgba[j] / 255; C[j + 3] = rgba[j + 1] / 255;
    D[j] = rgba[j + 2] / 255;
    for (let k = 0; k < 4; k++) { BI[j + k] = bones[j + k]; WT[j + k] = wF[j + k] = wts[j + k] / 255; }
  }
  return { N, W, H, pos, bones, wF, tex: { tA: tex(A, W, H), tB: tex(B, W, H), tC: tex(C, W, H), tD: tex(D, W, H), tBI: tex(BI, W, H), tWT: tex(WT, W, H) }, attach: null };
}

function attach(ss, scene, skinned) {
  const N = ss.N, nb = skinned.skeleton.bones.length;
  const boneData = new Float32Array(4 * nb * 4), tBone = new T.DataTexture(boneData, 4, nb, T.RGBAFormat, T.FloatType);
  tBone.minFilter = tBone.magFilter = T.NearestFilter; tBone.generateMipmaps = false;
  const geo = new T.InstancedBufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const ord = new Float32Array(N); for (let i = 0; i < N; i++) ord[i] = i;
  const orderAttr = new T.InstancedBufferAttribute(ord, 1); orderAttr.setUsage(T.DynamicDrawUsage);
  geo.setAttribute("order", orderAttr); geo.instanceCount = N;
  const mat = new T.RawShaderMaterial({
    glslVersion: T.GLSL3, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, depthTest: true,
    uniforms: Object.assign({ tBone: { value: tBone }, texW: { value: ss.W }, viewport: { value: new T.Vector2(1, 1) }, focal: { value: new T.Vector2(1, 1) },
      fogColor: { value: new T.Color(0, 0, 0) },
      lPos: { value: Array.from({ length: 8 }, () => new T.Vector4()) }, lCol: { value: Array.from({ length: 8 }, () => new T.Vector4()) },
      nL: { value: 0 }, lk: { value: new T.Vector3(1, 0, 1) }, lkT: { value: new T.Vector3(1, 1, 1) }, lSelf: { value: -1 }, gK: { value: 1 }, gKr: { value: 0 }, lsat: { value: 1 },
      tE: { value: ss.texE || blankE() },
      stretch: { value: ss.texTri ? 1 : 0 }, sk: { value: new T.Vector3(0.6, 2.0, 0.8) }, sm: { value: new T.Vector4(0, 0, 0.6, 2.2) }, ek: { value: new T.Vector2(0, 0) }, eo: { value: new T.Vector2(1, 0) }, ecC: { value: new T.Vector4(1, 1, 1, 0) }, ecE: { value: new T.Vector4(1, 1, 1, 1) }, gC: { value: new T.Vector4(...(ss.glass || [0, 0, 0, 0])) }, gG: { value: new T.Vector4(0, 0, 1, 40) }, gL: { value: new T.Vector3(-0.5, 0.6, 0.6) }, fogNear: { value: 1e6 }, fogFar: { value: 2e6 }, tint: { value: new T.Color(1, 1, 1) } },
      Object.fromEntries(Object.entries(ss.tex).map(([k, v]) => [k, { value: v }])),
      Object.fromEntries(["tV", "tVJ", "tVW", "tT", "tF0", "tF1", "tF2", "tBa"].map(k => [k, { value: (ss.texTri && ss.texTri[k]) || blankE() }]))),
  });
  const obj = new T.Mesh(geo, mat);
  obj.frustumCulled = false; obj.matrixAutoUpdate = false; obj.renderOrder = 10;   // after the scene's transparent bits (lamp rings); the hook puts the game's glass shell at 11
  scene.add(obj);
  // sort worker
  const wk = new Worker(URL.createObjectURL(new Blob([WORKER], { type: "text/javascript" })));
  wk.postMessage({ init: true, C: ss.pos.slice(), BI: ss.bones.slice(), WT: ss.wF.slice(), N });
  let busy = false, spare = new Uint32Array(N);
  const st = { sortMs: 0, sorts: 0, boneMs: 0, frame: 0, lights: [] };
  const lights = [], tmpV = new T.Vector3();
  wk.onmessage = e => {
    const o = e.data.order; for (let i = 0; i < N; i++) ord[i] = o[i];
    orderAttr.needsUpdate = true; spare = o; busy = false; st.sortMs = e.data.ms; st.sorts++;
  };
  const D = new T.Matrix4(), BM = new T.Matrix4(), MV = new T.Matrix4(), B12 = new Float32Array(nb * 12), sz = new T.Vector2();
  obj.userData.stats = st; obj.userData.mat = mat;
  obj.userData.dispose = () => { wk.terminate(); scene.remove(obj); geo.dispose(); mat.dispose(); tBone.dispose(); };
  obj.userData.update = (camera, renderer) => {
    const t0 = performance.now(), sk = skinned.skeleton;
    for (let i = 0; i < nb; i++) {
      BM.multiplyMatrices(sk.bones[i].matrixWorld, sk.boneInverses[i]);
      D.multiplyMatrices(skinned.bindMatrixInverse, BM).multiply(skinned.bindMatrix);
      const e = D.elements;
      for (let k = 0; k < 16; k++) boneData[i * 16 + k] = e[k];   // column-major = 4 texels per bone, one column each
      const m = i * 12;
      B12[m] = e[0]; B12[m + 1] = e[4]; B12[m + 2] = e[8]; B12[m + 3] = e[12];
      B12[m + 4] = e[1]; B12[m + 5] = e[5]; B12[m + 6] = e[9]; B12[m + 7] = e[13];
      B12[m + 8] = e[2]; B12[m + 9] = e[6]; B12[m + 10] = e[10]; B12[m + 11] = e[14];
    }
    tBone.needsUpdate = true;
    obj.matrix.copy(skinned.matrixWorld); obj.matrixWorld.copy(skinned.matrixWorld);   // parent is the scene (identity)
    const u = mat.uniforms;
    renderer.getDrawingBufferSize(sz); u.viewport.value.copy(sz);
    const p = camera.projectionMatrix.elements; u.focal.value.set(p[0] * sz.x / 2, p[5] * sz.y / 2);
    const fog = obj.parent && obj.parent.fog;
    if (fog) { u.fogColor.value.copy(fog.color); u.fogNear.value = fog.near; u.fogFar.value = fog.far; }
    // nearby point lights (list refreshed every 30 frames, values every frame)
    if (!(st.frame++ % 30)) { lights.length = 0; let root = obj; while (root.parent) root = root.parent; root.traverse(o => { if (o.isPointLight) lights.push(o); }); }
    const me = tmpV.setFromMatrixPosition(skinned.matrixWorld), near = [];
    for (const l of lights) {
      if (!l.visible || l.intensity <= 0 || !(l.distance > 0)) continue;
      let vis = true; for (let o = l; o; o = o.parent) if (!o.visible) { vis = false; break; }
      if (!vis) continue;
      const lp = new T.Vector3().setFromMatrixPosition(l.matrixWorld), d = lp.distanceTo(me);
      if (d < l.distance + 1.0) near.push([d / l.distance, l, lp]);
    }
    near.sort((a, b) => a[0] - b[0]);
    u.nL.value = Math.min(8, near.length); u.lSelf.value = -1;
    for (let i = 0; i < u.nL.value; i++) {
      const [, l, lp] = near[i];
      if (l === obj.userData.selfLight) u.lSelf.value = i;   // set by the game hook (the child's own lamp)
      u.lPos.value[i].set(lp.x, lp.y, lp.z, l.distance);
      u.lCol.value[i].set(l.color.r * l.intensity, l.color.g * l.intensity, l.color.b * l.intensity, l.decay);
    }
    st.lights = near.slice(0, 8).map(([f, l]) => (l.name || l.color.getHexString()) + "@" + f.toFixed(2));
    if (!busy) {
      camera.updateMatrixWorld(); MV.multiplyMatrices(camera.matrixWorldInverse, obj.matrixWorld);
      const e = MV.elements;
      busy = true; wk.postMessage({ B: B12, row: [e[2], e[6], e[10], e[14]], out: spare }, [spare.buffer]);
    }
    st.boneMs = performance.now() - t0;
  };
  // sort now for this camera (captures from a camera the worker has not seen); call after update()
  obj.userData.sortSync = camera => {
    camera.updateMatrixWorld(); MV.multiplyMatrices(camera.matrixWorldInverse, obj.matrixWorld);
    const e = MV.elements, o = sortDepth(ss.pos, ss.bones, ss.wF, N, B12, [e[2], e[6], e[10], e[14]], new Uint32Array(N));
    for (let i = 0; i < N; i++) ord[i] = o[i];
    orderAttr.needsUpdate = true;
  };
  return obj;
}

// SkinSplat.load(url, emisUrl, triUrl): triUrl (rig_tri.bin) turns on the surface stretch (uniform 'stretch', 0..1)
window.SkinSplat = { load: async (url, emisUrl, triUrl) => { const ss = await load(url); if (emisUrl) await loadEmis(ss, emisUrl).catch(e => console.warn("emission", e));
  if (triUrl) await loadTri(ss, triUrl).catch(e => console.warn("stretch", e)); ss.attach = (scene, skinned) => attach(ss, scene, skinned); return ss; } };
})();
