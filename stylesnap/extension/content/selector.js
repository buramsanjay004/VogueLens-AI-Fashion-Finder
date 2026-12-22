// On-demand clothing item selector overlay injected ONLY when the user clicks "Select Item on Page".
// Self-removes cleanly on selection or Escape. Never reads DOM text, cookies, or credentials.

(() => {
  const OVERLAY_ID = 'stylesnap-item-selector-overlay';
  const existing = document.getElementById(OVERLAY_ID);
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483647',
    background: 'rgba(18, 15, 14, 0.35)',
    cursor: 'crosshair',
    userSelect: 'none',
    touchAction: 'none',
  });

  const banner = document.createElement('div');
  banner.textContent = 'StyleSnap: Drag a box around the clothing item you want • Press Esc to cancel';
  Object.assign(banner.style, {
    position: 'fixed',
    top: '16px',
    left: '50%',
    transform: 'translateX(-50%)',
    background: '#1c1615',
    color: '#ffffff',
    padding: '8px 14px',
    borderRadius: '999px',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: '12.5px',
    fontWeight: '600',
    boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
    pointerEvents: 'none',
  });

  const box = document.createElement('div');
  Object.assign(box.style, {
    position: 'fixed',
    border: '2px solid #ffffff',
    outline: '2px solid #c9465c',
    background: 'rgba(255, 255, 255, 0.08)',
    borderRadius: '6px',
    display: 'none',
    pointerEvents: 'none',
  });

  overlay.appendChild(banner);
  overlay.appendChild(box);
  document.documentElement.appendChild(overlay);

  let startX = 0;
  let startY = 0;
  let dragging = false;

  const cleanup = () => {
    window.removeEventListener('keydown', onKeyDown, true);
    overlay.remove();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
    }
  };

  const onDown = (e) => {
    e.preventDefault();
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    box.style.display = 'block';
    box.style.left = `${startX}px`;
    box.style.top = `${startY}px`;
    box.style.width = '0px';
    box.style.height = '0px';
  };

  const onMove = (e) => {
    if (!dragging) return;
    const x1 = Math.min(startX, e.clientX);
    const y1 = Math.min(startY, e.clientY);
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);
    box.style.left = `${x1}px`;
    box.style.top = `${y1}px`;
    box.style.width = `${w}px`;
    box.style.height = `${h}px`;
  };

  const onUp = (e) => {
    if (!dragging) return;
    dragging = false;
    const x1 = Math.max(0, Math.min(startX, e.clientX));
    const y1 = Math.max(0, Math.min(startY, e.clientY));
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);

    cleanup();

    if (w < 24 || h < 24) return;

    // Normalize relative to visible viewport
    const crop = {
      x: Math.max(0, Math.min(1, x1 / window.innerWidth)),
      y: Math.max(0, Math.min(1, y1 / window.innerHeight)),
      w: Math.max(0.03, Math.min(1, w / window.innerWidth)),
      h: Math.max(0.03, Math.min(1, h / window.innerHeight)),
    };

    // Wait one animation frame after removing overlay so captured screenshot is clean
    requestAnimationFrame(() => {
      chrome.runtime.sendMessage({ type: 'REGION_SELECTED', crop });
    });
  };

  overlay.addEventListener('pointerdown', onDown);
  overlay.addEventListener('pointermove', onMove);
  overlay.addEventListener('pointerup', onUp);
  window.addEventListener('keydown', onKeyDown, true);
})();
