// Service Worker (Manifest V3)
// Phase 1 foundation: reliable one-click in-memory tab capture for Instagram, Facebook, Pinterest.

import {
  STORAGE_KEYS,
  detectPlatform,
  estimateDataUrlBytes,
  isCapturableUrl,
} from './lib/constants.js';
import { saveSessionCapture } from './lib/storage.js';

const CONTEXT_MENU_ID = 'voguelens-capture-tab';
const MIN_CAPTURE_INTERVAL_MS = 550;

let lastCaptureAt = 0;
let memoryFallbackCapture = null;

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'VogueLens: Find similar dresses in view',
      contexts: ['page', 'image', 'video'],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

/**
 * Capture the currently visible tab strictly in memory.
 * Uses PNG first for crisp cropping; if session storage quota rejects a huge 4K frame,
 * retries with high-quality JPEG so the frame stays reliably in RAM.
 */
async function captureVisibleTabToMemory(tab, trigger = 'action_click') {
  if (!tab || typeof tab.windowId !== 'number') {
    throw new Error('No active browser tab found to capture.');
  }

  if (!isCapturableUrl(tab.url || '')) {
    throw new Error(
      'Chrome blocks screen capture on internal pages (like chrome:// or the Web Store). Switch to Instagram, Facebook, or Pinterest and try again.'
    );
  }

  const now = Date.now();
  if (now - lastCaptureAt < MIN_CAPTURE_INTERVAL_MS) {
    if (memoryFallbackCapture) {
      return memoryFallbackCapture;
    }
  }
  lastCaptureAt = now;

  let format = 'png';
  let dataUrl;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } catch (pngError) {
    const message = String(pngError?.message || pngError);
    if (message.includes('activeTab') || message.includes('permission')) {
      throw new Error(
        'Capture permission is required for this tab. Click the VogueLens toolbar icon directly on the page to grant one-time access.'
      );
    }
    // Retry with JPEG if PNG fails unexpectedly
    format = 'jpeg';
    dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: 'jpeg',
      quality: 92,
    });
  }

  const platform = detectPlatform(tab.url || '');
  const payload = {
    id: `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    dataUrl,
    format,
    sizeBytes: estimateDataUrlBytes(dataUrl),
    capturedAt: Date.now(),
    trigger,
    tab: {
      id: tab.id,
      windowId: tab.windowId,
      title: tab.title || platform.label,
      url: tab.url || '',
    },
    platform,
    storageMode: 'ram_session',
  };

  // If a huge Retina PNG exceeds ~7.5 MB, fall back to crisp JPEG for session storage safety
  if (payload.sizeBytes > 7.5 * 1024 * 1024 && format === 'png') {
    const jpegUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: 'jpeg',
      quality: 90,
    });
    payload.dataUrl = jpegUrl;
    payload.format = 'jpeg';
    payload.sizeBytes = estimateDataUrlBytes(jpegUrl);
  }

  memoryFallbackCapture = payload;

  try {
    await saveSessionCapture(payload);
  } catch {
    // If session storage still rejects due to quota, keep in worker RAM and let side panel fetch via runtime message
    payload.storageMode = 'ram_worker';
  }

  // Broadcast live update to any open side panel
  chrome.runtime
    .sendMessage({ type: 'FRAME_CAPTURED', payload })
    .catch(() => {
      // Side panel may still be initializing; it will pull from session storage on load.
    });

  return payload;
}

function broadcastCaptureError(errorMessage) {
  chrome.runtime
    .sendMessage({ type: 'CAPTURE_ERROR', error: errorMessage })
    .catch(() => {
      // Ignore if side panel is not yet listening
    });
}

function handleUserInvokedCapture(tab, trigger) {
  // CRITICAL MV3 RULE: Call chrome.sidePanel.open() synchronously in the first tick
  // before any await, so Chrome preserves the user gesture token.
  if (tab && typeof tab.windowId === 'number') {
    try {
      chrome.sidePanel.open({ windowId: tab.windowId }, () => {
        // Consume lastError to avoid unchecked runtime errors
        void chrome.runtime.lastError;
      });
    } catch {
      // Fallback handled silently
    }
  }

  // Immediately capture the visible viewport in parallel (never captures the side panel UI)
  captureVisibleTabToMemory(tab, trigger).catch((err) => {
    const message = err?.message || 'Unable to capture the current tab.';
    memoryFallbackCapture = null;
    chrome.storage.session
      .set({ voguelens_last_error: message })
      .catch(() => {});
    broadcastCaptureError(message);
  });
}

chrome.action.onClicked.addListener((tab) => {
  handleUserInvokedCapture(tab, 'toolbar_click');
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === CONTEXT_MENU_ID && tab) {
    handleUserInvokedCapture(tab, 'context_menu');
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'capture-fashion') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) {
    handleUserInvokedCapture(tab, 'keyboard_shortcut');
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return false;

  if (message.type === 'RECAPTURE_ACTIVE_TAB') {
    (async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (!tab) {
          throw new Error('Could not locate an active tab to capture.');
        }
        const payload = await captureVisibleTabToMemory(tab, 'sidepanel_recapture');
        sendResponse({ ok: true, payload });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Capture failed.' });
      }
    })();
    return true;
  }

  if (message.type === 'GET_LATEST_CAPTURE') {
    (async () => {
      try {
        const sessionData = await chrome.storage.session.get([
          STORAGE_KEYS.SESSION_CAPTURE,
          'voguelens_last_error',
        ]);
        const payload = sessionData[STORAGE_KEYS.SESSION_CAPTURE] || memoryFallbackCapture || null;
        const lastError = sessionData.voguelens_last_error || null;
        if (lastError) {
          await chrome.storage.session.remove('voguelens_last_error');
        }
        sendResponse({ ok: true, payload, lastError });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Failed to read session capture.' });
      }
    })();
    return true;
  }

  if (message.type === 'CLEAR_MEMORY') {
    memoryFallbackCapture = null;
    chrome.storage.session
      .remove([
        STORAGE_KEYS.SESSION_CAPTURE,
        STORAGE_KEYS.SESSION_ANALYSIS,
        'voguelens_last_error',
      ])
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'Failed to clear memory.' }));
    return true;
  }

  return false;
});
