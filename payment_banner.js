(function () {
  'use strict';
  const params = new URLSearchParams(window.location.search);
  if (params.get('payment') !== 'success') return;
  const devId = (params.get('device_id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const bar = document.createElement('div');
  bar.className = 'pay-success-banner';
  bar.setAttribute('role', 'status');
  bar.innerHTML =
    `<span>&#10003; <strong>BrioDesk Pro Activated</strong>${devId ? ` for Device ID <code>${devId}</code>` : ''} &mdash; Return to the BrioDesk app to start controlling.</span>` +
    `<button type="button" aria-label="Dismiss">&times;</button>`;
  bar.querySelector('button').addEventListener('click', () => bar.remove());
  document.body.appendChild(bar);
})();
