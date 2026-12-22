// VogueLens Side Panel Controller
// Connects Phase 1 (In-memory capture & crop), Phase 2 (Feature ID), and Phase 3 (Store search).

import {
  BUDGET_PRESETS,
  FASHION_TAXONOMY,
  QUICK_GARMENT_CHIPS,
  STORES,
  formatBytes,
} from '../lib/constants.js';
import {
  addSavedLook,
  clearSessionMemory,
  getSavedLooks,
  getSessionAnalysis,
  getSettings,
  removeSavedLook,
  saveSessionAnalysis,
  saveSettings,
} from '../lib/storage.js';
import {
  cropDataUrl,
  getPresetCropRect,
  loadImage,
} from '../lib/image-utils.js';
import {
  analyzeGarmentFeatures,
  buildSearchQuery,
  quickScanOutfitStage1,
  testGeminiApiKey,
} from '../lib/feature-extractor.js';
import {
  buildStoreCards,
  findSimilarProducts,
} from '../lib/product-search.js';

// --- App State ---
const state = {
  settings: null,
  capture: null,
  sourceImage: null,
  cropRect: { x: 0.24, y: 0.08, w: 0.42, h: 0.84 },
  croppedDataUrl: null,
  activePreset: 'instagram',
  analysis: null,
  searchResult: null,
  selectedBudget: 'any',
  activeStoreFilter: 'all',
  drag: null,
  view: 'main',
  stage1Scan: null,
  stage1Seq: 0,
  stage1Timer: null,
};

// --- DOM Shortcuts ---
const $ = (id) => document.getElementById(id);

const els = {
  banner: $('banner'),
  bannerText: $('banner-text'),
  bannerClose: $('banner-close'),

  viewMain: $('view-main'),
  viewSaved: $('view-saved'),
  viewSettings: $('view-settings'),

  navSaved: $('btn-nav-saved'),
  navSettings: $('btn-nav-settings'),
  recaptureTop: $('btn-recapture-top'),

  stepPills: Array.from(document.querySelectorAll('.phase-pill')),

  emptyState: $('empty-state'),
  phase1Card: $('phase-1-card'),
  phase2Card: $('phase-2-card'),
  phase3Card: $('phase-3-card'),

  captureEmptyBtn: $('btn-capture-empty'),
  platformBadge: $('platform-badge'),
  metaSize: $('capture-meta-size'),
  metaTime: $('capture-meta-time'),
  metaDims: $('capture-meta-dims'),
  cropCanvas: $('crop-canvas'),
  cropHintOverlay: $('crop-hint-overlay'),
  croppedPreviewImg: $('cropped-preview-img'),
  croppedDims: $('cropped-dims'),
  copyCropBtn: $('btn-copy-crop'),
  stage1AiBadge: $('stage1-ai-badge'),
  stage1AiResults: $('stage1-ai-results'),
  stage1AiNote: $('stage1-ai-note'),
  stage1AiNoteText: $('stage1-ai-note-text'),
  stage1RescanBtn: $('btn-stage1-rescan'),
  stage1AddKeyBtn: $('btn-stage1-add-key'),
  clearRamBtn: $('btn-clear-ram'),
  recaptureBtn: $('btn-recapture'),
  analyzeBtn: $('btn-analyze'),

  analysisProviderBadge: $('analysis-provider-badge'),
  analysisWarning: $('analysis-warning'),
  analysisWarningText: $('analysis-warning-text'),
  setupAiInlineBtn: $('btn-setup-ai-inline'),
  analysisSummary: $('analysis-summary'),
  swatchRow: $('swatch-row'),
  quickGenderChips: $('quick-gender-chips'),
  quickGarmentChips: $('quick-garment-chips'),
  featureGrid: $('feature-grid'),
  styleTagsRow: $('style-tags-row'),
  searchQueryInput: $('search-query-input'),
  resetQueryBtn: $('btn-reset-query'),
  saveLookBtn: $('btn-save-look'),
  searchProductsBtn: $('btn-search-products'),

  searchProviderBadge: $('search-provider-badge'),
  searchNotice: $('search-notice'),
  budgetChips: $('budget-chips'),
  storeFilterChips: $('store-filter-chips'),
  liveProductsSection: $('live-products-section'),
  liveProductsCount: $('live-products-count'),
  liveProductsGrid: $('live-products-grid'),
  storeLinksList: $('store-links-list'),
  openAllStoresBtn: $('btn-open-all-stores'),

  savedLooksList: $('saved-looks-list'),

  settingsForm: $('settings-form'),
  setAnalysisProvider: $('set-analysis-provider'),
  setSearchProvider: $('set-search-provider'),
  setGeminiKey: $('set-gemini-key'),
  testGeminiBtn: $('btn-test-gemini'),
  geminiTestStatus: $('gemini-test-status'),
  setGeminiModel: $('set-gemini-model'),
  setVisionKey: $('set-vision-key'),
  setSerpKey: $('set-serp-key'),
  setImgbbKey: $('set-imgbb-key'),
  setGender: $('set-gender'),
  setRegion: $('set-region'),
  setAutoAnalyze: $('set-auto-analyze'),
  setStoreChecks: $('set-store-checks'),
  settingsClearRamBtn: $('btn-settings-clear-ram'),
};

// --- Initialization ---
async function init() {
  state.settings = await getSettings();
  populateSettingsForm();
  renderBudgetChips();
  renderStoreFilterChips();
  bindEvents();

  // Fetch latest capture from background / RAM session storage
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_LATEST_CAPTURE' });
    if (response?.lastError) {
      showBanner(response.lastError, 'error');
    }
    if (response?.payload) {
      await applyCapture(response.payload, { autoAnalyzeAllowed: false });
      const cachedAnalysis = await getSessionAnalysis();
      if (cachedAnalysis && cachedAnalysis.captureId === response.payload.id) {
        state.analysis = cachedAnalysis.features;
        renderAnalysis(state.analysis);
        await runProductSearch({ silent: true });
      }
    }
  } catch {
    showBanner('Ready to capture. Open Instagram, Facebook, or Pinterest and click Capture.', 'info');
  }

  // Listen for live captures triggered by toolbar click, shortcut, or context menu
  chrome.runtime.onMessage.addListener((message) => {
    if (!message?.type) return;
    if (message.type === 'FRAME_CAPTURED' && message.payload) {
      switchView('main');
      applyCapture(message.payload, { autoAnalyzeAllowed: true });
    } else if (message.type === 'CAPTURE_ERROR' && message.error) {
      showBanner(message.error, 'error');
    }
  });
}

function bindEvents() {
  els.bannerClose.addEventListener('click', hideBanner);

  els.captureEmptyBtn.addEventListener('click', triggerRecapture);
  els.recaptureBtn.addEventListener('click', triggerRecapture);
  els.recaptureTop.addEventListener('click', triggerRecapture);

  els.navSaved.addEventListener('click', async () => {
    await renderSavedLooks();
    switchView(state.view === 'saved' ? 'main' : 'saved');
  });

  els.navSettings.addEventListener('click', () => {
    populateSettingsForm();
    switchView(state.view === 'settings' ? 'main' : 'settings');
  });

  document.querySelectorAll('[data-back-main]').forEach((btn) => {
    btn.addEventListener('click', () => switchView('main'));
  });

  els.stepPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      switchView('main');
      const step = pill.dataset.step;
      const target =
        step === '1' ? els.phase1Card : step === '2' ? els.phase2Card : els.phase3Card;
      if (target && !target.classList.contains('hidden')) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  // Crop presets
  document.querySelectorAll('[data-crop-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.sourceImage) return;
      const preset = btn.dataset.cropPreset;
      state.activePreset = preset;
      state.cropRect = getPresetCropRect(
        preset,
        state.sourceImage.naturalWidth,
        state.sourceImage.naturalHeight
      );
      highlightPresetButton(preset);
      drawCropCanvas();
      refreshCroppedPreview();
    });
  });

  // Canvas drag events for cropping
  els.cropCanvas.addEventListener('pointerdown', onCropPointerDown);
  els.cropCanvas.addEventListener('pointermove', onCropPointerMove);
  els.cropCanvas.addEventListener('pointerup', onCropPointerUp);
  els.cropCanvas.addEventListener('pointercancel', onCropPointerUp);

  els.copyCropBtn.addEventListener('click', copyCroppedImage);
  els.clearRamBtn.addEventListener('click', handleClearMemory);
  els.settingsClearRamBtn.addEventListener('click', handleClearMemory);

  els.analyzeBtn.addEventListener('click', runFeatureAnalysis);
  els.resetQueryBtn.addEventListener('click', () => {
    if (!state.analysis) return;
    const rebuilt = buildSearchQuery(state.analysis, { gender: state.settings.gender });
    els.searchQueryInput.value = rebuilt;
    state.analysis.searchQuery = rebuilt;
    refreshStoreCardsOnly();
  });

  els.searchQueryInput.addEventListener('input', () => {
    refreshStoreCardsOnly();
  });

  els.saveLookBtn.addEventListener('click', handleSaveLook);
  els.searchProductsBtn.addEventListener('click', () => runProductSearch({ silent: false }));
  els.openAllStoresBtn.addEventListener('click', openAllVisibleStores);

  els.settingsForm.addEventListener('submit', handleSaveSettings);
  els.setupAiInlineBtn.addEventListener('click', openAiKeySetup);
  els.stage1AddKeyBtn.addEventListener('click', openAiKeySetup);
  els.stage1RescanBtn.addEventListener('click', () => runStage1QuickDetect({ immediate: true }));
  els.testGeminiBtn.addEventListener('click', handleTestGeminiKey);
}

function openAiKeySetup() {
  populateSettingsForm();
  switchView('settings');
  setTimeout(() => {
    els.setGeminiKey.focus();
    els.setGeminiKey.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 50);
}

async function handleTestGeminiKey() {
  const key = els.setGeminiKey.value.trim();
  const preferredModel = els.setGeminiModel.value.trim() || 'gemini-3.5-flash';
  els.geminiTestStatus.classList.add('hidden');
  setButtonLoading(els.testGeminiBtn, true, 'Test Key', 'Testing...');

  try {
    const result = await testGeminiApiKey(key, preferredModel);
    els.setGeminiModel.value = result.model;
    els.geminiTestStatus.textContent = `Connected! AI Vision ready using ${result.model}. Click Save Settings to enable.`;
    els.geminiTestStatus.className = 'field-status is-ok';
  } catch (err) {
    els.geminiTestStatus.textContent = `Key test failed: ${err?.message || 'Check your API key.'}`;
    els.geminiTestStatus.className = 'field-status is-err';
  } finally {
    setButtonLoading(els.testGeminiBtn, false, 'Test Key', 'Testing...');
  }
}

// --- View & Banner Helpers ---
function switchView(name) {
  state.view = name;
  els.viewMain.classList.toggle('hidden', name !== 'main');
  els.viewSaved.classList.toggle('hidden', name !== 'saved');
  els.viewSettings.classList.toggle('hidden', name !== 'settings');
  els.navSaved.classList.toggle('is-active', name === 'saved');
  els.navSettings.classList.toggle('is-active', name === 'settings');
}

function updateStepper(activeStep) {
  els.stepPills.forEach((pill) => {
    const step = Number(pill.dataset.step);
    pill.classList.toggle('is-active', step === activeStep);
    pill.classList.toggle('is-done', step < activeStep);
  });
}

function showBanner(text, type = 'info') {
  els.bannerText.textContent = text;
  els.banner.className = `banner is-${type}`;
}

function hideBanner() {
  els.banner.classList.add('hidden');
}

function setButtonLoading(button, loading, idleText, loadingText) {
  button.disabled = loading;
  if (loading) {
    button.innerHTML = `<span class="spinner"></span><span>${loadingText}</span>`;
  } else {
    button.textContent = idleText;
  }
}

// --- Phase 1: Capture & Interactive Canvas Crop ---
async function triggerRecapture() {
  hideBanner();
  switchView('main');
  setButtonLoading(els.recaptureBtn, true, 'Recapture', 'Capturing...');
  els.captureEmptyBtn.disabled = true;

  try {
    const response = await chrome.runtime.sendMessage({ type: 'RECAPTURE_ACTIVE_TAB' });
    if (!response?.ok) {
      throw new Error(response?.error || 'Could not capture the current tab.');
    }
    await applyCapture(response.payload, { autoAnalyzeAllowed: true });
    showBanner(`Captured ${response.payload.platform.label} frame in memory.`, 'success');
  } catch (err) {
    showBanner(err.message || 'Capture failed.', 'error');
  } finally {
    setButtonLoading(els.recaptureBtn, false, 'Recapture', 'Capturing...');
    els.captureEmptyBtn.disabled = false;
  }
}

async function applyCapture(payload, { autoAnalyzeAllowed = false } = {}) {
  state.capture = payload;
  state.analysis = null;
  state.searchResult = null;

  els.emptyState.classList.add('hidden');
  els.phase1Card.classList.remove('hidden');
  els.phase2Card.classList.add('hidden');
  els.phase3Card.classList.add('hidden');
  updateStepper(1);

  els.platformBadge.textContent = payload.platform?.label || 'Web Page';
  els.metaSize.textContent = `${formatBytes(payload.sizeBytes)} · RAM only`;
  els.metaTime.textContent = new Date(payload.capturedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  const img = await loadImage(payload.dataUrl);
  state.sourceImage = img;
  els.metaDims.textContent = `${img.naturalWidth}×${img.naturalHeight}`;

  // Apply smart default crop tailored to Instagram/Facebook/Pinterest
  const preset = payload.platform?.cropHint || 'center';
  state.activePreset = preset;
  state.cropRect = getPresetCropRect(preset, img.naturalWidth, img.naturalHeight);
  highlightPresetButton(preset);

  drawCropCanvas();
  await refreshCroppedPreview();

  if (autoAnalyzeAllowed && state.settings?.autoAnalyzeOnCapture) {
    await runFeatureAnalysis();
  }
}

function highlightPresetButton(preset) {
  document.querySelectorAll('[data-crop-preset]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.cropPreset === preset);
  });
}

function drawCropCanvas() {
  const img = state.sourceImage;
  if (!img) return;
  const canvas = els.cropCanvas;
  const displayWidth = Math.max(260, els.cropCanvas.parentElement?.clientWidth || 320);
  const aspect = img.naturalHeight / Math.max(1, img.naturalWidth);
  const displayHeight = Math.round(Math.min(340, displayWidth * aspect));

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(displayWidth * dpr);
  canvas.height = Math.round(displayHeight * dpr);
  canvas.style.width = `${displayWidth}px`;
  canvas.style.height = `${displayHeight}px`;

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Draw full captured screenshot
  ctx.drawImage(img, 0, 0, displayWidth, displayHeight);

  // Dim outside crop region
  const r = state.cropRect;
  const rx = r.x * displayWidth;
  const ry = r.y * displayHeight;
  const rw = r.w * displayWidth;
  const rh = r.h * displayHeight;

  ctx.fillStyle = 'rgba(18, 14, 12, 0.48)';
  ctx.fillRect(0, 0, displayWidth, ry);
  ctx.fillRect(0, ry + rh, displayWidth, displayHeight - (ry + rh));
  ctx.fillRect(0, ry, rx, rh);
  ctx.fillRect(rx + rw, ry, displayWidth - (rx + rw), rh);

  // Crisp selection frame
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.75;
  ctx.strokeRect(rx, ry, rw, rh);

  // Subtle rule-of-thirds guides while dragging
  if (state.drag) {
    ctx.strokeStyle = 'rgba(255,255,255,0.38)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx + rw / 3, ry);
    ctx.lineTo(rx + rw / 3, ry + rh);
    ctx.moveTo(rx + (rw * 2) / 3, ry);
    ctx.lineTo(rx + (rw * 2) / 3, ry + rh);
    ctx.moveTo(rx, ry + rh / 3);
    ctx.lineTo(rx + rw, ry + rh / 3);
    ctx.moveTo(rx, ry + (rh * 2) / 3);
    ctx.lineTo(rx + rw, ry + (rh * 2) / 3);
    ctx.stroke();
  }

  // Editorial rose corner brackets
  const len = 12;
  ctx.strokeStyle = '#f28fa0';
  ctx.lineWidth = 3;
  ctx.lineCap = 'square';
  const corners = [
    [rx, ry + len, rx, ry, rx + len, ry],
    [rx + rw - len, ry, rx + rw, ry, rx + rw, ry + len],
    [rx, ry + rh - len, rx, ry + rh, rx + len, ry + rh],
    [rx + rw - len, ry + rh, rx + rw, ry + rh, rx + rw, ry + rh - len],
  ];
  for (const [x1, y1, x2, y2, x3, y3] of corners) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.stroke();
  }
}

function getNormalizedPointer(event) {
  const rect = els.cropCanvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
  };
}

function onCropPointerDown(event) {
  if (!state.sourceImage) return;
  els.cropCanvas.setPointerCapture(event.pointerId);
  els.cropHintOverlay.classList.add('hidden');
  const pt = getNormalizedPointer(event);
  const r = state.cropRect;
  const inside = pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h;

  state.drag = {
    mode: inside ? 'move' : 'draw',
    startX: pt.x,
    startY: pt.y,
    origRect: { ...r },
  };
  highlightPresetButton('custom');
}

function onCropPointerMove(event) {
  if (!state.drag) return;
  const pt = getNormalizedPointer(event);
  const { mode, startX, startY, origRect } = state.drag;

  if (mode === 'move') {
    const dx = pt.x - startX;
    const dy = pt.y - startY;
    state.cropRect = {
      x: Math.max(0, Math.min(1 - origRect.w, origRect.x + dx)),
      y: Math.max(0, Math.min(1 - origRect.h, origRect.y + dy)),
      w: origRect.w,
      h: origRect.h,
    };
  } else {
    const x1 = Math.min(startX, pt.x);
    const y1 = Math.min(startY, pt.y);
    const x2 = Math.max(startX, pt.x);
    const y2 = Math.max(startY, pt.y);
    state.cropRect = {
      x: x1,
      y: y1,
      w: Math.max(0.06, x2 - x1),
      h: Math.max(0.06, y2 - y1),
    };
  }
  drawCropCanvas();
}

async function onCropPointerUp(event) {
  if (!state.drag) return;
  try {
    els.cropCanvas.releasePointerCapture(event.pointerId);
  } catch {
    // ignore
  }
  state.drag = null;
  drawCropCanvas();
  await refreshCroppedPreview();
}

async function refreshCroppedPreview({ runQuickScan = true } = {}) {
  if (!state.capture?.dataUrl) return;
  const cropped = await cropDataUrl(state.capture.dataUrl, state.cropRect, {
    maxDimension: 1024,
    format: 'image/jpeg',
    quality: 0.9,
  });
  state.croppedDataUrl = cropped.dataUrl;
  els.croppedPreviewImg.src = cropped.dataUrl;
  els.croppedDims.textContent = `${cropped.sourceWidth}×${cropped.sourceHeight}px cropped`;

  if (runQuickScan) {
    runStage1QuickDetect({ immediate: false });
  }
}

function runStage1QuickDetect({ immediate = false } = {}) {
  if (!state.croppedDataUrl) return;
  if (state.stage1Timer) {
    clearTimeout(state.stage1Timer);
    state.stage1Timer = null;
  }

  const delay = immediate ? 0 : state.settings?.geminiApiKey?.trim() ? 350 : 60;
  const seq = ++state.stage1Seq;

  const hasKey = Boolean(state.settings?.geminiApiKey?.trim());
  els.stage1AiBadge.textContent = hasKey ? 'Scanning...' : 'Local Color';
  els.stage1AiNote.classList.add('hidden');
  els.stage1AiResults.innerHTML = `<span class="s1-loading"><span class="s1-spinner"></span>${
    hasKey ? 'Gemini AI detecting outfit type & color...' : 'Reading dominant fabric color...'
  }</span>`;

  state.stage1Timer = setTimeout(async () => {
    try {
      const context = {
        pageTitle: state.capture?.tab?.title || '',
        pageUrl: state.capture?.tab?.url || '',
      };
      const scan = await quickScanOutfitStage1(state.croppedDataUrl, state.settings, context);
      if (seq !== state.stage1Seq) return; // Ignore stale response
      state.stage1Scan = scan;
      renderStage1QuickDetect(scan);
    } catch (err) {
      if (seq !== state.stage1Seq) return;
      els.stage1AiBadge.textContent = 'Error';
      els.stage1AiResults.innerHTML = `<span class="muted small">${escapeHtml(
        err?.message || 'Quick scan failed.'
      )}</span>`;
    }
  }, delay);
}

function renderStage1QuickDetect(scan) {
  if (!scan) return;
  els.stage1AiBadge.textContent = scan.providerLabel || 'Detected';
  els.stage1AiResults.innerHTML = '';

  const genderMap = {
    men: 'Men',
    women: 'Women',
    unisex: 'Unisex',
    kids: 'Kids',
  };
  if (scan.gender && genderMap[scan.gender]) {
    const gPill = document.createElement('span');
    gPill.className = 's1-pill is-gender';
    gPill.textContent = genderMap[scan.gender];
    els.stage1AiResults.appendChild(gPill);
  }

  const typeLabel =
    scan.garmentType && scan.garmentType !== 'Unknown' ? scan.garmentType : 'Outfit type: needs AI key';
  const typePill = document.createElement('span');
  typePill.className = `s1-pill ${scan.garmentType && scan.garmentType !== 'Unknown' ? 'is-type' : ''}`;
  typePill.textContent = typeLabel;
  els.stage1AiResults.appendChild(typePill);

  if (scan.primaryColor && scan.primaryColor !== 'Unknown') {
    const cPill = document.createElement('span');
    cPill.className = 's1-pill';
    cPill.innerHTML = `<span class="swatch-dot" style="background:${escapeAttr(scan.colorHex || '#666')}"></span>${escapeHtml(scan.primaryColor)}`;
    els.stage1AiResults.appendChild(cPill);
  }

  if (scan.secondaryColor) {
    const secPill = document.createElement('span');
    secPill.className = 's1-pill';
    secPill.textContent = `+ ${scan.secondaryColor}`;
    els.stage1AiResults.appendChild(secPill);
  }

  if (scan.warning) {
    els.stage1AiNoteText.textContent = scan.warning;
    els.stage1AddKeyBtn.classList.remove('hidden');
    els.stage1AiNote.classList.remove('hidden');
  } else if (scan.needsKey) {
    els.stage1AiNoteText.textContent = 'Add a free Gemini key for Shirt vs T-Shirt & gender detection.';
    els.stage1AddKeyBtn.classList.remove('hidden');
    els.stage1AiNote.classList.remove('hidden');
  } else {
    els.stage1AiNote.classList.add('hidden');
  }
}

async function copyCroppedImage() {
  if (!state.croppedDataUrl) return;
  try {
    const res = await fetch(state.croppedDataUrl);
    const blob = await res.blob();
    const pngBlob = blob.type === 'image/png' ? blob : await convertBlobToPng(state.croppedDataUrl);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    showBanner('Cropped dress image copied to clipboard.', 'success');
  } catch {
    showBanner('Could not copy image to clipboard in this browser context.', 'error');
  }
}

async function convertBlobToPng(dataUrl) {
  const img = await loadImage(dataUrl);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

async function handleClearMemory() {
  await clearSessionMemory();
  await chrome.runtime.sendMessage({ type: 'CLEAR_MEMORY' }).catch(() => {});
  state.capture = null;
  state.sourceImage = null;
  state.croppedDataUrl = null;
  state.stage1Scan = null;
  state.stage1Seq++;
  if (state.stage1Timer) {
    clearTimeout(state.stage1Timer);
    state.stage1Timer = null;
  }
  state.analysis = null;
  state.searchResult = null;
  els.phase1Card.classList.add('hidden');
  els.phase2Card.classList.add('hidden');
  els.phase3Card.classList.add('hidden');
  els.emptyState.classList.remove('hidden');
  updateStepper(1);
  switchView('main');
  showBanner('In-memory screenshot erased from RAM.', 'info');
}

// --- Phase 2: Dress Feature Identification ---
async function runFeatureAnalysis() {
  if (!state.croppedDataUrl) {
    showBanner('Capture a tab first before analyzing features.', 'error');
    return;
  }

  hideBanner();
  setButtonLoading(els.analyzeBtn, true, 'Identify Outfit Features', 'Analyzing item...');

  try {
    const context = {
      pageTitle: state.capture?.tab?.title || '',
      pageUrl: state.capture?.tab?.url || '',
    };
    const features = await analyzeGarmentFeatures(state.croppedDataUrl, state.settings, context);
    state.analysis = features;
    await saveSessionAnalysis({ captureId: state.capture?.id, features });
    renderAnalysis(features);
    updateStepper(2);
    els.phase2Card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    // Immediately render free direct store matches without burning extra Gemini Grounding quota.
    // Users with SerpApi (or who explicitly tap "Find Similar Items") still get live product cards.
    if (state.settings?.serpApiKey?.trim()) {
      await runProductSearch({ silent: true });
    } else {
      els.phase3Card.classList.remove('hidden');
      updateStepper(3);
      refreshStoreCardsOnly();
      els.searchProviderBadge.textContent = 'Direct Stores (Free)';
      els.searchNotice.textContent =
        'Instant matches ready on Amazon, Myntra, Flipkart & AJIO (0 extra quota used). Tap "Find Similar Items" to try live AI web search, or add a SerpApi key for price cards.';
      els.searchNotice.classList.remove('hidden');
    }
  } catch (err) {
    showBanner(err?.message || 'Feature analysis failed.', 'error');
  } finally {
    setButtonLoading(els.analyzeBtn, false, 'Identify Outfit Features', 'Analyzing item...');
  }
}

function renderQuickPickers(features) {
  els.quickGenderChips.innerHTML = '';
  for (const g of FASHION_TAXONOMY.gender) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = (features.gender || 'auto') === g.value;
    btn.className = `chip-btn ${isActive ? 'is-active' : ''}`;
    btn.textContent = g.label;
    btn.addEventListener('click', () => {
      onFeatureEdited('gender', g.value);
      renderQuickPickers(state.analysis);
      const genderSelect = els.featureGrid.querySelector('select[data-feat-key="gender"]');
      if (genderSelect) genderSelect.value = g.value;
    });
    els.quickGenderChips.appendChild(btn);
  }

  els.quickGarmentChips.innerHTML = '';
  for (const itemType of QUICK_GARMENT_CHIPS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isActive = features.garmentType === itemType;
    btn.className = `chip-btn ${isActive ? 'is-active' : ''}`;
    btn.textContent = itemType;
    btn.addEventListener('click', () => {
      onFeatureEdited('garmentType', itemType);
      renderQuickPickers(state.analysis);
      const typeSelect = els.featureGrid.querySelector('select[data-feat-key="garmentType"]');
      if (typeSelect) typeSelect.value = itemType;
    });
    els.quickGarmentChips.appendChild(btn);
  }
}

function renderAnalysis(features) {
  els.phase2Card.classList.remove('hidden');
  const hasAnyAiKey = Boolean(
    state.settings?.geminiApiKey?.trim() || state.settings?.cloudVisionApiKey?.trim()
  );
  els.analysisProviderBadge.textContent = features.isLocalEstimate
    ? hasAnyAiKey
      ? 'Local Fallback (AI Error)'
      : 'No AI Key · Local Mode'
    : features.providerLabel || 'AI Vision';

  if (features.warning) {
    els.analysisWarningText.textContent = features.warning;
    els.setupAiInlineBtn.classList.toggle('hidden', !features.isLocalEstimate);
    els.analysisWarning.classList.remove('hidden');
  } else if (features.isLocalEstimate) {
    els.analysisWarningText.textContent =
      'Local mode estimates dominant color only — it cannot visually tell a Shirt from a T-Shirt or Men from Women. Add a free Gemini API key for automatic AI detection, or pick Who + Item Type below.';
    els.setupAiInlineBtn.classList.remove('hidden');
    els.analysisWarning.classList.remove('hidden');
  } else {
    els.setupAiInlineBtn.classList.add('hidden');
    els.analysisWarning.classList.add('hidden');
  }

  els.analysisSummary.textContent = features.shortDescription || '';

  // Quick 1-tap gender & garment type confirmation pills
  renderQuickPickers(features);

  // Clickable color swatches (click any swatch to set it as Primary Color)
  els.swatchRow.innerHTML = '';
  const colors = features.dominantColors?.length
    ? features.dominantColors
    : [{ name: features.primaryColor, hex: features.colorHex }];
  for (const c of colors) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'swatch-pill';
    pill.style.cursor = 'pointer';
    if (c.name === features.primaryColor) {
      pill.style.borderColor = '#b84458';
      pill.style.background = '#f8e8eb';
    }
    pill.title = `Use ${c.name} as primary garment color`;
    pill.innerHTML = `<span class="swatch-dot" style="background:${escapeAttr(c.hex)}"></span>${escapeHtml(c.name)}${
      c.percent ? ` <span class="muted">${c.percent}%</span>` : ''
    }`;
    pill.addEventListener('click', () => {
      state.analysis.colorHex = c.hex;
      onFeatureEdited('primaryColor', c.name);
      const colorInput = els.featureGrid.querySelector('input[data-feat-key="primaryColor"]');
      if (colorInput) colorInput.value = c.name;
      renderAnalysis(state.analysis);
    });
    els.swatchRow.appendChild(pill);
  }

  // Editable attribute grid
  els.featureGrid.innerHTML = '';
  const fields = [
    { key: 'gender', label: 'Target', options: FASHION_TAXONOMY.gender },
    { key: 'garmentType', label: 'Item Type', options: FASHION_TAXONOMY.garmentType },
    { key: 'primaryColor', label: 'Color', type: 'text' },
    { key: 'silhouette', label: 'Fit / Cut', options: FASHION_TAXONOMY.silhouette },
    { key: 'neckline', label: 'Neck / Collar', options: FASHION_TAXONOMY.neckline },
    { key: 'sleeveStyle', label: 'Sleeves', options: FASHION_TAXONOMY.sleeveStyle },
    { key: 'length', label: 'Length', options: FASHION_TAXONOMY.length },
    { key: 'pattern', label: 'Pattern', options: FASHION_TAXONOMY.pattern },
    { key: 'fabric', label: 'Fabric', options: FASHION_TAXONOMY.fabric },
    { key: 'occasion', label: 'Occasion', options: FASHION_TAXONOMY.occasion },
  ];

  for (const field of fields) {
    const wrap = document.createElement('div');
    wrap.className = 'feat-item';
    const label = document.createElement('label');
    label.className = 'feat-label';
    label.textContent = field.label;
    wrap.appendChild(label);

    const currentVal = features[field.key] || (field.key === 'gender' ? 'auto' : 'Unknown');
    if (field.type === 'text') {
      const input = document.createElement('input');
      input.type = 'text';
      input.dataset.featKey = field.key;
      input.value = currentVal === 'Unknown' ? '' : currentVal;
      input.addEventListener('change', () => onFeatureEdited(field.key, input.value));
      wrap.appendChild(input);
    } else {
      const select = document.createElement('select');
      select.dataset.featKey = field.key;

      if (field.key === 'gender') {
        for (const opt of field.options) {
          const optionEl = document.createElement('option');
          optionEl.value = opt.value;
          optionEl.textContent = opt.label;
          optionEl.selected = opt.value === currentVal;
          select.appendChild(optionEl);
        }
      } else {
        const allOpts = ['Unknown', ...field.options];
        if (currentVal && !allOpts.includes(currentVal)) {
          allOpts.splice(1, 0, currentVal);
        }
        for (const opt of allOpts) {
          const optionEl = document.createElement('option');
          optionEl.value = opt;
          optionEl.textContent = opt === 'Unknown' ? 'Any / Not sure' : opt;
          optionEl.selected = opt === currentVal;
          select.appendChild(optionEl);
        }
      }

      select.addEventListener('change', () => {
        onFeatureEdited(field.key, select.value);
        if (field.key === 'gender' || field.key === 'garmentType') {
          renderQuickPickers(state.analysis);
        }
      });
      wrap.appendChild(select);
    }

    els.featureGrid.appendChild(wrap);
  }

  // Style tags
  els.styleTagsRow.innerHTML = '';
  for (const tag of features.styleTags || []) {
    const el = document.createElement('span');
    el.className = 'style-tag';
    el.textContent = `#${tag}`;
    els.styleTagsRow.appendChild(el);
  }

  els.searchQueryInput.value =
    features.searchQuery || buildSearchQuery(features, { gender: state.settings.gender });
}

function onFeatureEdited(key, value) {
  if (!state.analysis) return;
  const fallback = key === 'gender' ? 'auto' : 'Unknown';
  state.analysis[key] = String(value || '').trim() || fallback;
  const updatedQuery = buildSearchQuery(state.analysis, { gender: state.settings.gender });
  state.analysis.searchQuery = updatedQuery;
  els.searchQueryInput.value = updatedQuery;
  saveSessionAnalysis({ captureId: state.capture?.id, features: state.analysis }).catch(() => {});
  refreshStoreCardsOnly();
}

// --- Phase 3: Product Search & Recommendations ---
function renderBudgetChips() {
  els.budgetChips.innerHTML = '';
  for (const preset of BUDGET_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip-btn ${state.selectedBudget === preset.id ? 'is-active' : ''}`;
    btn.textContent = preset.label;
    btn.addEventListener('click', () => {
      state.selectedBudget = preset.id;
      renderBudgetChips();
      refreshStoreCardsOnly();
    });
    els.budgetChips.appendChild(btn);
  }
}

function renderStoreFilterChips() {
  els.storeFilterChips.innerHTML = '';
  const items = [{ id: 'all', name: 'All Stores' }, ...STORES];
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip-btn ${state.activeStoreFilter === item.id ? 'is-active' : ''}`;
    btn.textContent = item.name;
    btn.addEventListener('click', () => {
      state.activeStoreFilter = item.id;
      renderStoreFilterChips();
      renderPhase3Results();
    });
    els.storeFilterChips.appendChild(btn);
  }
}

async function runProductSearch({ silent = false } = {}) {
  const query =
    els.searchQueryInput.value.trim() ||
    (state.analysis ? buildSearchQuery(state.analysis, { gender: state.settings.gender }) : 'fashion apparel');

  els.phase3Card.classList.remove('hidden');
  updateStepper(3);

  if (!silent) {
    setButtonLoading(els.searchProductsBtn, true, 'Find Similar Items', 'Searching stores...');
  }

  try {
    const result = await findSimilarProducts({
      query,
      features: state.analysis,
      croppedDataUrl: state.croppedDataUrl,
      budgetId: state.selectedBudget,
      settings: state.settings,
      enabledStoreIds: state.settings.enabledStores,
    });
    state.searchResult = result;
    renderPhase3Results();
    if (!silent) {
      els.phase3Card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch (err) {
    showBanner(err?.message || 'Product search failed.', 'error');
  } finally {
    if (!silent) {
      setButtonLoading(els.searchProductsBtn, false, 'Find Similar Items', 'Searching stores...');
    }
  }
}

function refreshStoreCardsOnly() {
  if (els.phase3Card.classList.contains('hidden')) return;
  const query = els.searchQueryInput.value.trim() || 'fashion apparel';
  const cards = buildStoreCards(
    query,
    state.selectedBudget,
    state.analysis,
    state.settings.enabledStores
  );
  if (!state.searchResult) {
    state.searchResult = {
      providerLabel: 'Direct Stores (Zero Key)',
      notice: '',
      products: [],
      storeLinks: cards,
    };
  } else {
    state.searchResult.storeLinks = cards;
    state.searchResult.query = query;
  }
  renderPhase3Results();
}

function renderPhase3Results() {
  const res = state.searchResult;
  if (!res) return;

  els.searchProviderBadge.textContent = res.providerLabel || 'Direct Stores';

  if (res.notice) {
    els.searchNotice.textContent = res.notice;
    els.searchNotice.classList.remove('hidden');
  } else {
    els.searchNotice.classList.add('hidden');
  }

  // Filter live products
  const allProducts = res.products || [];
  const filteredProducts =
    state.activeStoreFilter === 'all'
      ? allProducts
      : allProducts.filter((p) => p.storeId === state.activeStoreFilter);

  if (filteredProducts.length > 0) {
    els.liveProductsSection.classList.remove('hidden');
    els.liveProductsCount.textContent = `${filteredProducts.length} match${
      filteredProducts.length === 1 ? '' : 'es'
    }`;
    els.liveProductsGrid.innerHTML = '';
    for (const item of filteredProducts) {
      const card = document.createElement('a');
      card.className = 'product-card';
      card.href = item.url;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';

      const thumbHtml = item.thumbnail
        ? `<img class="product-thumb" src="${escapeAttr(item.thumbnail)}" alt="${escapeAttr(item.title)}" loading="lazy" />`
        : `<div class="product-thumb-placeholder">${escapeHtml(item.storeName)}</div>`;

      card.innerHTML = `
        ${thumbHtml}
        <div class="product-body">
          <span class="product-store" style="background:${escapeAttr(item.badgeBg)};color:${escapeAttr(item.badgeText)}">${escapeHtml(item.storeName)}</span>
          <div class="product-title">${escapeHtml(item.title)}</div>
          <div class="product-price-row">
            <span class="product-price">${escapeHtml(item.price || 'Check price')}</span>
            ${item.rating ? `<span class="product-rating">★ ${escapeHtml(String(item.rating))}</span>` : ''}
          </div>
        </div>
      `;
      els.liveProductsGrid.appendChild(card);
    }
  } else {
    els.liveProductsSection.classList.add('hidden');
  }

  // Direct store cards
  const filteredStores =
    state.activeStoreFilter === 'all'
      ? res.storeLinks
      : res.storeLinks.filter((s) => s.storeId === state.activeStoreFilter);

  els.storeLinksList.innerHTML = '';
  for (const store of filteredStores) {
    const a = document.createElement('a');
    a.className = 'store-card';
    a.href = store.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.innerHTML = `
      <div class="store-left">
        <div class="store-title-row">
          <span class="store-dot" style="background:${escapeAttr(store.accent)}"></span>
          <span class="store-name">${escapeHtml(store.storeName)}</span>
          <span class="store-domain">${escapeHtml(store.domain)}</span>
        </div>
        <div class="store-tags">${escapeHtml(store.matchTags?.join(' · ') || store.query)} · ${escapeHtml(store.budgetLabel)}</div>
      </div>
      <span class="store-arrow">Shop →</span>
    `;
    els.storeLinksList.appendChild(a);
  }
}

function openAllVisibleStores() {
  const links = state.searchResult?.storeLinks || [];
  const filtered =
    state.activeStoreFilter === 'all'
      ? links
      : links.filter((s) => s.storeId === state.activeStoreFilter);
  for (const store of filtered) {
    chrome.tabs.create({ url: store.url, active: false });
  }
  showBanner(`Opened ${filtered.length} store search tab${filtered.length === 1 ? '' : 's'}.`, 'success');
}

// --- Saved Looks ---
async function handleSaveLook() {
  if (!state.analysis) return;
  const query = els.searchQueryInput.value.trim() || state.analysis.searchQuery;
  const look = {
    id: `look_${Date.now()}`,
    title: `${state.analysis.primaryColor} ${state.analysis.garmentType}`,
    query,
    platform: state.capture?.platform?.label || 'Web',
    colorHex: state.analysis.colorHex,
    budgetId: state.selectedBudget,
    savedAt: Date.now(),
    storeLinks: buildStoreCards(query, state.selectedBudget, state.analysis, state.settings.enabledStores),
  };
  await addSavedLook(look);
  showBanner(`Saved "${look.title}" (query only, no screenshot stored).`, 'success');
}

async function renderSavedLooks() {
  const looks = await getSavedLooks();
  els.savedLooksList.innerHTML = '';
  if (looks.length === 0) {
    els.savedLooksList.innerHTML =
      '<p class="muted small">No saved looks yet. Analyze a dress and tap "Save Look" to bookmark it here.</p>';
    return;
  }

  for (const look of looks) {
    const item = document.createElement('div');
    item.className = 'saved-item';
    item.innerHTML = `
      <div class="saved-top">
        <div>
          <div class="saved-title">
            <span class="swatch-dot" style="display:inline-block;vertical-align:middle;margin-right:5px;background:${escapeAttr(look.colorHex || '#888')}"></span>
            ${escapeHtml(look.title)}
          </div>
          <div class="muted small">${escapeHtml(look.query)} · ${escapeHtml(look.platform || '')}</div>
        </div>
        <button class="link-btn" data-remove-look="${escapeAttr(look.id)}">Remove</button>
      </div>
      <div class="saved-links">
        ${(look.storeLinks || [])
          .map(
            (s) =>
              `<a class="chip-btn" style="text-decoration:none" href="${escapeAttr(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.storeName)}</a>`
          )
          .join('')}
      </div>
    `;
    item.querySelector('[data-remove-look]')?.addEventListener('click', async () => {
      await removeSavedLook(look.id);
      await renderSavedLooks();
    });
    els.savedLooksList.appendChild(item);
  }
}

// --- Settings ---
function populateSettingsForm() {
  const s = state.settings;
  els.setAnalysisProvider.value = s.analysisProvider;
  els.setSearchProvider.value = s.searchProvider;
  els.setGeminiKey.value = s.geminiApiKey;
  els.setGeminiModel.value = s.geminiModel;
  els.setVisionKey.value = s.cloudVisionApiKey;
  els.setSerpKey.value = s.serpApiKey;
  els.setImgbbKey.value = s.imgbbApiKey;
  els.setGender.value = s.gender;
  els.setRegion.value = s.region;
  els.setAutoAnalyze.checked = Boolean(s.autoAnalyzeOnCapture);

  els.setStoreChecks.innerHTML = '';
  for (const store of STORES) {
    const label = document.createElement('label');
    label.className = 'store-check-pill';
    const checked = s.enabledStores.includes(store.id) ? 'checked' : '';
    label.innerHTML = `<input type="checkbox" value="${escapeAttr(store.id)}" ${checked} /><span>${escapeHtml(store.name)}</span>`;
    els.setStoreChecks.appendChild(label);
  }
}

async function handleSaveSettings(event) {
  event.preventDefault();
  const enabledStores = Array.from(
    els.setStoreChecks.querySelectorAll('input[type="checkbox"]:checked')
  ).map((input) => input.value);

  const patch = {
    analysisProvider: els.setAnalysisProvider.value,
    searchProvider: els.setSearchProvider.value,
    geminiApiKey: els.setGeminiKey.value.trim(),
    geminiModel: els.setGeminiModel.value.trim() || 'gemini-3.5-flash',
    cloudVisionApiKey: els.setVisionKey.value.trim(),
    serpApiKey: els.setSerpKey.value.trim(),
    imgbbApiKey: els.setImgbbKey.value.trim(),
    gender: els.setGender.value,
    region: els.setRegion.value,
    autoAnalyzeOnCapture: els.setAutoAnalyze.checked,
    enabledStores: enabledStores.length > 0 ? enabledStores : STORES.map((s) => s.id),
  };

  state.settings = await saveSettings(patch);
  refreshStoreCardsOnly();
  switchView('main');
  if (state.croppedDataUrl) {
    runStage1QuickDetect({ immediate: true });
  }
  showBanner('Settings saved locally in Chrome.', 'success');
}

// --- Safe escaping ---
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str) {
  return escapeHtml(str);
}

init();
