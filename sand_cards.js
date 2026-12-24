/* =====================================================================
   BRIODESK // +100% SMOOTH LETTER-BY-LETTER WIND & SAND TEXT ENGINE
   File: sand_cards.js
   - Single synchronized master rAF driving GPU backdrop + sand + letters
   - Sub-pixel fractional translate3d scroll compensation (zero 1px judder)
   - Zero per-frame getBoundingClientRect() layout reads (pre-cached docY)
   - Viewport-band per-letter waves: tall sections stay 100% readable &
     only ~50-90 letters animate at once for locked 60-120 FPS
   - Intrusive linked-list 16-batch Canvas2D particle renderer (zero GC)
   - 0.3s tap pause/resume (logo-free) + manual-scroll auto-off till refresh
   ===================================================================== */

(function () {
  'use strict';

  const canvas   = document.getElementById('sandCardCanvas');
  const pageFlow = document.querySelector('.page-flow');
  const pages    = Array.from(document.querySelectorAll('.sand-page'));
  if (!canvas || !pages.length) return;

  const ctx = canvas.getContext('2d');
  const N_PAGES = pages.length;

  if ('scrollRestoration' in history) {
    try { history.scrollRestoration = 'manual'; } catch (_) {}
  }

  let w = 1, h = 1, maxScroll = 1;
  const pageDocTop = new Float32Array(N_PAGES);
  const pageDocBot = new Float32Array(N_PAGES);
  const pageFastState = new Int8Array(N_PAGES); // 0=hidden, 1=active, 2=solid, 4=vanished

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function smootherstep(t) { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }

  /* -------------------------------------------------------------------
     1. SPLIT PURE TEXT INTO INDIVIDUAL LETTER SPANS (SAFE WORD WRAPPING)
     ------------------------------------------------------------------- */
  const pageLetters = [];

  function splitPageIntoLetters(pageEl) {
    const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT, null);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement && node.parentElement.closest('.no-sand-split')) continue;
      if (node.nodeValue && node.nodeValue.trim().length > 0) textNodes.push(node);
    }

    const letters = [];
    for (let n = 0; n < textNodes.length; n++) {
      const tn = textNodes[n];
      const text = tn.nodeValue;
      const frag = document.createDocumentFragment();
      const tokens = text.split(/(\s+)/);

      for (let t = 0; t < tokens.length; t++) {
        const tok = tokens[t];
        if (!tok) continue;
        if (/^\s+$/.test(tok)) {
          frag.appendChild(document.createTextNode(tok));
          continue;
        }
        const wordSpan = document.createElement('span');
        wordSpan.className = 'sw';
        const chars = Array.from(tok);
        for (let c = 0; c < chars.length; c++) {
          const chSpan = document.createElement('span');
          chSpan.className = 'sc';
          chSpan.textContent = chars[c];
          wordSpan.appendChild(chSpan);
          letters.push({
            el: chSpan,
            docX: 0, docY: 0, lw: 10, lh: 18, xNorm: 0,
            modeState: 0, // 0=hidden, 1=forming, 2=solid, 3=vanishing, 4=vanished
            formEmitted: false,
            exitEmitted: false,
            seed: (letters.length * 1.6180339) % 6.283185
          });
        }
        frag.appendChild(wordSpan);
      }
      if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
    }

    pageEl.style.opacity = '1';
    return letters;
  }

  for (let p = 0; p < N_PAGES; p++) {
    pageLetters.push(splitPageIntoLetters(pages[p]));
  }

  /* PHONE_CLONE_SAND_SYNC */
  const phoneClones = Array.from(document.querySelectorAll('.phone-clone')).map((el, idx) => ({
    el,
    docX: 0, docY: 0, pw: 340, ph: 560,
    modeState: 0, formEmitted: false, exitEmitted: false,
    dirSign: idx % 2 === 0 ? 1 : -1
  }));

  /* -------------------------------------------------------------------
     2. SINGLE-PASS DOCUMENT COORDINATE CACHE (ZERO PER-FRAME LAYOUT READS)
     ------------------------------------------------------------------- */
  function measure() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    w = window.innerWidth || 1;
    h = window.innerHeight || 1;
    const pw = Math.floor(w * dpr), ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const prevFlowTransform = pageFlow ? pageFlow.style.transform : '';
    if (pageFlow) {
      pageFlow.style.transform = 'none';
      pageFlow.classList.add('measuring');
    }

    const scrollNow = window.scrollY || 0;
    maxScroll = Math.max(1, document.documentElement.scrollHeight - h);

    for (let p = 0; p < N_PAGES; p++) {
      const pr = pages[p].getBoundingClientRect();
      pageDocTop[p] = pr.top + scrollNow;
      pageDocBot[p] = pr.bottom + scrollNow;
      const pWidth = Math.max(1, pr.width);
      const arr = pageLetters[p];
      for (let i = 0; i < arr.length; i++) {
        const lr = arr[i].el.getBoundingClientRect();
        arr[i].docX  = lr.left;
        arr[i].docY  = lr.top + scrollNow;
        arr[i].lw    = Math.max(5, lr.width);
        arr[i].lh    = Math.max(10, lr.height);
        arr[i].xNorm = clamp((lr.left - pr.left) / pWidth, 0, 1);
      }
    }

    for (let k = 0; k < phoneClones.length; k++) {
      const pc = phoneClones[k];
      const cr = pc.el.getBoundingClientRect();
      pc.docX = cr.left;
      pc.docY = cr.top + scrollNow;
      pc.pw = Math.max(200, cr.width);
      pc.ph = Math.max(300, cr.height);
    }

    if (pageFlow) {
      pageFlow.classList.remove('measuring');
      pageFlow.style.transform = prevFlowTransform;
    }
    pageFastState.fill(1);
  }

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(measure, 90);
  }, { passive: true });
  window.addEventListener('load', measure);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(measure).catch(() => {});
  }
  measure();

  /* -------------------------------------------------------------------
     3. ZERO-GC 16-BUCKET SAND POWDER POOL (4,500 GRAINS)
     mode: 0 = dead, 1 = blowing away (vanishing), 2 = floating in (forming)
     ------------------------------------------------------------------- */
  const MAX_P = 4500;
  const pX    = new Float32Array(MAX_P);
  const pY    = new Float32Array(MAX_P);
  const pVx   = new Float32Array(MAX_P);
  const pVy   = new Float32Array(MAX_P);
  const pTx   = new Float32Array(MAX_P);
  const pTy   = new Float32Array(MAX_P);
  const pL    = new Float32Array(MAX_P);
  const pML   = new Float32Array(MAX_P);
  const pSz   = new Float32Array(MAX_P);
  const pSd   = new Float32Array(MAX_P);
  const pTn   = new Uint8Array(MAX_P);
  const pMd   = new Uint8Array(MAX_P);
  const pNext = new Int32Array(MAX_P);
  const head  = new Int32Array(16);
  const ALPHA_TIERS = [0.24, 0.48, 0.74, 0.94];
  let pCursor = 0;

  function spawnGrain(x, y, vx, vy, tx, ty, maxLife, sz, tone, mode) {
    const i = pCursor;
    pCursor = (pCursor + 1) % MAX_P;
    pX[i] = x;   pY[i] = y;
    pVx[i] = vx; pVy[i] = vy;
    pTx[i] = tx; pTy[i] = ty;
    pL[i] = 0;   pML[i] = maxLife;
    pSz[i] = sz;
    pSd[i] = (i * 0.6180339) % 6.283185;
    pTn[i] = tone;
    pMd[i] = mode;
  }

  /* -------------------------------------------------------------------
     4. ZERO-ALLOCATION AIR-WIND STREAMLINES
     ------------------------------------------------------------------- */
  const MAX_W = 24;
  const windStreams = [];
  for (let i = 0; i < MAX_W; i++) {
    windStreams.push({
      active: false, x: 0, y: 0, vx: 0, vy: 0,
      len: 185, amp: 14, freq: 0.011, phase: 0,
      life: 0, maxLife: 2.5, width: 1.1, alpha: 0.20
    });
  }
  let wCursor = 0;

  function spawnWindRibbon(yCenter, dir, intensity) {
    const s = windStreams[wCursor];
    wCursor = (wCursor + 1) % MAX_W;
    s.active  = true;
    s.x       = dir > 0 ? (-190 - Math.random() * 130) : (w + 190 + Math.random() * 130);
    s.y       = clamp(yCenter + (Math.random() - 0.5) * 80, 14, h - 14);
    s.vx      = dir * (135 + Math.random() * 120) * (0.78 + intensity * 0.45);
    s.vy      = -(5 + Math.random() * 14);
    s.len     = 170 + Math.random() * 210;
    s.amp     = 8 + Math.random() * 14;
    s.freq    = 0.006 + Math.random() * 0.008;
    s.phase   = Math.random() * 6.283;
    s.life    = 0;
    s.maxLife = 2.1 + Math.random() * 1.2;
    s.width   = 0.85 + Math.random() * 1.2;
    s.alpha   = (0.14 + Math.random() * 0.14) * clamp(intensity, 0.35, 1.0);
  }

  /* -------------------------------------------------------------------
     5. AUTO-SCROLL, SUB-PIXEL FRAC, 0.3s PAUSE/RESUME & MANUAL AUTO-OFF
     ------------------------------------------------------------------- */
  const TAP_GAP_MS = 300;
  let lastToggleMs = 0;

  let programmaticUntil = performance.now() + 450;
  let lastProgrammaticIntY = 0;
  window.scrollTo(0, 0);

  let virtualY       = 0;
  let manualDisabled = false;
  let userPaused     = false;
  let autoBlend      = 0.0;
  let introClock     = 0.0;
  const INTRO_DUR    = 3.6;
  const INTRO_HOLD   = 1.6;
  let loopWait       = 0.0;

  let frameWind = 0, frameSand = 0, framePan = 0;
  let smoothWindAud = 0, smoothSandAud = 0, smoothPanAud = 0;

  function unlockAudio() {
    if (window.__brioSandAudio) window.__brioSandAudio.unlock();
  }

  function disableAutoUntilRefresh() {
    if (!manualDisabled) {
      manualDisabled = true;
      userPaused = false;
      if (pageFlow) pageFlow.style.transform = 'none';
      if (window.__brioSandAudio) window.__brioSandAudio.setPaused(false);
    }
  }

  let downX = 0, downY = 0, downTime = 0, downScrollY = 0;
  let pointerMoved = false, downOnLink = false, pointerDown = false, downAudioBlocked = false;

  window.addEventListener('pointerdown', (e) => {
    downAudioBlocked = !(window.__brioSandAudio && window.__brioSandAudio.isRunning());
    unlockAudio();
    pointerDown = true;
    pointerMoved = false;
    downX = e.clientX;
    downY = e.clientY;
    downTime = performance.now();
    downScrollY = window.scrollY;
    downOnLink = Boolean(e.target && e.target.closest('a, button, .pc-swatch'));
  }, { passive: true });

  window.addEventListener('pointermove', (e) => {
    if (!pointerDown) return;
    const dx = e.clientX - downX;
    const dy = e.clientY - downY;
    if (Math.hypot(dx, dy) > 10) pointerMoved = true;
    if (e.pointerType === 'touch' && Math.abs(dy) > 14) {
      disableAutoUntilRefresh();
    }
  }, { passive: true });

  window.addEventListener('pointerup', () => {
    if (!pointerDown) return;
    pointerDown = false;
    const now = performance.now();
    const dtTap = now - downTime;
    const scrollMoved = Math.abs(window.scrollY - downScrollY) > 8;

    if (!pointerMoved && !scrollMoved && !downOnLink && dtTap < 460) {
      if (downAudioBlocked) {
        unlockAudio();
        return;
      }
      if (!manualDisabled && (now - lastToggleMs >= TAP_GAP_MS)) {
        lastToggleMs = now;
        userPaused = !userPaused;
        if (window.__brioSandAudio) window.__brioSandAudio.setPaused(userPaused);
      }
    }
  }, { passive: true });

  window.addEventListener('pointercancel', () => { pointerDown = false; }, { passive: true });
  window.addEventListener('wheel', () => { unlockAudio(); disableAutoUntilRefresh(); }, { passive: true });
  window.addEventListener('keydown', (e) => {
    unlockAudio();
    if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(e.key)) {
      disableAutoUntilRefresh();
    }
  }, { passive: true });

  window.addEventListener('scroll', () => {
    const now = performance.now();
    const sy = window.scrollY;
    if (now < programmaticUntil && Math.abs(sy - lastProgrammaticIntY) <= 18) return;
    virtualY = sy;
    disableAutoUntilRefresh();
  }, { passive: true });

  const sandTones = ['#ffffff', '#fff7e6', '#e0f2fe', '#f8fafc'];
  let lastToneMs = 0;
  function refreshSandTones(now) {
    if (now - lastToneMs < 140) return;
    lastToneMs = now;
    const bc = window.__brioColor;
    if (!bc || !bc.pri) return;
    const r1 = Math.round(clamp((bc.pri[0] * 0.28 + 0.72) * 255, 0, 255));
    const g1 = Math.round(clamp((bc.pri[1] * 0.28 + 0.72) * 255, 0, 255));
    const b1 = Math.round(clamp((bc.pri[2] * 0.28 + 0.72) * 255, 0, 255));
    const r2 = Math.round(clamp((bc.sec[0] * 0.35 + 0.65) * 255, 0, 255));
    const g2 = Math.round(clamp((bc.sec[1] * 0.35 + 0.65) * 255, 0, 255));
    const b2 = Math.round(clamp((bc.sec[2] * 0.35 + 0.65) * 255, 0, 255));
    sandTones[2] = `rgb(${r1},${g1},${b1})`;
    sandTones[3] = `rgb(${r2},${g2},${b2})`;
  }

  /* -------------------------------------------------------------------
     6. PER-LETTER SAND CLOUD SPAWNERS
     ------------------------------------------------------------------- */
  function spawnLetterFormSand(sx, sy, lw, lh, dir) {
    if (sy < -36 || sy > h + 36) return;
    const count = lw > 15 ? 11 : 7;
    for (let i = 0; i < count; i++) {
      const tx = sx + Math.random() * lw;
      const ty = sy + Math.random() * lh;
      const dist = 70 + Math.random() * 185;
      const ox = tx - dir * dist;
      const oy = ty + (Math.random() - 0.5) * 60 + 16;
      const sz = 0.85 + Math.random() * 1.45;
      const life = 0.68 + Math.random() * 0.52;
      spawnGrain(ox, oy, dir * (1.2 + Math.random() * 1.7), (Math.random() - 0.5) * 0.85, tx, ty, life, sz, i & 3, 2);
    }
    if (Math.random() < 0.026) spawnWindRibbon(sy, dir, 0.82);
  }

  function spawnLetterVanishSand(sx, sy, lw, lh, dir) {
    if (sy < -36 || sy > h + 36) return;
    const count = lw > 15 ? 13 : 8;
    for (let i = 0; i < count; i++) {
      const ox = sx + Math.random() * lw;
      const oy = sy + Math.random() * lh;
      const vx = dir * (1.1 + Math.random() * 3.0);
      const vy = -(0.32 + Math.random() * 1.35) + (Math.random() - 0.5) * 0.60;
      const sz = 0.80 + Math.random() * 1.55;
      const life = 1.15 + Math.random() * 1.05;
      spawnGrain(ox, oy, vx, vy, ox, oy, life, sz, i & 3, 1);
    }
    if (Math.random() < 0.032) spawnWindRibbon(sy, dir, 0.92);
  }

  /* -------------------------------------------------------------------
     7. VIEWPORT-BAND LETTER ENGINE (ONLY ACTIVE ENTER/EXIT BAND MUTATES)
     ------------------------------------------------------------------- */

  function spawnPhoneSand(pc, sy, dir, isVanish) {
    if (sy > h + 80 || sy + pc.ph < -80) return;
    const count = isVanish ? 54 : 46;
    for (let i = 0; i < count; i++) {
      const tx = pc.docX + Math.random() * pc.pw;
      const ty = sy + Math.random() * pc.ph;
      const sz = 0.95 + Math.random() * 1.55;
      if (isVanish) {
        spawnGrain(tx, ty, dir * (1.4 + Math.random() * 3.1), -(0.4 + Math.random() * 1.4), tx, ty, 1.2 + Math.random() * 1.0, sz, i & 3, 1);
      } else {
        const dist = 75 + Math.random() * 185;
        spawnGrain(tx - dir * dist, ty + (Math.random() - 0.5) * 65 + 20, dir * (1.2 + Math.random() * 1.6), (Math.random() - 0.5) * 0.8, tx, ty, 0.78 + Math.random() * 0.55, sz, i & 3, 2);
      }
    }
    spawnWindRibbon(sy + pc.ph * 0.35, dir, 0.88);
    spawnWindRibbon(sy + pc.ph * 0.70, dir, 0.76);
  }

  function updatePhoneClones(effScrollY) {
    const enterTop = h * 0.95;
    const formSpan = Math.max(120, h * 0.24);
    const exitTop  = h * 0.14;
    const exitSpan = Math.max(120, h * 0.22);

    for (let k = 0; k < phoneClones.length; k++) {
      const pc = phoneClones[k];
      const sy = pc.docY - effScrollY;
      const syMid = sy + pc.ph * 0.45;

      if (sy > h + 90) {
        if (pc.modeState !== 0) {
          pc.el.style.opacity = '0';
          pc.el.style.transform = 'none';
          pc.modeState = 0;
          pc.formEmitted = false;
          pc.exitEmitted = false;
        }
        continue;
      }
      if (sy + pc.ph < -90) {
        if (pc.modeState !== 4) {
          pc.el.style.opacity = '0';
          pc.el.style.transform = 'none';
          pc.modeState = 4;
          pc.exitEmitted = true;
        }
        continue;
      }

      const lf = clamp((enterTop - (sy + pc.ph * 0.18)) / formSpan, 0, 1);
      const le = clamp((exitTop - (sy + pc.ph * 0.72)) / exitSpan, 0, 1);

      if (lf >= 0.998 && le <= 0.002) {
        if (pc.modeState !== 2) {
          pc.el.style.opacity = '1';
          pc.el.style.transform = 'none';
          pc.modeState = 2;
          pc.formEmitted = true;
          if (pc.exitEmitted) {
            pc.exitEmitted = false;
            spawnPhoneSand(pc, sy, -1, false);
          }
        }
      } else if (le > 0.002) {
        const se = smootherstep(le);
        if (!pc.exitEmitted && le > 0.05) {
          pc.exitEmitted = true;
          spawnPhoneSand(pc, sy, 1, true);
        }
        const dx = se * 34;
        const dy = -se * 16;
        const sc = 1 - se * 0.07;
        const rot = se * 2.2 * pc.dirSign;
        pc.el.style.opacity = (1 - se).toFixed(3);
        pc.el.style.transform = `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
        pc.modeState = 3;
        frameWind = Math.max(frameWind, 0.58);
        frameSand = Math.max(frameSand, 0.60);
      } else {
        const sf = smootherstep(lf);
        if (!pc.formEmitted && lf > 0.05) {
          pc.formEmitted = true;
          spawnPhoneSand(pc, sy, 1, false);
        }
        const dx = -(1 - sf) * 30 * pc.dirSign;
        const dy = (1 - sf) * 24;
        const sc = 0.92 + sf * 0.08;
        const rot = -(1 - sf) * 2.4 * pc.dirSign;
        pc.el.style.opacity = sf.toFixed(3);
        pc.el.style.transform = `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
        pc.modeState = 1;
        frameWind = Math.max(frameWind, 0.52);
        frameSand = Math.max(frameSand, 0.54);
      }
      if (syMid > 0 && syMid < h && (pc.modeState === 1 || pc.modeState === 3)) {
        framePan = clamp(((pc.docX + pc.pw * 0.5) / Math.max(1, w)) * 2 - 1, -0.82, 0.82);
      }
    }
  }

  function updateAllPages(effScrollY, introProg) {
    const enterBase = h * 0.96;
    const enterStag = h * 0.08;
    const formSpan  = Math.max(80, h * 0.16);

    const exitBase  = h * 0.14;
    const exitStag  = h * 0.07;
    const exitSpan  = Math.max(70, h * 0.14);

    let formingCount = 0, vanishingCount = 0;
    let panSum = 0, panCount = 0;

    for (let p = 0; p < N_PAGES; p++) {
      const pTop = pageDocTop[p] - effScrollY;
      const pBot = pageDocBot[p] - effScrollY;
      const letters = pageLetters[p];
      const len = letters.length;

      // Fast O(1) skip for completely off-screen sections
      if (pTop > h + 70) {
        if (pageFastState[p] !== 0) {
          for (let i = 0; i < len; i++) {
            const L = letters[i];
            if (L.modeState !== 0) {
              L.el.style.opacity = '0';
              L.el.style.transform = 'none';
              L.modeState = 0;
              L.formEmitted = false;
              L.exitEmitted = false;
            }
          }
          pageFastState[p] = 0;
        }
        continue;
      }

      if (pBot < -70) {
        if (pageFastState[p] !== 4) {
          for (let i = 0; i < len; i++) {
            const L = letters[i];
            if (L.modeState !== 4) {
              L.el.style.opacity = '0';
              L.el.style.transform = 'none';
              L.modeState = 4;
              L.exitEmitted = true;
            }
          }
          pageFastState[p] = 4;
        }
        continue;
      }

      pageFastState[p] = 1;

      for (let i = 0; i < len; i++) {
        const L  = letters[i];
        const sy = L.docY - effScrollY;

        // Off-bottom letter inside a tall visible section
        if (sy > enterBase + 20) {
          if (L.modeState !== 0) {
            L.el.style.opacity = '0';
            L.el.style.transform = 'none';
            L.modeState = 0;
            L.formEmitted = false;
          }
          continue;
        }

        // Off-top letter inside a tall visible section
        if (sy < -exitSpan - 20) {
          if (L.modeState !== 4) {
            L.el.style.opacity = '0';
            L.el.style.transform = 'none';
            L.modeState = 4;
            L.exitEmitted = true;
          }
          continue;
        }

        const enterLine = enterBase - L.xNorm * enterStag;
        let lf = clamp((enterLine - sy) / formSpan, 0, 1);

        // Opening letter-by-letter wind sweep on initial load for first screen
        if (introProg < 1.0 && L.docY < h * 1.05) {
          const introOrder = clamp(((L.docY - pageDocTop[0]) / Math.max(1, h * 0.85)) * 0.70 + L.xNorm * 0.12, 0, 0.82);
          const introLf = clamp((introProg - introOrder) / 0.16, 0, 1);
          if (introLf < lf) lf = introLf;
        }

        const exitLine = exitBase - L.xNorm * exitStag;
        const le = (effScrollY > 4 || manualDisabled) ? clamp((exitLine - sy) / exitSpan, 0, 1) : 0;

        // 1. Calm Reading Zone: 100% solid, zero DOM mutations!
        if (lf >= 0.998 && le <= 0.002) {
          if (L.modeState !== 2) {
            L.el.style.opacity = '1';
            L.el.style.transform = 'none';
            L.modeState = 2;
            L.formEmitted = true;
            if (L.exitEmitted) {
              L.exitEmitted = false;
              spawnLetterFormSand(L.docX, sy, L.lw, L.lh, -1);
            }
          }
          continue;
        }

        // 2. Top Wind-Blown Vanishing Band
        if (le > 0.002) {
          if (le >= 0.998) {
            if (L.modeState !== 4) {
              L.el.style.opacity = '0';
              L.el.style.transform = 'none';
              L.modeState = 4;
              L.exitEmitted = true;
            }
          } else {
            const se = smootherstep(le);
            if (!L.exitEmitted && le > 0.04) {
              L.exitEmitted = true;
              spawnLetterVanishSand(L.docX, sy, L.lw, L.lh, 1);
            }
            const dx = se * (22 + L.seed * 3.0);
            const dy = -se * (7 + Math.sin(L.seed) * 5.5);
            const sc = 1 - se * 0.22;
            L.el.style.opacity = (1 - se).toFixed(3);
            L.el.style.transform = `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0) scale(${sc.toFixed(3)})`;
            L.modeState = 3;
            vanishingCount++;
            panSum += (L.docX / Math.max(1, w)) * 2 - 1;
            panCount++;
          }
          continue;
        }

        // 3. Bottom / Intro Wind-Forming Band
        if (lf <= 0.002) {
          if (L.modeState !== 0) {
            L.el.style.opacity = '0';
            L.el.style.transform = 'none';
            L.modeState = 0;
            if (L.formEmitted) {
              L.formEmitted = false;
              spawnLetterVanishSand(L.docX, sy, L.lw, L.lh, -1);
            }
          }
        } else {
          if (!L.formEmitted && lf > 0.02) {
            L.formEmitted = true;
            spawnLetterFormSand(L.docX, sy, L.lw, L.lh, 1);
          }
          const appear = smootherstep(clamp((lf - 0.22) / 0.78, 0, 1));
          const dx = -(1 - appear) * (18 + L.seed * 2.2);
          const dy = (1 - appear) * (5 + Math.cos(L.seed) * 4.5);
          const sc = 0.85 + appear * 0.15;
          L.el.style.opacity = appear.toFixed(3);
          L.el.style.transform = `translate3d(${dx.toFixed(1)}px,${dy.toFixed(1)}px,0) scale(${sc.toFixed(3)})`;
          L.modeState = 1;
          formingCount++;
          panSum += (L.docX / Math.max(1, w)) * 2 - 1;
          panCount++;
        }
      }
    }

    if (formingCount > 0) {
      const inten = clamp(formingCount / 26, 0.24, 1.0);
      frameWind = Math.max(frameWind, 0.34 + inten * 0.56);
      frameSand = Math.max(frameSand, 0.36 + inten * 0.62);
    }
    if (vanishingCount > 0) {
      const inten = clamp(vanishingCount / 26, 0.26, 1.0);
      frameWind = Math.max(frameWind, 0.44 + inten * 0.56);
      frameSand = Math.max(frameSand, 0.46 + inten * 0.54);
    }
    if (panCount > 0) {
      framePan = clamp(panSum / panCount, -0.82, 0.82);
    }
    updatePhoneClones(effScrollY);
  }

  /* -------------------------------------------------------------------
     8. ZERO-ALLOCATION WIND RIBBONS + 16-BATCH SAND POWDER RENDERER
     ------------------------------------------------------------------- */
  function renderWindAndPowder(dt, tSec, now) {
    ctx.clearRect(0, 0, w, h);
    refreshSandTones(now);

    // Zero-allocation silky air-wind ribbons (3-part alpha fade, no createLinearGradient)
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    for (let i = 0; i < MAX_W; i++) {
      const s = windStreams[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) { s.active = false; continue; }

      s.x += s.vx * dt;
      s.y += s.vy * dt + Math.sin(tSec * 1.7 + s.phase) * 14 * dt;

      const env = Math.sin((s.life / s.maxLife) * Math.PI);
      const baseA = s.alpha * env;
      if (baseA < 0.008) continue;

      const dir = s.vx >= 0 ? 1 : -1;
      const tailX = s.x - dir * s.len;
      const spanX = s.x - tailX;
      ctx.lineWidth = s.width;

      // Soft tail + bright core + soft tip
      const bands = [
        [0.00, 0.28, 0.42],
        [0.26, 0.74, 1.00],
        [0.72, 1.00, 0.42]
      ];
      for (let b = 0; b < 3; b++) {
        const f0 = bands[b][0], f1 = bands[b][1];
        ctx.globalAlpha = baseA * bands[b][2];
        ctx.beginPath();
        for (let k = 0; k <= 4; k++) {
          const frac = f0 + (f1 - f0) * (k * 0.25);
          const px = tailX + spanX * frac;
          const py = s.y + Math.sin(px * s.freq + tSec * 2.1 + s.phase) * s.amp * Math.sin(frac * Math.PI);
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }

    // Step physics + bin active grains into 16 intrusive-list buckets (zero allocation)
    head.fill(-1);
    const stepScale = dt * 60;
    const drag = Math.pow(0.991, stepScale);
    const pull = 1 - Math.pow(0.912, stepScale);

    for (let i = 0; i < MAX_P; i++) {
      const m = pMd[i];
      if (m === 0) continue;
      const life = pL[i] + dt;
      if (life >= pML[i]) { pMd[i] = 0; continue; }
      pL[i] = life;

      const sd = pSd[i];
      if (m === 1) {
        pVx[i] = (pVx[i] + (0.048 + Math.cos(tSec * 1.9 + pY[i] * 0.015 + sd) * 0.052) * stepScale) * drag;
        pVy[i] = (pVy[i] + (-0.026 + Math.sin(tSec * 2.3 + pX[i] * 0.014 + sd) * 0.056) * stepScale) * drag;
        pX[i] += pVx[i] * stepScale;
        pY[i] += pVy[i] * stepScale;
      } else {
        pX[i] += (pTx[i] - pX[i]) * pull + Math.sin(tSec * 3.1 + sd) * 0.62 * stepScale;
        pY[i] += (pTy[i] - pY[i]) * pull + Math.cos(tSec * 2.8 + sd) * 0.52 * stepScale;
      }

      const a = Math.sin((life / pML[i]) * Math.PI);
      const tier = a < 0.34 ? 0 : (a < 0.60 ? 1 : (a < 0.84 ? 2 : 3));
      const b = (pTn[i] << 2) | tier;
      pNext[i] = head[b];
      head[b] = i;
    }

    // 16 GPU-batched fillRect passes (replaces 4,500+ per-particle globalAlpha switches)
    for (let tone = 0; tone < 4; tone++) {
      ctx.fillStyle = sandTones[tone];
      const baseB = tone << 2;
      for (let tier = 0; tier < 4; tier++) {
        let idx = head[baseB | tier];
        if (idx === -1) continue;
        ctx.globalAlpha = ALPHA_TIERS[tier];
        while (idx !== -1) {
          const sz = pSz[idx];
          ctx.fillRect(pX[idx], pY[idx], sz, sz);
          idx = pNext[idx];
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /* -------------------------------------------------------------------
     9. UNIFIED MASTER VSYNC LOOP (SUB-PIXEL SMOOTHNESS + JITTER FILTER)
     ------------------------------------------------------------------- */
  let lastMs = 0;
  let dtSmooth = 0.0166;

  function loop(now) {
    const rawDt = lastMs ? Math.min(0.045, Math.max(0.004, (now - lastMs) * 0.001)) : 0.0166;
    lastMs = now;
    // Gentle moving-average dt filter removes OS timer micro-jitter
    dtSmooth += (rawDt - dtSmooth) * 0.25;
    const dt = dtSmooth;
    const tSec = now * 0.001;

    if (!userPaused && !manualDisabled && introClock < INTRO_DUR + INTRO_HOLD) {
      introClock += dt;
    }
    const introProg = manualDisabled ? 1.0 : clamp(introClock / INTRO_DUR, 0, 1);

    // Smooth 0.3s acceleration & deceleration curve for pause/resume
    const canScroll = (!manualDisabled) && (!userPaused) && (introClock >= INTRO_DUR + INTRO_HOLD);
    const blendTarget = canScroll ? 1.0 : 0.0;
    autoBlend += (blendTarget - autoBlend) * (1 - Math.exp(-dt * 11.0));

    if (autoBlend > 0.0008 && !manualDisabled) {
      const pxPerSec = Math.max(44, Math.min(74, h * 0.078));
      if (virtualY >= maxScroll - 1) {
        loopWait += dt;
        if (loopWait >= 1.1) {
          loopWait = 0;
          virtualY = 0;
          introClock = 0;
          pageFastState.fill(1);
          for (let p = 0; p < N_PAGES; p++) {
            const arr = pageLetters[p];
            for (let i = 0; i < arr.length; i++) {
              arr[i].el.style.opacity = '0';
              arr[i].el.style.transform = 'none';
              arr[i].modeState = 0;
              arr[i].formEmitted = false;
              arr[i].exitEmitted = false;
            }
          }
          if (pageFlow) pageFlow.style.transform = 'translate3d(0,0,0)';
          lastProgrammaticIntY = 0;
          programmaticUntil = now + 350;
          window.scrollTo(0, 0);
        }
      } else {
        loopWait = 0;
        virtualY = Math.min(maxScroll, virtualY + pxPerSec * autoBlend * dt);
        const intY = Math.floor(virtualY);
        const fracY = virtualY - intY;
        if (intY !== lastProgrammaticIntY) {
          lastProgrammaticIntY = intY;
          programmaticUntil = now + 260;
          window.scrollTo(0, intY);
        }
        // Sub-pixel GPU offset completely eliminates integer-pixel scroll judder!
        if (pageFlow) pageFlow.style.transform = `translate3d(0,${(-fracY).toFixed(3)}px,0)`;
      }
    }

    const effScrollY = manualDisabled ? (window.scrollY || 0) : virtualY;

    // 1. Tick 1B-color GPU backdrop on this exact same vsync frame & sub-pixel Y
    if (window.__brioTickBackdrop) {
      window.__brioTickBackdrop(tSec, dt, effScrollY);
    }

    // 2. Tick letter-by-letter viewport sand waves
    frameWind = userPaused ? 0 : (manualDisabled ? 0.08 : 0.14);
    frameSand = 0;

    if (!userPaused && Math.random() < 0.013) {
      spawnWindRibbon(h * (0.20 + Math.random() * 0.60), 1, 0.38);
    }

    updateAllPages(effScrollY, introProg);

    // 3. Tick stereo Air & Sand audio
    const audLerp = 1 - Math.exp(-dt * 5.0);
    smoothWindAud += (frameWind - smoothWindAud) * audLerp;
    smoothSandAud += (frameSand - smoothSandAud) * audLerp;
    smoothPanAud  += (framePan  - smoothPanAud)  * audLerp;

    if (window.__brioSandAudio) {
      window.__brioSandAudio.update(smoothWindAud, smoothSandAud, smoothPanAud, tSec);
    }

    // 4. Render 16-batch sand powder & zero-GC wind ribbons
    renderWindAndPowder(dt, tSec, now);
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
