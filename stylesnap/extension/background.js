// StyleSnap Service Worker (Manifest V3)
// Captures visible tab strictly in memory on explicit user click or region selection.

import { STORAGE_KEYS, detectSiteLabel, isCapturableUrl } from './lib/config.js';

async function captureActiveTabInMemory(crop = null) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || typeof tab.windowId !== 'number') {
    throw new Error('No active browser tab found.');
  }
  if (!isCapturableUrl(tab.url || '')) {
    throw new Error(
      'Chrome blocks screen capture on internal browser pages (like chrome:// or the Web Store). Switch to Instagram, Facebook, Pinterest, or YouTube.'
    );
  }

  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 92 });
  } catch (err) {
    throw new Error(
      `Screen capture failed (${err?.message || 'permission needed'}). Click the StyleSnap icon directly on the webpage.`
    );
  }

  const payload = {
    dataUrl,
    crop: crop || { x: 0, y: 0, w: 1, h: 1 },
    pageTitle: tab.title || '',
    pageUrl: tab.url || '',
    siteLabel: detectSiteLabel(tab.url || ''),
    capturedAt: Date.now(),
  };

  // Strictly RAM-only session storage (cleared when browser closes)
  await chrome.storage.session.set({ [STORAGE_KEYS.SESSION_CAPTURE]: payload });
  return payload;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return false;

  if (message.type === 'CAPTURE_VISIBLE_TAB') {
    captureActiveTabInMemory(message.crop || null)
      .then((payload) => sendResponse({ ok: true, payload }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Capture failed.' }));
    return true;
  }

  if (message.type === 'START_PAGE_SELECTOR') {
    (async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab || !isCapturableUrl(tab.url || '')) {
          throw new Error('Item selector cannot run on restricted chrome:// pages.');
        }
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['content/selector.js'],
        });
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Could not start item selector.' });
      }
    })();
    return true;
  }

  if (message.type === 'REGION_SELECTED' && sender.tab) {
    (async () => {
      try {
        const payload = await captureActiveTabInMemory(message.crop);
        await chrome.storage.session.set({ [STORAGE_KEYS.SESSION_CAPTURE]: payload });
        // Try reopening popup if supported (Chrome 127+); otherwise next icon click immediately runs with cropped selection!
        if (typeof chrome.action?.openPopup === 'function') {
          chrome.action.openPopup().catch(() => {});
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Region capture failed.' });
      }
    })();
    return true;
  }

  if (message.type === 'CLEAR_SESSION') {
    chrome.storage.session
      .remove([STORAGE_KEYS.SESSION_CAPTURE, STORAGE_KEYS.SESSION_RESULT])
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  return false;
});
