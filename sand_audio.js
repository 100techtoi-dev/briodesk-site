/* =====================================================================
   BRIODESK // DUAL AUTO-START STEREO AIR WIND & GRANULAR SAND ENGINE
   File: sand_audio.js
   - Starts immediately on load via BOTH <audio autoplay> WAV (builds
     Chrome Media Engagement Index) & Web Audio stereo synthesis
   - Smooth ~0.3s pause/resume fade envelope (zero clicks/pops)
   - Exposes isRunning() so wake-up taps never accidentally pause scroll
   ===================================================================== */

(function (global) {
  'use strict';

  let ctx = null;
  let started = false;
  let paused = false;
  let masterGain = null;
  let windLowBP = null, windLowGain = null;
  let windHighBP = null, windHighGain = null;
  let windPan = null;
  let sandBP = null, sandGain = null, sandPan = null;
  let lastUpdateMs = 0;

  let mediaEl = null;
  let mediaPlaying = false;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Generate a tiny seamless 2.5s PCM WAV breeze for native <audio autoplay> + Chrome MEI
  function buildBreezeWavUrl() {
    const sr = 22050;
    const len = Math.floor(sr * 2.5);
    const fade = Math.floor(sr * 0.25);
    const raw = new Float32Array(len + fade);
    let b0 = 0, b1 = 0, b2 = 0, lp = 0;

    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.996 * b0 + w * 0.045;
      b1 = 0.960 * b1 + w * 0.065;
      b2 = 0.800 * b2 + w * 0.035;
      lp += ((b0 + b1 + b2) * 0.35 - lp) * 0.09;
      raw[i] = lp;
    }

    const dataBytes = len * 2;
    const ab = new ArrayBuffer(44 + dataBytes);
    const dv = new DataView(ab);
    const str = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };

    str(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); str(8, 'WAVE');
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * 2, true);
    dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, 'data'); dv.setUint32(40, dataBytes, true);

    for (let i = 0; i < len; i++) {
      let s = raw[i];
      if (i < fade) {
        const u = i / fade;
        s = raw[i] * u + raw[len + i] * (1 - u);
      }
      dv.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, Math.round(s * 24000))), true);
    }
    return URL.createObjectURL(new Blob([ab], { type: 'audio/wav' }));
  }

  function initMediaElement() {
    if (mediaEl) return;
    try {
      mediaEl = document.createElement('audio');
      mediaEl.src = buildBreezeWavUrl();
      mediaEl.loop = true;
      mediaEl.preload = 'auto';
      mediaEl.autoplay = true;
      mediaEl.setAttribute('playsinline', '');
      mediaEl.volume = 0.16;
      mediaEl.onplay = () => { mediaPlaying = true; };
      mediaEl.onpause = () => { mediaPlaying = false; };
    } catch (_) {}
  }

  function createAirBuffer(audioCtx, seconds) {
    const len = Math.floor(audioCtx.sampleRate * seconds);
    const buf = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
    const fade = Math.floor(audioCtx.sampleRate * 0.25);

    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(len + fade);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < raw.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.068;
        b6 = w * 0.115926;
      }
      const out = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        if (i < fade) {
          const u = i / fade;
          out[i] = raw[i] * u + raw[len + i] * (1 - u);
        } else {
          out[i] = raw[i];
        }
      }
    }
    return buf;
  }

  function createSandBuffer(audioCtx, seconds) {
    const len = Math.floor(audioCtx.sampleRate * seconds);
    const buf = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
    const fade = Math.floor(audioCtx.sampleRate * 0.20);

    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(len + fade);
      let prev = 0;
      let env = 0.5;
      for (let i = 0; i < raw.length; i++) {
        const w = Math.random() * 2 - 1;
        const hiss = (w - 0.84 * prev) * 0.35;
        prev = w;
        const r = Math.random();
        const grain = r > 0.964 ? (Math.pow((r - 0.964) / 0.036, 1.75) * (Math.random() < 0.5 ? -1 : 1) * 0.88) : 0;
        if ((i & 127) === 0) env = 0.55 + Math.random() * 0.45;
        raw[i] = (hiss + grain) * env * 0.68;
      }
      const out = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        if (i < fade) {
          const u = i / fade;
          out[i] = raw[i] * u + raw[len + i] * (1 - u);
        } else {
          out[i] = raw[i];
        }
      }
    }
    return buf;
  }

  function initGraph() {
    if (started) return true;
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      ctx = new AudioCtx();

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -15;
      comp.ratio.value = 4;

      masterGain = ctx.createGain();
      masterGain.gain.value = paused ? 0.0001 : 0.88;
      masterGain.connect(comp);
      comp.connect(ctx.destination);

      const airSrc = ctx.createBufferSource();
      airSrc.buffer = createAirBuffer(ctx, 4.0);
      airSrc.loop = true;

      windLowBP = ctx.createBiquadFilter();
      windLowBP.type = 'bandpass';
      windLowBP.frequency.value = 220;
      windLowBP.Q.value = 1.4;

      windLowGain = ctx.createGain();
      windLowGain.gain.value = 0.14;

      windHighBP = ctx.createBiquadFilter();
      windHighBP.type = 'bandpass';
      windHighBP.frequency.value = 820;
      windHighBP.Q.value = 0.85;

      windHighGain = ctx.createGain();
      windHighGain.gain.value = 0.06;

      windPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const windOut = windPan || masterGain;
      if (windPan) windPan.connect(masterGain);

      airSrc.connect(windLowBP);
      windLowBP.connect(windLowGain);
      windLowGain.connect(windOut);

      airSrc.connect(windHighBP);
      windHighBP.connect(windHighGain);
      windHighGain.connect(windOut);

      const sandSrc = ctx.createBufferSource();
      sandSrc.buffer = createSandBuffer(ctx, 3.5);
      sandSrc.loop = true;

      const sandHP = ctx.createBiquadFilter();
      sandHP.type = 'highpass';
      sandHP.frequency.value = 2100;

      sandBP = ctx.createBiquadFilter();
      sandBP.type = 'bandpass';
      sandBP.frequency.value = 4300;
      sandBP.Q.value = 0.90;

      sandGain = ctx.createGain();
      sandGain.gain.value = 0.08;

      sandPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      const sandOut = sandPan || masterGain;
      if (sandPan) sandPan.connect(masterGain);

      sandSrc.connect(sandHP);
      sandHP.connect(sandBP);
      sandBP.connect(sandGain);
      sandGain.connect(sandOut);

      airSrc.start();
      sandSrc.start();
      started = true;
      return true;
    } catch (_) {
      return false;
    }
  }

  function isRunning() {
    return Boolean((ctx && ctx.state === 'running') || mediaPlaying);
  }

  function unlock() {
    initMediaElement();
    if (!started) initGraph();

    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (mediaEl && !paused && document.visibilityState !== 'hidden') {
      const p = mediaEl.play();
      if (p && typeof p.then === 'function') {
        p.then(() => { mediaPlaying = true; }).catch(() => { mediaPlaying = false; });
      }
    }
  }

  function setPaused(isPaused) {
    paused = Boolean(isPaused);
    if (mediaEl) {
      if (paused) {
        try { mediaEl.pause(); } catch (_) {}
      } else if (document.visibilityState !== 'hidden') {
        mediaEl.play().catch(() => {});
      }
    }
    if (!started || !ctx || !masterGain) return;
    const target = (paused || document.visibilityState === 'hidden') ? 0.0001 : 0.92;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.095);
  }

  function update(windEnergy, sandEnergy, panNorm, tSec) {
    if (!started || !ctx) return;
    const nowMs = performance.now();
    if (nowMs - lastUpdateMs < 32) return;
    lastUpdateMs = nowMs;

    const hidden = document.visibilityState === 'hidden';
    if (mediaEl) {
      // Keep <audio> very subtle once Web Audio is running (preserves MEI without muddying stereo mix)
      mediaEl.volume = (paused || hidden) ? 0.0 : (ctx.state === 'running' ? 0.04 : 0.22);
    }
    if (ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const mTarget = (paused || hidden) ? 0.0001 : 0.92;
    masterGain.gain.setTargetAtTime(mTarget, now, 0.095);

    const wE = clamp(windEnergy, 0, 1);
    const sE = clamp(sandEnergy, 0, 1);
    const breath = 0.5 + 0.5 * Math.sin(tSec * 0.95);

    windLowBP.frequency.setTargetAtTime(160 + wE * 270 + breath * 38, now, 0.12);
    windLowGain.gain.setTargetAtTime(0.06 + wE * 0.44, now, 0.12);

    windHighBP.frequency.setTargetAtTime(660 + wE * 900 + Math.sin(tSec * 1.7) * 90, now, 0.12);
    windHighGain.gain.setTargetAtTime(0.02 + wE * 0.20, now, 0.12);

    sandBP.frequency.setTargetAtTime(3100 + sE * 2800 + Math.cos(tSec * 2.4) * 260, now, 0.08);
    sandGain.gain.setTargetAtTime(sE > 0.02 ? (0.015 + Math.pow(sE, 1.1) * 0.36) : 0.0001, now, 0.09);

    const pan = clamp(panNorm || 0, -0.82, 0.82);
    if (windPan) windPan.pan.setTargetAtTime(pan * 0.65, now, 0.14);
    if (sandPan) sandPan.pan.setTargetAtTime(pan, now, 0.09);
  }

  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    if (mediaEl) {
      if (hidden || paused) { try { mediaEl.pause(); } catch (_) {} }
      else { mediaEl.play().catch(() => {}); }
    }
    if (!started || !ctx || !masterGain) return;
    const target = (paused || hidden) ? 0.0001 : 0.92;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.09);
  });

  // Attempt immediate start at every load lifecycle hook
  unlock();
  document.addEventListener('DOMContentLoaded', unlock);
  window.addEventListener('load', unlock);
  window.addEventListener('pageshow', unlock);

  // Instant gesture unlock if browser autoplay policy held audio on cold load
  ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown'].forEach((ev) => {
    window.addEventListener(ev, unlock, { passive: true, capture: true });
  });

  global.__brioSandAudio = { unlock, setPaused, update, isRunning };
})(window);
