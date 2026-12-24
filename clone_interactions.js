(function () {
  'use strict';

  const THEMES = {
    cyan:    { hex: '#06b6d4', bg: '#071b24', icoBg: 'rgba(6,182,212,0.18)' },
    emerald: { hex: '#10b981', bg: '#071f18', icoBg: 'rgba(16,185,129,0.18)' },
    blue:    { hex: '#3b82f6', bg: '#0b1830', icoBg: 'rgba(59,130,246,0.18)' },
    amber:   { hex: '#f59e0b', bg: '#1c150a', icoBg: 'rgba(245,158,11,0.18)' },
    rose:    { hex: '#f43f5e', bg: '#220c14', icoBg: 'rgba(244,63,94,0.18)' },
    violet:  { hex: '#8b5cf6', bg: '#160e2a', icoBg: 'rgba(139,92,246,0.18)' }
  };

  window.addEventListener('DOMContentLoaded', () => {
    const banner = document.getElementById('pcTrustBanner');
    const ico = document.getElementById('pcTrustIco');
    const lbl = document.getElementById('pcTrustLabel');
    const swatches = document.querySelectorAll('.pc-swatch');
    if (!banner || !swatches.length) return;

    swatches.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = btn.dataset.accent;
        const th = THEMES[key] || THEMES.amber;
        banner.style.borderColor = th.hex;
        banner.style.background = th.bg;
        if (ico) { ico.style.background = th.icoBg; ico.style.color = th.hex; }
        if (lbl) lbl.style.color = th.hex;
        swatches.forEach((s) => {
          const on = s === btn;
          s.classList.toggle('active', on);
          s.style.borderColor = on ? th.hex : '#233046';
          s.style.background = on ? th.bg : '#0a101d';
        });
      });
    });
  });
})();
