/* =====================================================================
   BRIODESK // +100% SMOOTH 1-BILLION-COLOR GPU BACKDROP ENGINE
   - Synchronized via single master rAF hook: window.__brioTickBackdrop()
   - Adaptive render resolution scale (0.68x - 0.92x) for locked 60-120fps
   - Zero root DOM style churn & zero redundant Canvas2D overdraw on WebGPU
   - 1,073,741,824 distinct 30-bit colors (1 new color every 3.0s)
   ===================================================================== */

(function () {
  'use strict';

  const gpuCanvas = document.getElementById('gpuShaderCanvas');
  const fbCanvas  = document.getElementById('fallbackCanvas');

  const MASK_30      = 0x3FFFFFFF;
  const INTERVAL_SEC = 3.0;
  const GLIDE_SEC    = 0.72;

  function perm30(idx) {
    let v = idx & MASK_30;
    v = (v ^ (v >>> 15)) & MASK_30;
    v = Math.imul(v, 0x2c1b3c6d) & MASK_30;
    v = (v ^ (v >>> 12)) & MASK_30;
    v = Math.imul(v, 0x297a2d39) & MASK_30;
    v = (v ^ (v >>> 15)) & MASK_30;
    return v;
  }

  function colorFromStep(stepIdx) {
    const code = perm30(stepIdx);
    const r = 0.14 + (((code >>> 20) & 1023) / 1023.0) * 0.86;
    const g = 0.14 + (((code >>> 10) & 1023) / 1023.0) * 0.86;
    const b = 0.14 + ((code & 1023) / 1023.0) * 0.86;
    return {
      p: [r, g, b],
      s: [0.25 * r + 0.75 * g, 0.25 * g + 0.75 * b, 0.25 * b + 0.75 * r]
    };
  }

  const startSeed = (typeof crypto !== 'undefined' && crypto.getRandomValues)
    ? (crypto.getRandomValues(new Uint32Array(1))[0] & MASK_30)
    : (Math.floor(Math.random() * 1073741824) & MASK_30);

  let currentTick = 0;
  let prevCol = colorFromStep(startSeed);
  let nextCol = prevCol;

  const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  const state = {
    gpuActive: false,
    webgpuActive: false,
    renderScale: isTouchDevice ? 0.78 : 0.90,
    tiltTX: 0, tiltTY: 0,
    tiltX: 0,  tiltY: 0,
    ptrX: 0,   ptrY: 0,
    ptrForce: 0,
    scrollNorm: 0,
    scrollDeltaNDC: 0,
    scrollDeltaFrac: 0,
    priRGB: prevCol.p.slice(),
    secRGB: prevCol.s.slice()
  };
  window.__brioColor = { pri: state.priRGB, sec: state.secRGB };

  function lerp(a, b, t) { return a + (b - a) * t; }

  function updateBillionColor(tSec) {
    const tick = Math.floor(tSec / INTERVAL_SEC);
    if (tick !== currentTick) {
      currentTick = tick;
      prevCol = { p: state.priRGB.slice(), s: state.secRGB.slice() };
      nextCol = colorFromStep((startSeed + tick) & MASK_30);
    }

    const within = tSec - tick * INTERVAL_SEC;
    const u = Math.min(1.0, within / GLIDE_SEC);
    const e = u * u * u * (u * (u * 6.0 - 15.0) + 10.0);

    state.priRGB[0] = lerp(prevCol.p[0], nextCol.p[0], e);
    state.priRGB[1] = lerp(prevCol.p[1], nextCol.p[1], e);
    state.priRGB[2] = lerp(prevCol.p[2], nextCol.p[2], e);
    state.secRGB[0] = lerp(prevCol.s[0], nextCol.s[0], e);
    state.secRGB[1] = lerp(prevCol.s[1], nextCol.s[1], e);
    state.secRGB[2] = lerp(prevCol.s[2], nextCol.s[2], e);
  }

  window.addEventListener('pointermove', (e) => {
    const nx = e.clientX / Math.max(1, window.innerWidth);
    const ny = e.clientY / Math.max(1, window.innerHeight);
    state.ptrX = nx * 2 - 1;
    state.ptrY = 1 - ny * 2;
    state.ptrForce = Math.max(state.ptrForce, e.pointerType === 'touch' ? 0.85 : 0.60);
    if (e.pointerType === 'mouse') {
      state.tiltTX = (nx - 0.5) * 2;
      state.tiltTY = (ny - 0.5) * 2;
    }
  }, { passive: true });

  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission !== 'function') {
    window.addEventListener('deviceorientation', (e) => {
      if (e.gamma == null || e.beta == null) return;
      state.tiltTX = Math.max(-1, Math.min(1, e.gamma / 28));
      state.tiltTY = Math.max(-1, Math.min(1, (e.beta - 48) / 28));
    }, true);
  }

  /* -------------------------------------------------------------------
     WGSL SHADERS (3-OCTAVE FAST FBM + INFINITE SCROLL DUNES + 8K GPU PTS)
     ------------------------------------------------------------------- */
  const WGSL_BG = /* wgsl */`
    struct Uniforms {
      u0: vec4<f32>,
      u1: vec4<f32>,
      u2: vec4<f32>,
      u3: vec4<f32>,
      u4: vec4<f32>,
    };
    @group(0) @binding(0) var<uniform> u: Uniforms;

    @vertex
    fn vs(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4<f32> {
      var pts = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
      return vec4<f32>(pts[vid], 0.0, 1.0);
    }

    fn hash21(p: vec2<f32>) -> f32 {
      var p3 = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
      p3 = p3 + dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    fn vnoise(p: vec2<f32>) -> f32 {
      let i = floor(p); let f = fract(p);
      let s = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), s.x),
        mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), s.x),
        s.y
      );
    }

    fn fbm(pIn: vec2<f32>) -> f32 {
      var p = pIn; var v = 0.0; var a = 0.54;
      for (var i = 0; i < 3; i = i + 1) {
        v = v + a * vnoise(p);
        p = mat2x2<f32>(1.6, 1.2, -1.2, 1.6) * p;
        a = a * 0.48;
      }
      return v;
    }

    @fragment
    fn fs(@builtin(position) fragPos: vec4<f32>) -> @location(0) vec4<f32> {
      let res = u.u0.xy;
      let time = u.u0.z;
      let scroll = u.u0.w;
      let tilt = u.u1.xy;
      let uv = fragPos.xy / res;
      let aspect = u.u2.w;

      let worldY = uv.y + scroll * 0.90;
      let pWorld = vec2<f32>((uv.x - 0.5) * aspect, worldY);

      let cPri = u.u3.xyz;
      let cSec = u.u4.xyz;
      let lum = dot(cPri, vec3<f32>(0.2126, 0.7152, 0.0722));
      let lift = max(vec3<f32>(0.045), cPri);

      let cSkyTop = cPri * 0.30 + cSec * 0.08;
      let cSkyMid = cPri * 0.70 + cSec * 0.14;
      let skyBand = 0.5 + 0.5 * cos(worldY * 2.15);
      var col = mix(cSkyTop, cSkyMid, skyBand * 0.80 + (1.0 - uv.y) * 0.20);

      let auraStep = 1.15;
      let auraBase = floor(worldY / auraStep);
      for (var a = 0; a <= 1; a = a + 1) {
        let ar = auraBase + f32(a);
        let ax = 0.5 + sin(ar * 2.35) * 0.22 + tilt.x * 0.08;
        let ay = (ar + 0.30) * auraStep - scroll * 0.90 + tilt.y * 0.04;
        let dLight = length((uv - vec2<f32>(ax, ay)) * vec2<f32>(aspect * 0.65, 1.0));
        col = col + mix(lift, vec3<f32>(1.0), 0.28) * (0.26 * exp(-dLight * 2.5));
      }

      let warp = fbm(pWorld * 1.9 + vec2<f32>(time * 0.045, 0.0) + tilt * 0.12);
      let caustics = fbm(pWorld * 3.1 + vec2<f32>(warp * 1.35, -time * 0.055));
      let caustGlow = mix(lift, cSec, warp) * pow(caustics, 2.4) * (0.28 + (1.0 - lum) * 0.14);
      col = col + caustGlow;

      let stepY = 0.31;
      let scrollDune = scroll * 0.96;
      let baseRow = floor(scrollDune / stepY);
      let tWind = time * 0.22;
      let crestTint = mix(lift, vec3<f32>(1.0), 0.42);

      for (var j = -1; j <= 4; j = j + 1) {
        let rid = baseRow + f32(j);
        if (rid < 1.5) { continue; }
        let rBase = rid * stepY - scrollDune + tilt.y * 0.022;
        let phase = rid * 1.73;
        let freqX = 3.0 + fract(rid * 0.37) * 1.65;
        let xw = uv.x * freqX + phase + tWind * (0.14 + fract(rid * 0.29) * 0.12) + tilt.x * 0.16;
        let crest = rBase + sin(xw) * 0.042 + cos(xw * 2.1 - phase) * 0.015 + (warp - 0.5) * 0.026;
        let dist = uv.y - crest;
        let mask = smoothstep(-0.004, 0.005, dist);
        let ripple = 0.5 + 0.5 * sin(worldY * 185.0 + sin(uv.x * 13.0 + tWind + phase) * 2.8);
        let bandVar = 0.5 + 0.5 * sin(rid * 1.35);
        let duneTop = mix(cPri * (0.42 + bandVar * 0.16), cSec * 0.46, 0.16 + bandVar * 0.18);
        let duneBot = cPri * (0.14 + bandVar * 0.05);
        let shade = mix(duneTop, duneBot, clamp(dist * 3.4, 0.0, 1.0));
        let ridgeCol = shade + crestTint * (ripple * 0.042) + caustGlow * 0.45;
        col = mix(col, ridgeCol, mask);
        col = col + crestTint * exp(-abs(dist) * 138.0) * 0.32;
      }

      let d1 = hash21(fragPos.xy + fract(time));
      let d2 = hash21(fragPos.xy + fract(time + 0.37));
      let dither = (d1 + d2 - 1.0) / 255.0;
      return vec4<f32>(clamp(col + dither, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
    }
  `;

  const WGSL_COMPUTE = /* wgsl */`
    struct Uniforms { u0: vec4<f32>, u1: vec4<f32>, u2: vec4<f32>, u3: vec4<f32>, u4: vec4<f32> };
    @group(0) @binding(0) var<uniform> u: Uniforms;
    @group(0) @binding(1) var<storage, read_write> pts: array<vec4<f32>>;

    @compute @workgroup_size(64)
    fn cs(@builtin(global_invocation_id) gid: vec3<u32>) {
      let i = gid.x;
      if (i >= arrayLength(&pts)) { return; }
      var p = pts[i];
      let fi = f32(i);
      let time = u.u0.z;
      let tilt = u.u1.xy;
      let scrollDelta = u.u1.z;
      let ptr = u.u2.xy;
      let ptrForce = u.u2.z;

      let depth = 0.55 + 0.70 * fract(fi * 0.1731);
      var dx = p.z + 0.00062 + 0.00046 * sin(time * 0.8 + p.y * 3.8 + fi * 0.013) + tilt.x * 0.0006;
      var dy = p.w + 0.00036 * cos(time * 1.1 + p.x * 4.2 + fi * 0.019) - tilt.y * 0.0005 + scrollDelta * depth;

      if (ptrForce > 0.01) {
        let diff = p.xy - ptr;
        let d2 = dot(diff, diff) + 0.004;
        if (d2 < 0.22) {
          let f = (0.22 - d2) * ptrForce * 0.042 / sqrt(d2);
          dx = dx + (diff.x * 0.72 - diff.y * 0.68) * f;
          dy = dy + (diff.y * 0.72 + diff.x * 0.68) * f;
        }
      }

      p.x = ((p.x + dx + 1.04) - floor((p.x + dx + 1.04) / 2.08) * 2.08) - 1.04;
      p.y = ((p.y + dy + 1.04) - floor((p.y + dy + 1.04) / 2.08) * 2.08) - 1.04;
      pts[i] = p;
    }
  `;

  const WGSL_PARTICLES = /* wgsl */`
    struct Uniforms { u0: vec4<f32>, u1: vec4<f32>, u2: vec4<f32>, u3: vec4<f32>, u4: vec4<f32> };
    @group(0) @binding(0) var<uniform> u: Uniforms;

    struct VSOut {
      @builtin(position) pos: vec4<f32>,
      @location(0) alpha: f32,
      @location(1) tint: f32,
    };

    @vertex
    fn pvs(@location(0) p: vec4<f32>, @builtin(vertex_index) vid: u32) -> VSOut {
      var out: VSOut;
      out.pos = vec4<f32>(p.x, p.y, 0.0, 1.0);
      let tw = 0.5 + 0.5 * sin(u.u0.z * 2.6 + f32(vid) * 0.41);
      out.alpha = 0.14 + 0.40 * tw;
      out.tint = fract(f32(vid) * 0.381966);
      return out;
    }

    @fragment
    fn pfs(in: VSOut) -> @location(0) vec4<f32> {
      let col = mix(u.u3.xyz, u.u4.xyz, in.tint);
      return vec4<f32>(mix(col, vec3<f32>(1.0), 0.45), clamp(in.alpha, 0.0, 0.90));
    }
  `;

  /* -------------------------------------------------------------------
     GLSL ES 3.0 FALLBACK (MATCHING FAST 3-OCTAVE SCROLLING WORLD)
     ------------------------------------------------------------------- */
  const GLSL_VS = `#version 300 es
    void main() {
      vec2 pts[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
      gl_Position = vec4(pts[gl_VertexID], 0.0, 1.0);
    }
  `;

  const GLSL_FS = `#version 300 es
    precision highp float;
    uniform vec4 u_0, u_1, u_2, u_3, u_4;
    out vec4 outColor;

    float hash21(vec2 p) {
      vec3 p3 = fract(vec3(p.x, p.y, p.x) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    float vnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 s = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), s.x),
                 mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), s.x), s.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.54;
      mat2 rot = mat2(1.6, 1.2, -1.2, 1.6);
      for (int i = 0; i < 3; i++) { v += a * vnoise(p); p = rot * p; a *= 0.48; }
      return v;
    }
    void main() {
      vec2 uv = vec2(gl_FragCoord.x / u_0.x, 1.0 - gl_FragCoord.y / u_0.y);
      float time = u_0.z, scroll = u_0.w, aspect = u_2.w;
      vec2 tilt = u_1.xy;
      float worldY = uv.y + scroll * 0.90;
      vec2 pWorld = vec2((uv.x - 0.5) * aspect, worldY);

      vec3 cPri = u_3.xyz, cSec = u_4.xyz;
      float lum = dot(cPri, vec3(0.2126, 0.7152, 0.0722));
      vec3 lift = max(vec3(0.045), cPri);

      vec3 cSkyTop = cPri * 0.30 + cSec * 0.08;
      vec3 cSkyMid = cPri * 0.70 + cSec * 0.14;
      float skyBand = 0.5 + 0.5 * cos(worldY * 2.15);
      vec3 col = mix(cSkyTop, cSkyMid, skyBand * 0.80 + (1.0 - uv.y) * 0.20);

      float auraStep = 1.15;
      float auraBase = floor(worldY / auraStep);
      for (int a = 0; a <= 1; a++) {
        float ar = auraBase + float(a);
        float ax = 0.5 + sin(ar * 2.35) * 0.22 + tilt.x * 0.08;
        float ay = (ar + 0.30) * auraStep - scroll * 0.90 + tilt.y * 0.04;
        float dLight = length((uv - vec2(ax, ay)) * vec2(aspect * 0.65, 1.0));
        col += mix(lift, vec3(1.0), 0.28) * (0.26 * exp(-dLight * 2.5));
      }

      float warp = fbm(pWorld * 1.9 + vec2(time * 0.045, 0.0) + tilt * 0.12);
      float caustics = fbm(pWorld * 3.1 + vec2(warp * 1.35, -time * 0.055));
      vec3 caustGlow = mix(lift, cSec, warp) * pow(caustics, 2.4) * (0.28 + (1.0 - lum) * 0.14);
      col += caustGlow;

      float stepY = 0.31;
      float scrollDune = scroll * 0.96;
      float baseRow = floor(scrollDune / stepY);
      float tWind = time * 0.22;
      vec3 crestTint = mix(lift, vec3(1.0), 0.42);

      for (int j = -1; j <= 4; j++) {
        float rid = baseRow + float(j);
        if (rid < 1.5) continue;
        float rBase = rid * stepY - scrollDune + tilt.y * 0.022;
        float phase = rid * 1.73;
        float freqX = 3.0 + fract(rid * 0.37) * 1.65;
        float xw = uv.x * freqX + phase + tWind * (0.14 + fract(rid * 0.29) * 0.12) + tilt.x * 0.16;
        float crest = rBase + sin(xw) * 0.042 + cos(xw * 2.1 - phase) * 0.015 + (warp - 0.5) * 0.026;
        float dist = uv.y - crest;
        float mask = smoothstep(-0.004, 0.005, dist);
        float ripple = 0.5 + 0.5 * sin(worldY * 185.0 + sin(uv.x * 13.0 + tWind + phase) * 2.8);
        float bandVar = 0.5 + 0.5 * sin(rid * 1.35);
        vec3 duneTop = mix(cPri * (0.42 + bandVar * 0.16), cSec * 0.46, 0.16 + bandVar * 0.18);
        vec3 duneBot = cPri * (0.14 + bandVar * 0.05);
        vec3 shade = mix(duneTop, duneBot, clamp(dist * 3.4, 0.0, 1.0));
        vec3 ridgeCol = shade + crestTint * (ripple * 0.042) + caustGlow * 0.45;
        col = mix(col, ridgeCol, mask);
        col += crestTint * exp(-abs(dist) * 138.0) * 0.32;
      }

      float d1 = hash21(gl_FragCoord.xy + fract(time));
      float d2 = hash21(gl_FragCoord.xy + fract(time + 0.37));
      float dither = (d1 + d2 - 1.0) / 255.0;
      outColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);
    }
  `;

  let renderGPU = null;
  let reconfigureGPU = null;
  let w = 1, h = 1;

  function syncDims() {
    const dpr = Math.min(1.0, window.devicePixelRatio || 1);
    const scale = dpr * state.renderScale;
    w = Math.max(1, Math.floor(window.innerWidth * scale));
    h = Math.max(1, Math.floor(window.innerHeight * scale));
    if (gpuCanvas.width !== w || gpuCanvas.height !== h) {
      gpuCanvas.width = w; gpuCanvas.height = h;
      if (reconfigureGPU) reconfigureGPU();
    }
    if (!state.webgpuActive) {
      const fw = Math.max(1, Math.floor(window.innerWidth * 0.85));
      const fh = Math.max(1, Math.floor(window.innerHeight * 0.85));
      if (fbCanvas.width !== fw || fbCanvas.height !== fh) {
        fbCanvas.width = fw; fbCanvas.height = fh;
      }
    }
  }

  function bootWebGL2() {
    try {
      syncDims();
      const gl = gpuCanvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
      if (!gl) return false;
      try { if ('drawingBufferColorSpace' in gl) gl.drawingBufferColorSpace = 'display-p3'; } catch (_) {}

      const compile = (type, src) => {
        const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { gl.deleteShader(sh); return null; }
        return sh;
      };
      const vs = compile(gl.VERTEX_SHADER, GLSL_VS), fs = compile(gl.FRAGMENT_SHADER, GLSL_FS);
      if (!vs || !fs) return false;
      const prog = gl.createProgram(); gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;

      const vao = gl.createVertexArray();
      const l0 = gl.getUniformLocation(prog, 'u_0');
      const l1 = gl.getUniformLocation(prog, 'u_1');
      const l2 = gl.getUniformLocation(prog, 'u_2');
      const l3 = gl.getUniformLocation(prog, 'u_3');
      const l4 = gl.getUniformLocation(prog, 'u_4');

      state.gpuActive = true;
      renderGPU = (t) => {
        gl.viewport(0, 0, w, h); gl.useProgram(prog); gl.bindVertexArray(vao);
        gl.uniform4f(l0, w, h, t, state.scrollNorm);
        gl.uniform4f(l1, state.tiltX, state.tiltY, state.scrollDeltaNDC, 1.0);
        gl.uniform4f(l2, state.ptrX, state.ptrY, state.ptrForce, w / Math.max(1, h));
        gl.uniform4f(l3, state.priRGB[0], state.priRGB[1], state.priRGB[2], 1.0);
        gl.uniform4f(l4, state.secRGB[0], state.secRGB[1], state.secRGB[2], 1.0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      return true;
    } catch (_) { return false; }
  }

  async function bootWebGPU() {
    if (!navigator.gpu) return false;
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return false;
      const device = await adapter.requestDevice();
      device.addEventListener('uncapturederror', () => { state.webgpuActive = false; state.gpuActive = false; fbCanvas.style.display = 'block'; renderGPU = null; bootWebGL2(); });
      const ctx = gpuCanvas.getContext('webgpu');
      if (!ctx) return false;

      syncDims();

      const prefFormat = navigator.gpu.getPreferredCanvasFormat();
      const wideGamut = window.matchMedia && window.matchMedia('(color-gamut: p3)').matches;
      let format = prefFormat;
      let colorSpace = 'srgb';

      const tryConfigure = (fmt, cs) => {
        try {
          ctx.configure({ device, format: fmt, colorSpace: cs, alphaMode: 'opaque' });
          return true;
        } catch (_) { return false; }
      };

      if (wideGamut && tryConfigure(prefFormat, 'display-p3')) {
        format = prefFormat; colorSpace = 'display-p3';
      } else if (!tryConfigure(prefFormat, 'srgb')) {
        return false;
      }

      reconfigureGPU = () => ctx.configure({ device, format, colorSpace, alphaMode: 'opaque' });

      const uData = new Float32Array(20);
      const uBuf = device.createBuffer({ size: uData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

      const bgMod = device.createShaderModule({ code: WGSL_BG });
      const bgPipe = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: bgMod, entryPoint: 'vs' },
        fragment: { module: bgMod, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' }
      });
      const bgBG = device.createBindGroup({
        layout: bgPipe.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: uBuf } }]
      });

      const PARTICLE_N = 8192;
      let compPipe = null, compBG = null, partPipe = null, partBG = null, ptsBuf = null;
      try {
        const initPts = new Float32Array(PARTICLE_N * 4);
        for (let i = 0; i < PARTICLE_N; i++) {
          const o = i * 4;
          initPts[o]     = Math.random() * 2 - 1;
          initPts[o + 1] = Math.random() * 2 - 1;
          initPts[o + 2] = 0.00025 + Math.random() * 0.0010;
          initPts[o + 3] = (Math.random() - 0.5) * 0.0006;
        }
        ptsBuf = device.createBuffer({
          size: initPts.byteLength,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
        });
        device.queue.writeBuffer(ptsBuf, 0, initPts);

        const cMod = device.createShaderModule({ code: WGSL_COMPUTE });
        compPipe = device.createComputePipeline({ layout: 'auto', compute: { module: cMod, entryPoint: 'cs' } });
        compBG = device.createBindGroup({
          layout: compPipe.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: uBuf } }, { binding: 1, resource: { buffer: ptsBuf } }]
        });

        const pMod = device.createShaderModule({ code: WGSL_PARTICLES });
        partPipe = device.createRenderPipeline({
          layout: 'auto',
          vertex: { module: pMod, entryPoint: 'pvs', buffers: [{ arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }] },
          fragment: {
            module: pMod, entryPoint: 'pfs',
            targets: [{ format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } } }]
          },
          primitive: { topology: 'point-list' }
        });
        partBG = device.createBindGroup({
          layout: partPipe.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: uBuf } }]
        });
      } catch (_) { compPipe = null; partPipe = null; }

      state.gpuActive = true;
      state.webgpuActive = true;
      fbCanvas.style.display = 'none'; // Eliminate redundant full-screen 2D composite pass on WebGPU

      renderGPU = (t) => {
        uData[0]  = w; uData[1] = h; uData[2] = t; uData[3] = state.scrollNorm;
        uData[4]  = state.tiltX; uData[5] = state.tiltY; uData[6] = state.scrollDeltaNDC; uData[7] = 1.0;
        uData[8]  = state.ptrX; uData[9] = state.ptrY; uData[10] = state.ptrForce; uData[11] = w / Math.max(1, h);
        uData[12] = state.priRGB[0]; uData[13] = state.priRGB[1]; uData[14] = state.priRGB[2]; uData[15] = 1.0;
        uData[16] = state.secRGB[0]; uData[17] = state.secRGB[1]; uData[18] = state.secRGB[2]; uData[19] = 1.0;
        device.queue.writeBuffer(uBuf, 0, uData);

        const encoder = device.createCommandEncoder();
        if (compPipe) {
          const cPass = encoder.beginComputePass();
          cPass.setPipeline(compPipe); cPass.setBindGroup(0, compBG);
          cPass.dispatchWorkgroups(PARTICLE_N / 64);
          cPass.end();
        }
        const rPass = encoder.beginRenderPass({
          colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }]
        });
        rPass.setPipeline(bgPipe); rPass.setBindGroup(0, bgBG); rPass.draw(3);
        if (partPipe && ptsBuf) {
          rPass.setPipeline(partPipe); rPass.setBindGroup(0, partBG); rPass.setVertexBuffer(0, ptsBuf); rPass.draw(PARTICLE_N);
        }
        rPass.end();
        device.queue.submit([encoder.finish()]);
      };
      return true;
    } catch (_) { return false; }
  }

  /* -------------------------------------------------------------------
     CANVAS2D FALLBACK (ONLY ACTIVE WHEN WEBGPU IS UNAVAILABLE)
     ------------------------------------------------------------------- */
  const fCtx = fbCanvas.getContext('2d');
  const SPARK_N = 110;
  const spX = new Float32Array(SPARK_N), spY = new Float32Array(SPARK_N);
  const spVx = new Float32Array(SPARK_N), spSz = new Float32Array(SPARK_N);
  const spDepth = new Float32Array(SPARK_N);
  for (let i = 0; i < SPARK_N; i++) {
    spX[i] = Math.random(); spY[i] = Math.random();
    spVx[i] = 0.00024 + (i % 5) * 0.00012;
    spSz[i] = 0.8 + (i % 3) * 0.45;
    spDepth[i] = 0.65 + (i % 5) * 0.16;
  }

  function renderFallback(t) {
    if (state.webgpuActive) return;
    const cw = fbCanvas.width, ch = fbCanvas.height;
    fCtx.clearRect(0, 0, cw, ch);
    const r1 = Math.round(state.priRGB[0] * 255), g1 = Math.round(state.priRGB[1] * 255), b1 = Math.round(state.priRGB[2] * 255);
    const r2 = Math.round(state.secRGB[0] * 255), g2 = Math.round(state.secRGB[1] * 255), b2 = Math.round(state.secRGB[2] * 255);

    if (!state.gpuActive) {
      const sky = fCtx.createLinearGradient(0, 0, 0, ch);
      sky.addColorStop(0, `rgb(${Math.round(r1 * 0.72)},${Math.round(g1 * 0.72)},${Math.round(b1 * 0.72)})`);
      sky.addColorStop(1, `rgb(${Math.round(r1 * 0.25)},${Math.round(g1 * 0.25)},${Math.round(b1 * 0.25)})`);
      fCtx.fillStyle = sky;
      fCtx.fillRect(0, 0, cw, ch);

      const stepY = 0.31;
      const scrollDune = state.scrollNorm * 0.96;
      const baseRow = Math.floor(scrollDune / stepY);
      for (let j = -1; j <= 4; j++) {
        const rid = baseRow + j;
        if (rid < 2) continue;
        const baseY = ch * (rid * stepY - scrollDune);
        fCtx.beginPath();
        fCtx.moveTo(0, ch);
        for (let x = 0; x <= cw; x += 24) {
          const y = baseY + Math.sin(x * (0.003 + (rid % 3) * 0.0007) + t * 0.3 + rid * 1.73) * 26;
          fCtx.lineTo(x, y);
        }
        fCtx.lineTo(cw, ch); fCtx.closePath();
        const shade = 0.38 + ((rid % 3) * 0.08);
        fCtx.fillStyle = `rgba(${Math.round(r1 * shade)},${Math.round(g1 * shade)},${Math.round(b1 * shade)},0.92)`;
        fCtx.fill();
        fCtx.strokeStyle = `rgba(${Math.min(255, r1 + 95)},${Math.min(255, g1 + 95)},${Math.min(255, b1 + 95)},0.45)`;
        fCtx.lineWidth = 1.4;
        fCtx.stroke();
      }
    }

    fCtx.fillStyle = `rgba(${Math.min(255, r1 + 110)},${Math.min(255, g1 + 110)},${Math.min(255, b1 + 110)},0.44)`;
    for (let i = 0; i < SPARK_N; i++) {
      spX[i] += spVx[i];
      spY[i] -= state.scrollDeltaFrac * spDepth[i];
      if (spX[i] > 1.02) { spX[i] = -0.02; spY[i] = Math.random(); }
      spY[i] = ((spY[i] % 1) + 1) % 1;
      if (i === 55) fCtx.fillStyle = `rgba(${Math.min(255, r2 + 110)},${Math.min(255, g2 + 110)},${Math.min(255, b2 + 110)},0.40)`;
      const sz = spSz[i];
      fCtx.fillRect(spX[i] * cw + state.tiltX * 14, spY[i] * ch + state.tiltY * 10, sz, sz);
    }
  }

  window.addEventListener('resize', syncDims, { passive: true });
  syncDims();
  bootWebGPU().then((ok) => { if (!ok) bootWebGL2(); });

  let lastScrollY = window.scrollY || 0;
  let slowFrames = 0, fastFrames = 0;
  let externallyDriven = false;

  function tickBackdrop(tSec, dt, effScrollY) {
    // Adaptive resolution governor keeps frame times butter-smooth
    if (dt > 0.022) {
      slowFrames++; fastFrames = 0;
      if (slowFrames > 18 && state.renderScale > 0.68) {
        state.renderScale = Math.max(0.68, state.renderScale - 0.06);
        slowFrames = 0;
        syncDims();
      }
    } else if (dt < 0.0175) {
      fastFrames++; slowFrames = 0;
      const cap = isTouchDevice ? 0.84 : 0.94;
      if (fastFrames > 90 && state.renderScale < cap) {
        state.renderScale = Math.min(cap, state.renderScale + 0.04);
        fastFrames = 0;
        syncDims();
      }
    }

    const tiltLerp = 1 - Math.exp(-dt * 5.2);
    state.tiltX += (state.tiltTX - state.tiltX) * tiltLerp;
    state.tiltY += (state.tiltTY - state.tiltY) * tiltLerp;
    const ptrDecay = Math.pow(0.92, dt * 60);
    state.ptrForce = state.ptrForce > 0.005 ? state.ptrForce * ptrDecay : 0;

    const sy = typeof effScrollY === 'number' ? effScrollY : (window.scrollY || 0);
    const vh = Math.max(1, window.innerHeight || 1);
    const dy = sy - lastScrollY;
    lastScrollY = sy;

    state.scrollNorm = sy / vh;
    const clampedFrac = Math.max(-0.22, Math.min(0.22, dy / vh));
    state.scrollDeltaFrac = clampedFrac;
    state.scrollDeltaNDC = clampedFrac * 2.0;

    updateBillionColor(tSec);
    if (renderGPU) renderGPU(tSec);
    renderFallback(tSec);
  }

  // Called directly from sand_cards.js master rAF loop so everything stays 100% vsync-locked
  window.__brioTickBackdrop = function (tSec, dt, effScrollY) {
    externallyDriven = true;
    tickBackdrop(tSec, dt, effScrollY);
  };

  // Fallback self-loop only if sand_cards.js isn't present
  let fbLast = 0;
  function standaloneCheck(now) {
    if (externallyDriven) return;
    const dt = fbLast ? Math.min(0.05, Math.max(0.004, (now - fbLast) * 0.001)) : 0.016;
    fbLast = now;
    tickBackdrop(now * 0.001, dt, window.scrollY || 0);
    requestAnimationFrame(standaloneCheck);
  }
  requestAnimationFrame(standaloneCheck);
})();
