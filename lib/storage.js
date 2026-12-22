// Storage helpers separating in-memory session captures (RAM only) from user settings (local).

import { DEFAULT_SETTINGS, STORAGE_KEYS } from './constants.js';

/**
 * Retrieve persisted extension settings merged with defaults.
 */
export async function getSettings() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LOCAL_SETTINGS);
  const stored = result[STORAGE_KEYS.LOCAL_SETTINGS] || {};
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    enabledStores:
      Array.isArray(stored.enabledStores) && stored.enabledStores.length > 0
        ? stored.enabledStores
        : [...DEFAULT_SETTINGS.enabledStores],
  };
}

/**
 * Save partial or full settings updates.
 * @param {Partial<typeof DEFAULT_SETTINGS>} patch
 */
export async function saveSettings(patch) {
  const current = await getSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ [STORAGE_KEYS.LOCAL_SETTINGS]: next });
  return next;
}

/**
 * Store the latest captured frame strictly in RAM (chrome.storage.session).
 * Never written to disk and cleared automatically when Chrome closes.
 */
export async function saveSessionCapture(capturePayload) {
  await chrome.storage.session.set({ [STORAGE_KEYS.SESSION_CAPTURE]: capturePayload });
  return capturePayload;
}

export async function getSessionCapture() {
  const result = await chrome.storage.session.get(STORAGE_KEYS.SESSION_CAPTURE);
  return result[STORAGE_KEYS.SESSION_CAPTURE] || null;
}

export async function clearSessionMemory() {
  await chrome.storage.session.remove([
    STORAGE_KEYS.SESSION_CAPTURE,
    STORAGE_KEYS.SESSION_ANALYSIS,
  ]);
}

export async function saveSessionAnalysis(analysis) {
  await chrome.storage.session.set({ [STORAGE_KEYS.SESSION_ANALYSIS]: analysis });
  return analysis;
}

export async function getSessionAnalysis() {
  const result = await chrome.storage.session.get(STORAGE_KEYS.SESSION_ANALYSIS);
  return result[STORAGE_KEYS.SESSION_ANALYSIS] || null;
}

/**
 * Save lightweight bookmarked look metadata (no raw screenshot stored on disk).
 */
export async function getSavedLooks() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LOCAL_SAVED);
  return Array.isArray(result[STORAGE_KEYS.LOCAL_SAVED]) ? result[STORAGE_KEYS.LOCAL_SAVED] : [];
}

export async function addSavedLook(look) {
  const looks = await getSavedLooks();
  const next = [look, ...looks.filter((item) => item.id !== look.id)].slice(0, 30);
  await chrome.storage.local.set({ [STORAGE_KEYS.LOCAL_SAVED]: next });
  return next;
}

export async function removeSavedLook(id) {
  const looks = await getSavedLooks();
  const next = looks.filter((item) => item.id !== id);
  await chrome.storage.local.set({ [STORAGE_KEYS.LOCAL_SAVED]: next });
  return next;
}
