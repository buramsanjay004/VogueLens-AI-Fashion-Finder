// StyleSnap Popup Controller (Manifest V3)
// Flow: Click "Find This Outfit" -> Capture visible tab in memory -> Send to FastAPI -> Render attributes & shopping matches.

import { BUDGET_OPTIONS, DEFAULT_BACKEND_URL, STORES, STORAGE_KEYS } from '../lib/config.js';
import { checkBackendHealth, findOutfit, searchProducts } from '../lib/api-client.js';

const $ = (id) => document.getElementById(id);

const els = {
  backendDot: $('backend-dot'),
  btnSettings: $('btn-settings'),
  btnBack: $('btn-back'),
  viewMain: $('view-main'),
  viewSettings: $('view-settings'),

  btnFindOutfit: $('btn-find-outfit'),
  btnSelectItem: $('btn-select-item'),
  btnClear: $('btn-clear'),
  banner: $('banner'),
  loadingCard: $('loading-card'),
  loadingText: $('loading-text'),
  resultsArea: $('results-area'),

  previewImg: $('preview-img'),
  sitePill: $('site-pill'),
  providerPill: $('provider-pill'),
  outfitTitle: $('outfit-title'),
  outfitSummary: $('outfit-summary'),
  primarySwatch: $('primary-swatch'),
  primaryColorLabel: $('primary-color-label'),
  priceTierLabel: $('price-tier-label'),
  transferNotice: $('transfer-notice'),
  attrGrid: $('attr-grid'),
  queryInput: $('query-input'),
  btnResearch: $('btn-research'),
  budgetBar: $('budget-bar'),

  liveProductsCard: $('live-products-card'),
  liveCount: $('live-count'),
  productsGrid: $('products-grid'),
  searchNotice: $('search-notice'),
  storeLinks: $('store-links'),

  settingsForm: $('settings-form'),
  setBackendUrl: $('set-backend-url'),
  setVision: $('set-vision'),
  setSearch: $('set-search'),
  setGender: $('set-gender'),
  healthBox: $('backend-health-box'),
  btnCheckHealth: $('btn-check-health'),
};

const state = {
  settings: {
    backendUrl: DEFAULT_BACKEND_URL,
    visionProvider: 'auto',
    searchProvider: 'auto',
    genderOverride: 'auto',
  },
  selectedBudget: 'any',
  lastCapture: null,
  lastResult: null,
};

async function init() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  state.settings = { ...state.settings, ...(stored[STORAGE_KEYS.SETTINGS] || {}) };
  populateSettingsForm();
  renderBudgetChips();
  bindEvents();
  pingBackend();

  // Restore last in-memory session capture/result (if user just selected an item via page overlay!)
  const session = await chrome.storage.session.get([
    STORAGE_KEYS.SESSION_CAPTURE,
    STORAGE_KEYS.SESSION_RESULT,
  ]);
  const cap = session[STORAGE_KEYS.SESSION_CAPTURE];
  const prevRes = session[STORAGE_KEYS.SESSION_RESULT];

  if (prevRes) {
    state.lastCapture = cap || null;
    state.lastResult = prevRes;
    renderFullResult(prevRes, cap);
  } else if (cap && cap.crop && (cap.crop.w < 0.99 || cap.crop.h < 0.99)) {
    // Auto-run search immediately after user finished dragging a box on the page
    state.lastCapture = cap;
    await runBackendPipeline(cap);
  }
}

function bindEvents() {
  els.btnSettings.addEventListener('click', () => {
    populateSettingsForm();
    switchView('settings');
    pingBackend();
  });
  els.btnBack.addEventListener('click', () => switchView('main'));

  els.btnFindOutfit.addEventListener('click', handleFindOutfit);
  els.btnSelectItem.addEventListener('click', handleSelectItemOnPage);
  els.btnClear.addEventListener('click', handleClearSession);
  els.btnResearch.addEventListener('click', handleRefineSearch);
  els.btnCheckHealth.addEventListener('click', pingBackend);
  els.settingsForm.addEventListener('submit', handleSaveSettings);
}

function switchView(name) {
  els.viewMain.classList.toggle('hidden', name !== 'main');
  els.viewSettings.classList.toggle('hidden', name !== 'settings');
}

function showBanner(msg, type = 'info') {
  els.banner.textContent = msg;
  els.banner.className = `banner is-${type}`;
}

function hideBanner() {
  els.banner.classList.add('hidden');
}

function setLoading(loading, text = 'Capturing & analyzing outfit in memory...') {
  els.loadingCard.classList.toggle('hidden', !loading);
  els.loadingText.textContent = text;
  els.btnFindOutfit.disabled = loading;
  els.btnSelectItem.disabled = loading;
}

async function pingBackend() {
  try {
    const health = await checkBackendHealth(els.setBackendUrl.value || state.settings.backendUrl);
    els.backendDot.className = 'status-dot is-online';
    els.backendDot.title = 'StyleSnap backend connected';
    const visionReady = Object.entries(health.vision_providers || {})
      .filter(([, ok]) => ok)
      .map(([k]) => k)
      .join(', ');
    const searchReady = Object.entries(health.search_providers || {})
      .filter(([, ok]) => ok)
      .map(([k]) => k)
      .join(', ');
    els.healthBox.textContent = `Connected ✓ | Vision: ${visionReady} | Search: ${searchReady}`;
  } catch (err) {
    els.backendDot.className = 'status-dot is-offline';
    els.backendDot.title = 'Backend offline';
    els.healthBox.textContent = err.message;
  }
}

async function handleFindOutfit() {
  hideBanner();
  setLoading(true, 'Capturing visible tab in memory...');
  try {
    const capRes = await chrome.runtime.sendMessage({ type: 'CAPTURE_VISIBLE_TAB' });
    if (!capRes?.ok) {
      throw new Error(capRes?.error || 'Screen capture failed.');
    }
    state.lastCapture = capRes.payload;
    await runBackendPipeline(capRes.payload);
  } catch (err) {
    setLoading(false);
    showBanner(err.message || 'Could not find outfit.', 'error');
  }
}

async function handleSelectItemOnPage() {
  hideBanner();
  const res = await chrome.runtime.sendMessage({ type: 'START_PAGE_SELECTOR' });
  if (!res?.ok) {
    showBanner(res?.error || 'Could not open item selector on this page.', 'error');
    return;
  }
  // Close popup so user can smoothly drag directly over the clothing item on the page
  window.close();
}

async function runBackendPipeline(capture) {
  setLoading(true, 'Identifying clothing & finding similar products...');
  const budget = BUDGET_OPTIONS.find((b) => b.id === state.selectedBudget) || BUDGET_OPTIONS[0];

  try {
    const result = await findOutfit(state.settings.backendUrl, {
      image_data_url: capture.dataUrl,
      crop: capture.crop || null,
      page_title: capture.pageTitle || '',
      page_url: capture.pageUrl || '',
      vision_provider: state.settings.visionProvider,
      search_provider: state.settings.searchProvider,
      gender_override: state.settings.genderOverride,
      stores: STORES.map((s) => s.id),
      min_price: budget.min,
      max_price: budget.max,
    });

    state.lastResult = result;
    await chrome.storage.session.set({ [STORAGE_KEYS.SESSION_RESULT]: result });
    els.backendDot.className = 'status-dot is-online';
    renderFullResult(result, capture);
  } catch (err) {
    els.backendDot.className = 'status-dot is-offline';
    showBanner(err.message || 'Backend request failed.', 'error');
  } finally {
    setLoading(false);
  }
}

async function handleRefineSearch() {
  const query = els.queryInput.value.trim();
  if (!query || !state.lastResult) return;
  hideBanner();
  setLoading(true, 'Updating marketplace matches...');
  const budget = BUDGET_OPTIONS.find((b) => b.id === state.selectedBudget) || BUDGET_OPTIONS[0];

  try {
    const searchRes = await searchProducts(state.settings.backendUrl, {
      query,
      attributes: state.lastResult.attributes,
      search_provider: state.settings.searchProvider,
      stores: STORES.map((s) => s.id),
      min_price: budget.min,
      max_price: budget.max,
    });
    state.lastResult.search = searchRes;
    await chrome.storage.session.set({ [STORAGE_KEYS.SESSION_RESULT]: state.lastResult });
    renderSearchSection(searchRes);
  } catch (err) {
    showBanner(err.message || 'Search update failed.', 'error');
  } finally {
    setLoading(false);
  }
}

function renderFullResult(result, capture) {
  els.resultsArea.classList.remove('hidden');
  els.btnClear.classList.remove('hidden');

  const attrs = result.attributes || {};
  els.previewImg.src = result.preview_data_url || capture?.dataUrl || '';
  els.sitePill.textContent = capture?.siteLabel || 'Web Page';
  els.providerPill.textContent = attrs.provider_label || 'Analyzer';

  const genderLabel =
    attrs.gender && attrs.gender !== 'auto'
      ? `${attrs.gender.charAt(0).toUpperCase()}${attrs.gender.slice(1)}'s `
      : '';
  els.outfitTitle.textContent = `${genderLabel}${attrs.primary_color !== 'Unknown' ? attrs.primary_color + ' ' : ''}${attrs.category || 'Outfit'}`;
  els.outfitSummary.textContent = attrs.summary || '';
  els.primarySwatch.style.background = attrs.color_hex || '#6B5B53';
  els.primaryColorLabel.textContent = attrs.primary_color || 'Unknown';
  els.priceTierLabel.textContent = attrs.price_category || '';

  const notices = [attrs.warning, attrs.external_transfer_notice].filter(Boolean);
  if (notices.length > 0) {
    els.transferNotice.textContent = notices.join(' • ');
    els.transferNotice.classList.remove('hidden');
  } else {
    els.transferNotice.classList.add('hidden');
  }

  // Render attribute cards
  const fields = [
    ['Category', attrs.category],
    ['Colour', attrs.primary_color],
    ['Pattern', attrs.pattern],
    ['Fabric', attrs.fabric],
    ['Design', attrs.design],
    ['Style', attrs.style],
    ['Neck Design', attrs.neck_design],
    ['Sleeve Type', attrs.sleeve_type],
  ];
  els.attrGrid.innerHTML = '';
  for (const [label, value] of fields) {
    const chip = document.createElement('div');
    chip.className = 'attr-chip';
    chip.innerHTML = `<div class="attr-label">${esc(label)}</div><div class="attr-val">${esc(value || 'Unknown')}</div>`;
    els.attrGrid.appendChild(chip);
  }

  els.queryInput.value = result.search?.query || attrs.search_query || '';
  renderSearchSection(result.search);
}

function renderSearchSection(search) {
  if (!search) return;

  if (search.notice) {
    els.searchNotice.textContent = search.notice;
    els.searchNotice.classList.remove('hidden');
  } else {
    els.searchNotice.classList.add('hidden');
  }

  const products = search.products || [];
  if (products.length > 0) {
    els.liveProductsCard.classList.remove('hidden');
    els.liveCount.textContent = `${products.length} match${products.length === 1 ? '' : 'es'}`;
    els.productsGrid.innerHTML = '';
    for (const p of products) {
      const a = document.createElement('a');
      a.className = 'prod-card';
      a.href = p.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';

      const imgHtml = p.thumbnail
        ? `<img class="prod-img" src="${esc(p.thumbnail)}" alt="${esc(p.title)}" loading="lazy" />`
        : `<div class="prod-img-fallback">${esc(p.store)}</div>`;
      const simText =
        typeof p.similarity_score === 'number' ? `${Math.round(p.similarity_score * 100)}% match` : '';

      a.innerHTML = `
        ${imgHtml}
        <div class="prod-body">
          <div class="prod-top-row">
            <span class="store-tag" style="background:${esc(p.badge_bg)};color:${esc(p.badge_text)}">${esc(p.store)}</span>
            ${simText ? `<span class="sim-badge">${esc(simText)}</span>` : ''}
          </div>
          <div class="prod-title">${esc(p.title)}</div>
          <div class="prod-price">${esc(p.price || 'Check price')}</div>
        </div>
      `;
      els.productsGrid.appendChild(a);
    }
  } else {
    els.liveProductsCard.classList.add('hidden');
  }

  // Direct marketplace links (always includes Amazon, Myntra, Flipkart, Ajio, Meesho)
  els.storeLinks.innerHTML = '';
  for (const s of search.store_links || []) {
    const a = document.createElement('a');
    a.className = 'store-row';
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.innerHTML = `
      <div class="store-row-left">
        <div class="store-row-title">
          <span class="store-tag" style="background:${esc(s.badge_bg)};color:${esc(s.badge_text)}">${esc(s.store)}</span>
          <span>${esc(s.price || 'Live pricing')}</span>
        </div>
        <div class="muted small">${esc(s.title)}</div>
      </div>
      <span class="store-row-cta">Shop →</span>
    `;
    els.storeLinks.appendChild(a);
  }
}

function renderBudgetChips() {
  els.budgetBar.innerHTML = '';
  for (const opt of BUDGET_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `budget-chip ${state.selectedBudget === opt.id ? 'is-active' : ''}`;
    btn.textContent = opt.label;
    btn.addEventListener('click', () => {
      state.selectedBudget = opt.id;
      renderBudgetChips();
      if (state.lastResult) handleRefineSearch();
    });
    els.budgetBar.appendChild(btn);
  }
}

async function handleClearSession() {
  await chrome.runtime.sendMessage({ type: 'CLEAR_SESSION' });
  state.lastCapture = null;
  state.lastResult = null;
  els.resultsArea.classList.add('hidden');
  els.btnClear.classList.add('hidden');
  hideBanner();
}

function populateSettingsForm() {
  els.setBackendUrl.value = state.settings.backendUrl;
  els.setVision.value = state.settings.visionProvider;
  els.setSearch.value = state.settings.searchProvider;
  els.setGender.value = state.settings.genderOverride;
}

async function handleSaveSettings(e) {
  e.preventDefault();
  state.settings = {
    backendUrl: els.setBackendUrl.value.trim() || DEFAULT_BACKEND_URL,
    visionProvider: els.setVision.value,
    searchProvider: els.setSearch.value,
    genderOverride: els.setGender.value,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: state.settings });
  switchView('main');
  pingBackend();
  showBanner('Settings saved locally.', 'info');
}

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

init();
