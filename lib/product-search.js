// Phase 3: Product Search & Recommendations
// Official-first architecture:
//   NOTE: Google Lens does NOT provide an official public third-party API, and Bing Visual Search
//   was deprecated. Supported routes implemented here:
//     1. Gemini + Google Search Grounding (official Google AI route)
//     2. SerpApi Google Shopping (optional third-party structured product feed)
//     3. SerpApi Google Lens visual match (optional third-party; needs ephemeral public image URL)
//     4. Smart Multi-Store Search Launchers for Amazon.in, Myntra, Flipkart, AJIO (zero key needed)

import { BUDGET_PRESETS, STORES } from './constants.js';
import { splitDataUrl } from './image-utils.js';
import { parseJsonFromText } from './feature-extractor.js';

/**
 * Identify a known Indian fashion marketplace from a product URL or source name.
 * Pure helper (unit tested).
 */
export function classifyStoreFromUrl(url = '', sourceLabel = '') {
  const haystack = `${url} ${sourceLabel}`.toLowerCase();
  if (haystack.includes('myntra')) return STORES.find((s) => s.id === 'myntra');
  if (haystack.includes('amazon')) return STORES.find((s) => s.id === 'amazon');
  if (haystack.includes('flipkart')) return STORES.find((s) => s.id === 'flipkart');
  if (haystack.includes('ajio')) return STORES.find((s) => s.id === 'ajio');
  return null;
}

/**
 * Get budget preset object from its ID.
 */
export function getBudgetPreset(budgetId) {
  return BUDGET_PRESETS.find((b) => b.id === budgetId) || BUDGET_PRESETS[0];
}

/**
 * Build smart store-direct recommendation cards for Amazon, Myntra, Flipkart, and AJIO.
 * Works immediately with zero API keys and zero backend.
 */
export function buildStoreCards(query, budgetId = 'any', features = null, enabledStoreIds = null) {
  const budget = getBudgetPreset(budgetId);
  const allowed = Array.isArray(enabledStoreIds) && enabledStoreIds.length > 0
    ? new Set(enabledStoreIds)
    : new Set(STORES.map((s) => s.id));

  const trimmedQuery = String(query || '').trim() || 'fashion apparel';
  const highlights = [];
  if (features?.gender && features.gender !== 'auto') {
    highlights.push(features.gender.charAt(0).toUpperCase() + features.gender.slice(1));
  }
  if (features?.primaryColor) highlights.push(features.primaryColor);
  if (features?.garmentType && features.garmentType !== 'Outfit') highlights.push(features.garmentType);
  if (features?.pattern && features.pattern !== 'Unknown') highlights.push(features.pattern);
  if (features?.silhouette && features.silhouette !== 'Unknown') highlights.push(features.silhouette);
  if (features?.fabric && features.fabric !== 'Unknown') highlights.push(features.fabric);

  return STORES.filter((store) => allowed.has(store.id)).map((store) => ({
    id: `store_${store.id}`,
    storeId: store.id,
    storeName: store.name,
    domain: store.domain,
    accent: store.accent,
    badgeBg: store.badgeBg,
    badgeText: store.badgeText,
    query: trimmedQuery,
    budgetLabel: budget.label,
    url: store.buildUrl(trimmedQuery, budget),
    matchTags: highlights.slice(0, 4),
    subtitle: `Open live ${store.name} results filtered for "${trimmedQuery}"`,
  }));
}

/**
 * Resolve which live search provider to run.
 */
export function resolveSearchProvider(settings = {}) {
  const pref = settings.searchProvider || 'auto';
  if (pref === 'smart_links') return 'smart_links';
  if (pref === 'serpapi_lens') return settings.serpApiKey?.trim() ? 'serpapi_lens' : 'smart_links';
  if (pref === 'serpapi_shopping') return settings.serpApiKey?.trim() ? 'serpapi_shopping' : 'smart_links';
  if (pref === 'gemini_grounded') return settings.geminiApiKey?.trim() ? 'gemini_grounded' : 'smart_links';

  // 'auto': prefer structured SerpApi Shopping if user configured it,
  // then official Gemini Grounded Search, otherwise instant Smart Store Links.
  if (settings.serpApiKey?.trim()) return 'serpapi_shopping';
  if (settings.geminiApiKey?.trim()) return 'gemini_grounded';
  return 'smart_links';
}

/**
 * Main Phase 3 entry point.
 */
export async function findSimilarProducts({
  query,
  features,
  croppedDataUrl,
  budgetId = 'any',
  settings = {},
  enabledStoreIds = null,
}) {
  const trimmedQuery = String(query || '').trim() || 'fashion apparel';
  const budget = getBudgetPreset(budgetId);
  const storeLinks = buildStoreCards(trimmedQuery, budgetId, features, enabledStoreIds);
  const provider = resolveSearchProvider(settings);

  let liveProducts = [];
  let providerLabel = 'Smart Store Links (Zero Key)';
  let notice = '';

  if (provider === 'serpapi_shopping') {
    try {
      liveProducts = await searchWithSerpApiShopping(trimmedQuery, budget, settings);
      providerLabel = 'SerpApi Google Shopping (Live)';
    } catch (err) {
      notice = `SerpApi Shopping unavailable (${formatFriendlySearchError(err)}). Showing direct store search cards.`;
    }
  } else if (provider === 'serpapi_lens') {
    try {
      if (!settings.imgbbApiKey?.trim()) {
        throw new Error(
          'SerpApi Google Lens requires a public image URL. Add an ImgBB key in Settings (uses 10-min auto-expiry), or switch to Google Shopping / Smart Store Links.'
        );
      }
      liveProducts = await searchWithSerpApiLens(croppedDataUrl, settings);
      providerLabel = 'SerpApi Google Lens (Visual Match)';
    } catch (err) {
      notice = formatFriendlySearchError(err);
    }
  } else if (provider === 'gemini_grounded') {
    try {
      liveProducts = await searchWithGeminiGrounding(trimmedQuery, budget, settings);
      providerLabel = 'Gemini + Google Search Grounding (Official)';
    } catch (err) {
      if (err?.status === 429 || /429|quota|rate.?limit/i.test(err?.message || '')) {
        notice =
          'Gemini Google Search Grounding hit your free-tier quota limit (HTTP 429). Your AI vision key still works for outfit detection — use the instant Amazon, Myntra, Flipkart & AJIO matches below, enable billing in Google AI Studio for Search Grounding, or add a SerpApi key for live price cards.';
        providerLabel = 'Direct Stores (Gemini Search quota reached)';
      } else {
        notice = `Gemini live product lookup unavailable (${formatFriendlySearchError(err)}). Use the direct store matches below.`;
      }
    }
  } else {
    notice =
      'Showing instant free store matches (no extra API quota used). Tap "Find Similar Items" to retry live search, or add a SerpApi key in Settings for product cards with prices.';
  }

  return {
    provider,
    providerLabel,
    notice,
    query: trimmedQuery,
    budget,
    storeLinks,
    products: rankProductsByPreferredStores(liveProducts, enabledStoreIds),
    searchedAt: Date.now(),
  };
}

/**
 * SerpApi Google Shopping (structured live product cards with thumbnails & INR prices).
 */
async function searchWithSerpApiShopping(query, budget, settings) {
  const gl = settings.region || 'in';
  const params = new URLSearchParams({
    engine: 'google_shopping',
    q: query,
    gl,
    hl: 'en',
    api_key: settings.serpApiKey.trim(),
  });
  if (budget?.min != null) params.set('min_price', String(budget.min));
  if (budget?.max != null) params.set('max_price', String(budget.max));

  const res = await fetch(`https://serpapi.com/search.json?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = await res.json();
  if (data.error) throw new Error(data.error);

  const items = data.shopping_results || [];
  return items.slice(0, 20).map((item, idx) => {
    const url = item.product_link || item.link || '';
    const store = classifyStoreFromUrl(url, item.source || '');
    return {
      id: `serp_shop_${idx}_${item.position || idx}`,
      title: item.title || 'Similar Item',
      price: item.price || (item.extracted_price ? `₹${item.extracted_price}` : ''),
      extractedPrice: typeof item.extracted_price === 'number' ? item.extracted_price : null,
      storeId: store?.id || 'other',
      storeName: store?.name || item.source || 'Retailer',
      badgeBg: store?.badgeBg || '#F1ECE6',
      badgeText: store?.badgeText || '#5A4A42',
      accent: store?.accent || '#6B5B53',
      rating: item.rating || null,
      reviews: item.reviews || null,
      thumbnail: item.thumbnail || '',
      url,
      matchSource: 'shopping',
      isPreferredStore: Boolean(store),
    };
  });
}

/**
 * SerpApi Google Lens visual match (requires ephemeral public URL via ImgBB 10-min expiry).
 */
async function searchWithSerpApiLens(croppedDataUrl, settings) {
  if (!croppedDataUrl) {
    throw new Error('Capture and crop an image first to run visual matching.');
  }

  // Upload temporarily to ImgBB with 600s auto-expiration
  const { base64 } = splitDataUrl(croppedDataUrl);
  const form = new FormData();
  form.append('image', base64);

  const uploadUrl = `https://api.imgbb.com/1/upload?expiration=600&key=${encodeURIComponent(
    settings.imgbbApiKey.trim()
  )}`;
  const uploadRes = await fetch(uploadUrl, { method: 'POST', body: form });
  if (!uploadRes.ok) {
    throw new Error(`Temporary image upload failed (HTTP ${uploadRes.status}).`);
  }
  const uploadData = await uploadRes.json();
  const publicUrl = uploadData?.data?.url;
  if (!publicUrl) {
    throw new Error('Temporary image upload did not return a public URL.');
  }

  const params = new URLSearchParams({
    engine: 'google_lens',
    url: publicUrl,
    country: settings.region || 'in',
    hl: 'en',
    api_key: settings.serpApiKey.trim(),
  });
  const lensRes = await fetch(`https://serpapi.com/search.json?${params.toString()}`);
  if (!lensRes.ok) {
    throw new Error(`SerpApi Lens HTTP ${lensRes.status}`);
  }
  const data = await lensRes.json();
  if (data.error) throw new Error(data.error);

  const matches = data.visual_matches || [];
  return matches.slice(0, 20).map((item, idx) => {
    const url = item.link || '';
    const store = classifyStoreFromUrl(url, item.source || '');
    return {
      id: `serp_lens_${idx}`,
      title: item.title || 'Visual Match',
      price: item.price?.value || '',
      extractedPrice: item.price?.extracted_value ?? null,
      storeId: store?.id || 'other',
      storeName: store?.name || item.source || 'Web Store',
      badgeBg: store?.badgeBg || '#F1ECE6',
      badgeText: store?.badgeText || '#5A4A42',
      accent: store?.accent || '#6B5B53',
      rating: null,
      reviews: null,
      thumbnail: item.thumbnail || '',
      url,
      matchSource: 'visual_lens',
      isPreferredStore: Boolean(store),
    };
  });
}

/**
 * Official Gemini API with Google Search Grounding (finds live links on Amazon.in, Myntra, Flipkart, AJIO).
 */
async function searchWithGeminiGrounding(query, budget, settings) {
  const apiKey = settings.geminiApiKey.trim();
  const model = (settings.geminiModel || 'gemini-3.5-flash').trim();
  const budgetNote =
    budget && (budget.min != null || budget.max != null)
      ? `Budget target: ${budget.label}.`
      : '';

  const prompt = `Search the web for similar fashion products matching: "${query}". ${budgetNote}
Prioritize live product pages on amazon.in, myntra.com, flipkart.com, and ajio.com.
Return ONLY a JSON object with this structure (use real URLs returned by search, never invent URLs):
{
  "products": [
    {
      "title": "Exact product title",
      "store": "Amazon | Myntra | Flipkart | AJIO | Other",
      "price": "e.g. ₹1,499 or empty string if unavailable",
      "url": "exact product URL from search"
    }
  ]
}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.2 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(extractReadableApiError(errText, res.status));
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const candidate = data?.candidates?.[0] || {};
  const text = (candidate.content?.parts || []).map((p) => p.text || '').join('\n');
  const groundingChunks = candidate.groundingMetadata?.groundingChunks || [];

  const collected = [];
  try {
    const parsed = parseJsonFromText(text);
    if (Array.isArray(parsed.products)) {
      for (let i = 0; i < parsed.products.length; i++) {
        const p = parsed.products[i];
        if (!p?.url || !/^https?:\/\//i.test(p.url)) continue;
        const store = classifyStoreFromUrl(p.url, p.store || '');
        collected.push({
          id: `gem_${i}`,
          title: p.title || 'Similar Item',
          price: p.price || '',
          extractedPrice: null,
          storeId: store?.id || 'other',
          storeName: store?.name || p.store || 'Retailer',
          badgeBg: store?.badgeBg || '#F1ECE6',
          badgeText: store?.badgeText || '#5A4A42',
          accent: store?.accent || '#6B5B53',
          thumbnail: '',
          url: p.url,
          matchSource: 'grounded',
          isPreferredStore: Boolean(store),
        });
      }
    }
  } catch {
    // Fall back to verified groundingChunks below
  }

  // Merge any verified grounding citation URLs not already listed
  const seenUrls = new Set(collected.map((item) => item.url));
  for (let i = 0; i < groundingChunks.length; i++) {
    const web = groundingChunks[i]?.web;
    if (!web?.uri || seenUrls.has(web.uri)) continue;
    const store = classifyStoreFromUrl(web.uri, web.title || '');
    if (!store && collected.length >= 10) continue;
    seenUrls.add(web.uri);
    collected.push({
      id: `gem_chunk_${i}`,
      title: web.title || 'Product Match',
      price: '',
      extractedPrice: null,
      storeId: store?.id || 'other',
      storeName: store?.name || 'Web Store',
      badgeBg: store?.badgeBg || '#F1ECE6',
      badgeText: store?.badgeText || '#5A4A42',
      accent: store?.accent || '#6B5B53',
      thumbnail: '',
      url: web.uri,
      matchSource: 'grounded',
      isPreferredStore: Boolean(store),
    });
  }

  return collected.slice(0, 16);
}

/**
 * Convert raw JSON error payloads into clean human-readable messages.
 */
export function extractReadableApiError(bodyText = '', status = 0) {
  try {
    const parsed = JSON.parse(bodyText);
    const msg = parsed?.error?.message;
    if (msg) return `HTTP ${status}: ${msg.split('\n')[0].slice(0, 180)}`;
  } catch {
    // not JSON
  }
  const clean = String(bodyText || '').replace(/\s+/g, ' ').trim();
  return status ? `HTTP ${status}${clean ? `: ${clean.slice(0, 140)}` : ''}` : clean.slice(0, 140);
}

function formatFriendlySearchError(err) {
  return String(err?.message || 'Unknown error').replace(/\s+/g, ' ').slice(0, 180);
}

/**
 * Float preferred Indian fashion marketplaces (Amazon, Myntra, Flipkart, AJIO) to the top.
 */
export function rankProductsByPreferredStores(products = [], enabledStoreIds = null) {
  const allowed =
    Array.isArray(enabledStoreIds) && enabledStoreIds.length > 0
      ? new Set(enabledStoreIds)
      : new Set(STORES.map((s) => s.id));

  return [...products].sort((a, b) => {
    const aPreferred = allowed.has(a.storeId) ? 1 : 0;
    const bPreferred = allowed.has(b.storeId) ? 1 : 0;
    if (aPreferred !== bPreferred) return bPreferred - aPreferred;
    const aThumb = a.thumbnail ? 1 : 0;
    const bThumb = b.thumbnail ? 1 : 0;
    return bThumb - aThumb;
  });
}
