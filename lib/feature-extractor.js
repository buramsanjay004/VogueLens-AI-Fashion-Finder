// Phase 2: Garment & Outfit Feature Identification
// Supports:
//  1. Official Gemini Multimodal Vision API (recommended — detects gender, exact garment type, fit, print, fabric)
//  2. Official Google Cloud Vision API (Labels + Image Properties + Web Detection + Objects)
//  3. Built-in Local Analyzer (zero API key — honest neutral color/texture detection + page-title clue extraction)

import { analyzeImageLocally, rgbToFashionColor, splitDataUrl } from './image-utils.js';

/**
 * Safely parse JSON from an AI response, tolerating optional markdown code fences.
 * @param {string} text
 */
export function parseJsonFromText(text = '') {
  const trimmed = String(text).trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
    if (fenced) {
      return JSON.parse(fenced[1].trim());
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error('Could not parse structured fashion attributes from response.');
  }
}

/**
 * Normalize gender/audience labels to one of: 'men' | 'women' | 'unisex' | 'kids' | 'auto'.
 */
export function normalizeGender(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (!val || val === 'auto' || val === 'unknown' || val === 'any') return 'auto';
  if (['men', 'man', 'male', 'mens', "men's", 'menswear', 'gentleman', 'guy'].includes(val)) return 'men';
  if (['women', 'woman', 'female', 'womens', "women's", 'womenswear', 'lady', 'ladies'].includes(val)) return 'women';
  if (['unisex', 'gender-neutral', 'neutral', 'all'].includes(val)) return 'unisex';
  if (['kids', 'kid', 'boy', 'boys', 'girl', 'girls', 'child', 'children', 'toddler'].includes(val)) return 'kids';
  return 'auto';
}

/**
 * Infer garment type, audience/gender, and pattern cues from text (tab title, URL, Cloud Vision labels).
 * Strictly avoids defaulting to "women" or "Dress" unless explicit clues exist.
 */
export function inferGarmentCluesFromText(rawText = '') {
  const text = ` ${String(rawText || '').toLowerCase()} `;

  let gender = 'auto';
  const hasMen =
    /\b(men|mens|men's|menswear|male|man|boyfriend|gents|groom)\b/.test(text) &&
    !/\b(women|womens|women's|womenswear)\b/.test(text);
  const hasWomen = /\b(women|womens|women's|womenswear|female|woman|lady|ladies|bridal|girl)\b/.test(text);
  const hasKids = /\b(kids|toddler|children|boyswear|girlswear)\b/.test(text);
  const hasUnisex = /\bunisex\b/.test(text);

  if (hasUnisex) gender = 'unisex';
  else if (hasKids) gender = 'kids';
  else if (hasMen && !hasWomen) gender = 'men';
  else if (hasWomen && !hasMen) gender = 'women';

  const garmentType = matchKeyword(text, [
    ['oversized t-shirt', 'Oversized T-Shirt'],
    ['oversized tee', 'Oversized T-Shirt'],
    ['polo t-shirt', 'Polo T-Shirt'],
    ['polo shirt', 'Polo T-Shirt'],
    ['polo', 'Polo T-Shirt'],
    ['t-shirt', 'T-Shirt'],
    ['tshirt', 'T-Shirt'],
    ['t shirt', 'T-Shirt'],
    ['tee shirt', 'T-Shirt'],
    [' tee ', 'T-Shirt'],
    ['sweatshirt', 'Sweatshirt'],
    ['hoodie', 'Hoodie'],
    ['denim jacket', 'Denim Jacket'],
    ['bomber jacket', 'Bomber Jacket'],
    ['nehru jacket', 'Nehru Jacket'],
    ['jacket', 'Jacket'],
    ['blazer', 'Blazer'],
    ['overcoat', 'Coat'],
    ['trench coat', 'Coat'],
    ['sweater', 'Sweater'],
    ['pullover', 'Sweater'],
    ['cardigan', 'Sweater'],
    ['formal shirt', 'Formal Shirt'],
    ['casual shirt', 'Casual Shirt'],
    ['shirt dress', 'Shirt Dress'],
    ['button-down', 'Shirt'],
    ['button down', 'Shirt'],
    ['shirt', 'Shirt'],
    ['cargo pants', 'Cargo Pants'],
    ['cargos', 'Cargo Pants'],
    ['chinos', 'Chinos'],
    ['joggers', 'Joggers'],
    ['track pants', 'Joggers'],
    ['trousers', 'Trousers'],
    ['jeans', 'Jeans'],
    ['denim', 'Jeans'],
    ['shorts', 'Shorts'],
    ['tank top', 'Tank Top'],
    ['crop top', 'Crop Top'],
    ['blouse', 'Blouse'],
    ['skirt', 'Skirt'],
    ['kurta set', 'Kurta Set'],
    ['sherwani', 'Sherwani'],
    ['kurta', 'Kurta'],
    ['anarkali', 'Anarkali'],
    ['lehenga', 'Lehenga'],
    ['saree', 'Saree'],
    ['sari', 'Saree'],
    ['maxi dress', 'Maxi Dress'],
    ['midi dress', 'Midi Dress'],
    ['mini dress', 'Mini Dress'],
    ['bodycon dress', 'Bodycon Dress'],
    ['a-line dress', 'A-Line Dress'],
    ['wrap dress', 'Wrap Dress'],
    ['cocktail dress', 'Dress'],
    ['wedding dress', 'Gown'],
    ['jumpsuit', 'Jumpsuit'],
    ['co-ord', 'Co-ord Set'],
    ['coord', 'Co-ord Set'],
    ['gown', 'Gown'],
    ['dress', 'Dress'],
    ['top', 'Top'],
  ]);

  const pattern = matchKeyword(text, [
    ['graphic print', 'Graphic Print'],
    ['graphic', 'Graphic Print'],
    ['typography', 'Typography'],
    ['colorblock', 'Colorblock'],
    ['colourblock', 'Colorblock'],
    ['tie-dye', 'Tie-Dye'],
    ['tie dye', 'Tie-Dye'],
    ['camouflage', 'Camouflage'],
    ['camo', 'Camouflage'],
    ['floral', 'Floral'],
    ['polka', 'Polka Dot'],
    ['striped', 'Striped'],
    ['stripes', 'Striped'],
    ['checkered', 'Checkered'],
    ['checked', 'Checkered'],
    ['plaid', 'Checkered'],
    ['lace', 'Lace'],
    ['embroidered', 'Embroidered'],
    ['embroidery', 'Embroidered'],
    ['sequin', 'Sequined'],
    ['logo', 'Logo'],
  ]);

  const fabric = matchKeyword(text, [
    ['organic cotton', 'Organic Cotton'],
    ['french terry', 'French Terry'],
    ['dry-fit', 'Dry-Fit'],
    ['dry fit', 'Dry-Fit'],
    ['fleece', 'Fleece'],
    ['pique', 'Pique'],
    ['jersey', 'Jersey'],
    ['corduroy', 'Corduroy'],
    ['satin', 'Satin'],
    ['silk', 'Silk'],
    ['chiffon', 'Chiffon'],
    ['georgette', 'Georgette'],
    ['denim', 'Denim'],
    ['velvet', 'Velvet'],
    ['cotton', 'Cotton'],
    ['linen', 'Linen'],
    ['wool', 'Wool'],
    ['knit', 'Knit'],
    ['polyester', 'Polyester'],
  ]);

  const silhouette = matchKeyword(text, [
    ['oversized', 'Oversized'],
    ['relaxed fit', 'Relaxed Fit'],
    ['slim fit', 'Slim Fit'],
    ['regular fit', 'Regular Fit'],
    ['boxy', 'Boxy'],
    ['bodycon', 'Bodycon'],
    ['a-line', 'A-Line'],
    ['fit & flare', 'Fit & Flare'],
    ['tailored', 'Tailored'],
    ['cropped', 'Cropped'],
  ]);

  const neckline = matchKeyword(text, [
    ['crew neck', 'Crew Neck'],
    ['round neck', 'Round Neck'],
    ['v-neck', 'V-Neck'],
    ['v neck', 'V-Neck'],
    ['polo collar', 'Polo Collar'],
    ['mandarin collar', 'Mandarin Collar'],
    ['henley', 'Henley'],
    ['turtleneck', 'Turtleneck'],
    ['high neck', 'High Neck'],
    ['hooded', 'Hooded'],
    ['off-shoulder', 'Off-Shoulder'],
    ['square neck', 'Square Neck'],
  ]);

  const sleeveStyle = matchKeyword(text, [
    ['drop shoulder', 'Drop Shoulder'],
    ['half sleeve', 'Half Sleeve'],
    ['short sleeve', 'Short Sleeve'],
    ['full sleeve', 'Full Sleeve'],
    ['long sleeve', 'Long Sleeve'],
    ['sleeveless', 'Sleeveless'],
    ['3/4 sleeve', '3/4 Sleeve'],
    ['raglan', 'Raglan Sleeve'],
    ['puff sleeve', 'Puff Sleeve'],
  ]);

  return { gender, garmentType, pattern, fabric, silhouette, neckline, sleeveStyle };
}

/**
 * Build a concise, e-commerce-optimized search query from structured garment features.
 * NEVER injects "women" or "Dress" unless explicitly set/detected.
 */
export function buildSearchQuery(features, { gender: settingGender = 'auto' } = {}) {
  const parts = [];

  const featureGender = normalizeGender(features?.gender);
  const fallbackGender = normalizeGender(settingGender);
  const resolvedGender = featureGender !== 'auto' ? featureGender : fallbackGender;

  if (resolvedGender === 'men') parts.push('men');
  else if (resolvedGender === 'women') parts.push('women');
  else if (resolvedGender === 'kids') parts.push('kids');
  else if (resolvedGender === 'unisex') parts.push('unisex');

  const color = cleanVal(features?.primaryColor);
  if (color) parts.push(color);

  const pattern = cleanVal(features?.pattern);
  if (pattern && pattern !== 'Solid') parts.push(pattern);

  const fabric = cleanVal(features?.fabric);
  if (fabric) parts.push(fabric);

  const silhouette = cleanVal(features?.silhouette);
  const garmentType = cleanVal(features?.garmentType) || 'Outfit';
  if (silhouette && !garmentType.toLowerCase().includes(silhouette.toLowerCase())) {
    parts.push(silhouette);
  }

  const length = cleanVal(features?.length);
  if (
    length &&
    length !== 'Regular' &&
    !garmentType.toLowerCase().includes(length.toLowerCase())
  ) {
    parts.push(length);
  }

  const neckline = cleanVal(features?.neckline);
  if (neckline && !garmentType.toLowerCase().includes(neckline.toLowerCase())) {
    parts.push(neckline);
  }

  const sleeveStyle = cleanVal(features?.sleeveStyle);
  if (sleeveStyle) parts.push(sleeveStyle);

  // If user/AI picked a specific garment type use it; if still Unknown/Outfit, keep it neutral
  if (garmentType && garmentType !== 'Outfit') {
    parts.push(garmentType);
  } else {
    parts.push('apparel');
  }

  // Deduplicate repeated tokens case-insensitively while preserving order
  const seen = new Set();
  const unique = [];
  for (const raw of parts.join(' ').split(/\s+/)) {
    const key = raw.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(raw);
  }
  return unique.join(' ');
}

function cleanVal(value) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (['unknown', 'n/a', 'none', 'null', 'not visible', 'any', 'auto'].includes(trimmed.toLowerCase())) {
    return '';
  }
  return trimmed;
}

/**
 * Resolve which analysis provider should run given user settings.
 */
export function resolveAnalysisProvider(settings) {
  const pref = settings?.analysisProvider || 'auto';
  if (pref === 'local') return 'local';
  if (pref === 'gemini') {
    return settings?.geminiApiKey?.trim() ? 'gemini' : 'local';
  }
  if (pref === 'cloud_vision') {
    return settings?.cloudVisionApiKey?.trim() ? 'cloud_vision' : 'local';
  }
  // 'auto'
  if (settings?.geminiApiKey?.trim()) return 'gemini';
  if (settings?.cloudVisionApiKey?.trim()) return 'cloud_vision';
  return 'local';
}

/**
 * Main Phase 2 entry point.
 * @param {string} croppedDataUrl
 * @param {object} settings
 * @param {{ pageTitle?: string, pageUrl?: string }} context
 */
export async function analyzeGarmentFeatures(croppedDataUrl, settings = {}, context = {}) {
  const chosenProvider = resolveAnalysisProvider(settings);

  if (chosenProvider === 'gemini') {
    try {
      return await analyzeWithGemini(croppedDataUrl, settings, context);
    } catch (err) {
      const fallback = await analyzeWithLocalFallback(croppedDataUrl, settings, context);
      return {
        ...fallback,
        warning: `Gemini Vision failed (${err.message}). Showing local estimate — please verify Gender & Garment Type below.`,
      };
    }
  }

  if (chosenProvider === 'cloud_vision') {
    try {
      return await analyzeWithCloudVision(croppedDataUrl, settings, context);
    } catch (err) {
      const fallback = await analyzeWithLocalFallback(croppedDataUrl, settings, context);
      return {
        ...fallback,
        warning: `Google Cloud Vision failed (${err.message}). Showing local estimate — please verify Gender & Garment Type below.`,
      };
    }
  }

  return analyzeWithLocalFallback(croppedDataUrl, settings, context);
}

// Keep alias export for backwards compatibility
export const analyzeDressFeatures = analyzeGarmentFeatures;

export const GEMINI_MODEL_CANDIDATES = [
  'gemini-3.5-flash',
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.0-flash',
];

/**
 * Extract only non-thought text parts from a Gemini generateContent response.
 * Prevents Gemini 2.5 / 3.x thinking parts (`thought: true`) from breaking JSON parsing.
 */
export function extractGeminiTextParts(responseJson) {
  const parts = responseJson?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  const visible = parts
    .filter((p) => !p?.thought && typeof p?.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
  if (visible) return visible;
  return parts.map((p) => p?.text || '').join('\n').trim();
}

/**
 * Query Google's official models list endpoint to discover live Flash models enabled on this key.
 */
async function discoverGeminiFlashModels(apiKey) {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models : [];
    return models
      .filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          typeof m.name === 'string' &&
          /flash/i.test(m.name) &&
          !/image-generation|tts|audio|live|embedding/i.test(m.name)
      )
      .map((m) => m.name.replace(/^models\//, ''));
  } catch {
    return [];
  }
}

/**
 * Test a Gemini API key and return the best working Flash model ID for vision analysis.
 * Automatically discovers live models on the key if static fallback IDs return 404.
 */
export async function testGeminiApiKey(apiKey, preferredModel = 'gemini-3.5-flash') {
  const key = String(apiKey || '').trim();
  if (!key) {
    throw new Error('Paste your Gemini API key first.');
  }

  const staticCandidates = buildUniqueModelList(preferredModel);
  let lastError = 'No compatible Gemini Flash model responded.';

  const tryModels = async (list) => {
    for (const model of list) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(key)}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Reply with OK' }] }],
          generationConfig: { maxOutputTokens: 5, temperature: 0 },
        }),
      });

      if (res.ok) {
        return { ok: true, model };
      }

      const bodyText = await res.text().catch(() => '');
      const shortErr = extractApiErrorMessage(bodyText, res.status);
      lastError = shortErr;

      if (res.status === 400 && /api[_ ]?key/i.test(shortErr)) throw new Error(shortErr);
      if (res.status === 401 || res.status === 403) throw new Error(shortErr);
    }
    return null;
  };

  const firstPass = await tryModels(staticCandidates);
  if (firstPass) return firstPass;

  // Auto-discover available models directly from the key's account
  const discovered = (await discoverGeminiFlashModels(key)).filter(
    (m) => !staticCandidates.includes(m)
  );
  if (discovered.length > 0) {
    const secondPass = await tryModels(discovered);
    if (secondPass) return secondPass;
  }

  throw new Error(lastError);
}

function buildUniqueModelList(preferredModel) {
  const list = [];
  const first = String(preferredModel || '').trim();
  if (first) list.push(first);
  for (const m of GEMINI_MODEL_CANDIDATES) {
    if (!list.includes(m)) list.push(m);
  }
  return list;
}

function extractApiErrorMessage(bodyText, status) {
  try {
    const parsed = JSON.parse(bodyText);
    if (parsed?.error?.message) return `HTTP ${status}: ${parsed.error.message}`;
  } catch {
    // ignore JSON parse failure
  }
  return `HTTP ${status}${bodyText ? `: ${bodyText.slice(0, 140)}` : ''}`;
}

/**
 * Stage 1 fast Gemini Vision scan: detects ONLY outfit gender, exact outfit type
 * (Shirt vs T-Shirt vs Polo vs Hoodie vs Dress), and exact fabric color right after capture.
 * Returns `{ provider, gender, garmentType, primaryColor, secondaryColor, colorHex, confidence, warning? }`.
 */
export async function quickScanOutfitStage1(croppedDataUrl, settings = {}, context = {}) {
  const apiKey = settings?.geminiApiKey?.trim();
  if (!apiKey) {
    const local = await analyzeImageLocally(croppedDataUrl);
    const clues = inferGarmentCluesFromText(`${context.pageTitle || ''} ${context.pageUrl || ''}`);
    return {
      provider: 'local',
      providerLabel: 'Local Color Only',
      isGemini: false,
      needsKey: true,
      gender: clues.gender !== 'auto' ? clues.gender : normalizeGender(settings.gender),
      garmentType: clues.garmentType || 'Unknown',
      primaryColor: local.primaryColor.name,
      secondaryColor:
        local.dominantColors.find((c) => c.name !== local.primaryColor.name && c.percent >= 16)
          ?.name || '',
      colorHex: local.primaryColor.hex,
      dominantColors: local.dominantColors,
      confidence: clues.garmentType ? 0.55 : 0.3,
    };
  }

  const candidates = buildUniqueModelList(settings.geminiModel || 'gemini-3.5-flash');
  const { mimeType, base64 } = splitDataUrl(croppedDataUrl);
  const pageHint = context.pageTitle ? `\nPage clue: ${context.pageTitle.slice(0, 120)}` : '';

  const prompt = `Quick fashion scan. Look at the main outfit/garment in this image and IGNORE background walls and skin tone.
Distinguish accurately:
- Shirt (structured collar + full button placket) vs T-Shirt (soft crew/V-neck, no buttons) vs Polo T-Shirt (collar + 2-3 buttons) vs Hoodie (hood) vs Dress vs Kurta vs Jacket vs Jeans.${pageHint}
Return ONLY compact JSON:
{"gender":"men|women|unisex|kids|auto","garmentType":"exact outfit type","primaryColor":"exact garment fabric color name","secondaryColor":"accent color or empty","colorHex":"#RRGGBB","confidence":0.92}`;

  const runOnModel = async (model, useJsonMime = true) => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const generationConfig = useJsonMime
      ? { temperature: 0.1, maxOutputTokens: 200, responseMimeType: 'application/json' }
      : { temperature: 0.1, maxOutputTokens: 200 };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64 } },
            ],
          },
        ],
        generationConfig,
      }),
    });

    if (res.ok) return res.json();
    const errText = await res.text().catch(() => '');
    const err = new Error(extractApiErrorMessage(errText, res.status));
    err.status = res.status;
    throw err;
  };

  let data = null;
  let usedModel = candidates[0];
  let lastError = 'Gemini quick scan failed.';

  const tryList = async (list) => {
    for (const model of list) {
      try {
        data = await runOnModel(model, true);
        usedModel = model;
        return true;
      } catch (err) {
        lastError = err.message;
        if (err.status === 400 && /mime|json/i.test(err.message)) {
          try {
            data = await runOnModel(model, false);
            usedModel = model;
            return true;
          } catch (retryErr) {
            lastError = retryErr.message;
          }
        }
        if (
          err.status === 401 ||
          err.status === 403 ||
          (err.status === 400 && /api[_ ]?key/i.test(err.message))
        ) {
          throw err;
        }
      }
    }
    return false;
  };

  try {
    const ok = await tryList(candidates);
    if (!ok) {
      const discovered = (await discoverGeminiFlashModels(apiKey)).filter(
        (m) => !candidates.includes(m)
      );
      if (discovered.length > 0) {
        await tryList(discovered);
      }
    }

    if (!data) throw new Error(lastError);
    const parsed = parseJsonFromText(extractGeminiTextParts(data));
    return {
      provider: 'gemini',
      providerLabel: `Gemini AI (${usedModel})`,
      isGemini: true,
      needsKey: false,
      gender: normalizeGender(parsed.gender),
      garmentType: cleanVal(parsed.garmentType) || 'Outfit',
      primaryColor: cleanVal(parsed.primaryColor) || 'Unknown',
      secondaryColor: cleanVal(parsed.secondaryColor) || '',
      colorHex: /^#[0-9a-f]{6}$/i.test(parsed.colorHex || '') ? parsed.colorHex : '#8C5E58',
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.88,
    };
  } catch (err) {
    // Keep Stage 1 usable with local color fallback + clear error reason
    const local = await analyzeImageLocally(croppedDataUrl);
    return {
      provider: 'local',
      providerLabel: 'Local Fallback',
      isGemini: false,
      needsKey: false,
      warning: `Gemini Stage 1 error: ${err.message}`,
      gender: normalizeGender(settings.gender),
      garmentType: 'Unknown',
      primaryColor: local.primaryColor.name,
      secondaryColor: '',
      colorHex: local.primaryColor.hex,
      dominantColors: local.dominantColors,
      confidence: 0.3,
    };
  }
}

/**
 * Official Gemini Multimodal Vision API (with automatic model fallback & live model discovery).
 */
async function analyzeWithGemini(dataUrl, settings, context = {}) {
  const apiKey = settings.geminiApiKey.trim();
  const candidates = buildUniqueModelList(settings.geminiModel || 'gemini-3.5-flash');
  const { mimeType, base64 } = splitDataUrl(dataUrl);
  const pageHint = context.pageTitle ? `\nPage title context (optional clue): ${context.pageTitle.slice(0, 140)}` : '';

  const prompt = `You are a senior fashion stylist and visual merchandising AI covering ALL categories: menswear, womenswear, unisex streetwear, ethnic wear, outerwear, tops, tees, shirts, hoodies, bottoms, and dresses.
Carefully inspect the main garment visible in this image and distinguish exact details:
- SHIRT vs T-SHIRT vs POLO: Check for a structured collar + full front button placket (Shirt), soft ribbed crew/V-neck with no buttons (T-Shirt), collar + short 2-3 button placket (Polo T-Shirt), drawstring hood (Hoodie).
- ACTUAL COLOR: Identify the exact garment fabric color ONLY (ignore wall/studio backdrop and skin tone).
- ACTUAL GENDER: Do NOT assume dress or womenswear — check garment cut, shoulders, collar, buttons, and styling.${pageHint}
Return STRICT JSON matching this exact schema (use "Unknown" if a detail is not clearly visible):
{
  "gender": "men" | "women" | "unisex" | "kids" | "auto",
  "garmentType": "exact type e.g. T-Shirt, Oversized T-Shirt, Polo T-Shirt, Casual Shirt, Formal Shirt, Hoodie, Sweatshirt, Jacket, Blazer, Jeans, Trousers, Cargo Pants, Kurta, Saree, Top, Midi Dress, Maxi Dress",
  "primaryColor": "concise fashion color name e.g. Black, Navy Blue, Olive Green, White, Emerald Green",
  "secondaryColor": "secondary color or accent, or empty string",
  "colorHex": "#RRGGBB hex matching the primary garment color",
  "silhouette": "fit e.g. Regular Fit, Slim Fit, Oversized, Relaxed Fit, Boxy, Tailored, A-Line, Bodycon",
  "neckline": "e.g. Crew Neck, Round Neck, V-Neck, Polo Collar, Spread Collar, Mandarin Collar, Hooded, Square Neck",
  "sleeveStyle": "e.g. Half Sleeve, Short Sleeve, Long Sleeve, Full Sleeve, Drop Shoulder, Sleeveless",
  "length": "e.g. Regular, Cropped, Hip-Length, Longline, Full-Length, Midi, Maxi, Mini",
  "pattern": "e.g. Solid, Graphic Print, Typography, Colorblock, Striped, Checkered, Floral, Embroidered",
  "fabric": "best visual estimate e.g. Cotton, Jersey, Pique, Fleece, Denim, Linen, Satin, Silk, Knit",
  "occasion": "e.g. Casual, Streetwear, Everyday, Gym / Sports, Office, Formal, Party, Festive",
  "styleTags": ["3 to 5 short tags like streetwear, minimalist, graphic, breathable, boxy"],
  "shortDescription": "One crisp neutral editorial sentence describing the exact garment (e.g. 'Men's black oversized cotton crew-neck graphic t-shirt').",
  "searchQuery": "8-12 keyword query matching the ACTUAL gender and garment type for Indian e-commerce (Amazon India, Myntra, Flipkart, AJIO)",
  "alternativeQueries": ["2 shorter alternative search queries"],
  "confidence": 0.92
}`;

  let data = null;
  let usedModel = candidates[0];
  let lastError = 'Gemini request failed.';

  const callModel = async (model, useJsonMime = true) => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const generationConfig = useJsonMime
      ? { temperature: 0.15, responseMimeType: 'application/json' }
      : { temperature: 0.15 };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64 } },
            ],
          },
        ],
        generationConfig,
      }),
    });

    if (response.ok) {
      return response.json();
    }
    const errText = await response.text().catch(() => '');
    const msg = extractApiErrorMessage(errText, response.status);
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  };

  const tryList = async (list) => {
    for (const model of list) {
      try {
        data = await callModel(model, true);
        usedModel = model;
        return true;
      } catch (err) {
        lastError = err.message;
        // If a model rejects responseMimeType JSON mode with 400, retry plain text JSON
        if (err.status === 400 && /mime|json/i.test(err.message)) {
          try {
            data = await callModel(model, false);
            usedModel = model;
            return true;
          } catch (retryErr) {
            lastError = retryErr.message;
          }
        }
        // Auth/key errors fail everywhere — abort immediately
        if (err.status === 401 || err.status === 403 || (err.status === 400 && /api[_ ]?key/i.test(err.message))) {
          throw err;
        }
      }
    }
    return false;
  };

  const ok = await tryList(candidates);
  if (!ok) {
    const discovered = (await discoverGeminiFlashModels(apiKey)).filter(
      (m) => !candidates.includes(m)
    );
    if (discovered.length > 0) {
      await tryList(discovered);
    }
  }

  if (!data) {
    throw new Error(lastError);
  }

  const rawText = extractGeminiTextParts(data);
  const parsed = parseJsonFromText(rawText);

  const normalized = normalizeFeatures(parsed, {
    provider: 'gemini',
    providerLabel: `Gemini Vision (${usedModel})`,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.88,
  });

  if (!normalized.searchQuery) {
    normalized.searchQuery = buildSearchQuery(normalized, { gender: settings.gender });
  }
  return normalized;
}

/**
 * Pure mapper from a Google Cloud Vision API response object into structured garment features.
 * Exported for unit testing.
 */
export function mapCloudVisionResponse(res = {}, { gender: settingGender = 'auto', pageTitle = '' } = {}) {
  const labels = (res.labelAnnotations || []).map((l) => l.description || '');
  const objectNames = (res.localizedObjectAnnotations || []).map((o) => o.name || '');
  const webEntities = (res.webDetection?.webEntities || [])
    .map((e) => e.description)
    .filter(Boolean)
    .slice(0, 8);

  const dominantRaw = res.imagePropertiesAnnotation?.dominantColors?.colors || [];
  const dominantColors = dominantRaw.slice(0, 4).map((entry) => {
    const c = entry.color || {};
    const named = rgbToFashionColor(c.red || 0, c.green || 0, c.blue || 0);
    return {
      name: named.name,
      hex: named.hex,
      percent: Math.round((entry.pixelFraction || 0) * 100),
    };
  });

  const primary = dominantColors[0] || { name: 'Black', hex: '#222222', percent: 100 };
  // Give localized objects, labels, and page title highest priority
  const combinedText = [
    ...objectNames,
    ...labels,
    ...webEntities,
    pageTitle,
  ].join(' ');

  const clues = inferGarmentCluesFromText(combinedText);
  const resolvedGender =
    clues.gender !== 'auto' ? clues.gender : normalizeGender(settingGender);
  const garmentType = clues.garmentType || 'Outfit';
  const pattern = clues.pattern || 'Solid';
  const fabric = clues.fabric || 'Unknown';
  const genderPrefix =
    resolvedGender === 'men'
      ? "Men's "
      : resolvedGender === 'women'
      ? "Women's "
      : resolvedGender === 'kids'
      ? "Kids' "
      : resolvedGender === 'unisex'
      ? 'Unisex '
      : '';

  const features = normalizeFeatures(
    {
      gender: resolvedGender,
      garmentType,
      primaryColor: primary.name,
      secondaryColor: dominantColors[1]?.name || '',
      colorHex: primary.hex,
      silhouette: clues.silhouette || 'Unknown',
      neckline: clues.neckline || 'Unknown',
      sleeveStyle: clues.sleeveStyle || 'Unknown',
      pattern,
      fabric,
      dominantColors,
      styleTags: webEntities.slice(0, 4),
      shortDescription: `Detected ${genderPrefix}${primary.name.toLowerCase()} ${garmentType.toLowerCase()} via Google Cloud Vision (${
        webEntities[0] || labels[0] || 'apparel match'
      }).`,
      webMatches: (res.webDetection?.pagesWithMatchingImages || [])
        .slice(0, 5)
        .map((p) => ({ title: p.pageTitle || 'Web Match', url: p.url })),
    },
    {
      provider: 'cloud_vision',
      providerLabel: 'Google Cloud Vision API',
      confidence: 0.78,
    }
  );

  features.searchQuery = buildSearchQuery(features, { gender: settingGender });
  return features;
}

/**
 * Official Google Cloud Vision API (Objects + Labels + Image Properties + Web Detection).
 */
async function analyzeWithCloudVision(dataUrl, settings, context = {}) {
  const apiKey = settings.cloudVisionApiKey.trim();
  const { base64 } = splitDataUrl(dataUrl);

  const endpoint = `https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(
    apiKey
  )}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [
        {
          image: { content: base64 },
          features: [
            { type: 'OBJECT_LOCALIZATION', maxResults: 10 },
            { type: 'LABEL_DETECTION', maxResults: 15 },
            { type: 'IMAGE_PROPERTIES', maxResults: 5 },
            { type: 'WEB_DETECTION', maxResults: 10 },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status}${errText ? `: ${errText.slice(0, 140)}` : ''}`);
  }

  const data = await response.json();
  const res = data?.responses?.[0] || {};
  if (res.error?.message) {
    throw new Error(res.error.message);
  }

  return mapCloudVisionResponse(res, {
    gender: settings.gender,
    pageTitle: context.pageTitle || '',
  });
}

/**
 * Built-in local analyzer (runs 100% offline in the browser, zero API key required).
 * IMPORTANT: Never falsely guesses "Women's Dress" — detects dominant color & visual pattern
 * locally, pulls clues from the page title/URL if present, and stays gender-neutral otherwise.
 */
async function analyzeWithLocalFallback(dataUrl, settings = {}, context = {}) {
  const local = await analyzeImageLocally(dataUrl);
  const primary = local.primaryColor;
  const secondary =
    local.dominantColors.find((c) => c.name !== primary.name && c.percent >= 14)?.name || '';

  const clues = inferGarmentCluesFromText(`${context.pageTitle || ''} ${context.pageUrl || ''}`);
  const resolvedGender =
    clues.gender !== 'auto' ? clues.gender : normalizeGender(settings.gender);
  const garmentType = clues.garmentType || 'Outfit';
  const pattern =
    clues.pattern ||
    (local.patternHint === 'Printed' ? 'Graphic Print' : 'Solid');

  const needsManualConfirm = !clues.garmentType || resolvedGender === 'auto';
  const genderLabel =
    resolvedGender === 'men'
      ? "Men's "
      : resolvedGender === 'women'
      ? "Women's "
      : resolvedGender === 'kids'
      ? "Kids' "
      : resolvedGender === 'unisex'
      ? 'Unisex '
      : '';

  const description = needsManualConfirm
    ? `Local mode detected dominant color ${primary.name} (${local.patternHint.toLowerCase()} texture) without guessing gender or category. Pick Men / Women and garment type (e.g. T-Shirt, Shirt, Hoodie, Dress) below — or add a Gemini API key in Settings for automatic AI recognition.`
    : `Estimated ${genderLabel}${primary.name.toLowerCase()} ${garmentType.toLowerCase()} (${pattern.toLowerCase()}). Confirm or adjust chips below.`;

  const features = normalizeFeatures(
    {
      gender: resolvedGender,
      garmentType,
      primaryColor: primary.name,
      secondaryColor: secondary,
      colorHex: primary.hex,
      dominantColors: local.dominantColors,
      silhouette: clues.silhouette || 'Unknown',
      neckline: clues.neckline || 'Unknown',
      sleeveStyle: clues.sleeveStyle || 'Unknown',
      length: 'Regular',
      pattern,
      fabric: clues.fabric || 'Unknown',
      occasion: 'Casual',
      styleTags: [local.brightness === 'dark' ? 'Dark tone' : 'Light tone', `${local.patternHint} look`],
      shortDescription: description,
    },
    {
      provider: 'local',
      providerLabel: 'Local Color Estimator',
      confidence: needsManualConfirm ? 0.3 : 0.55,
      isLocalEstimate: true,
      needsManualConfirm,
    }
  );

  features.searchQuery = buildSearchQuery(features, { gender: settings.gender });
  return features;
}

function matchKeyword(text, pairs) {
  for (const [needle, label] of pairs) {
    if (text.includes(needle)) return label;
  }
  return '';
}

function normalizeFeatures(raw, meta) {
  const tags = Array.isArray(raw.styleTags)
    ? raw.styleTags.map((t) => String(t).trim()).filter(Boolean).slice(0, 6)
    : [];
  const altQueries = Array.isArray(raw.alternativeQueries)
    ? raw.alternativeQueries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
    : [];
  const dominantColors = Array.isArray(raw.dominantColors)
    ? raw.dominantColors.slice(0, 4)
    : raw.primaryColor
    ? [{ name: raw.primaryColor, hex: raw.colorHex || '#8C5E58', percent: 100 }]
    : [];

  return {
    provider: meta.provider,
    providerLabel: meta.providerLabel,
    confidence: meta.confidence,
    isLocalEstimate: Boolean(meta.isLocalEstimate),
    needsManualConfirm: Boolean(meta.needsManualConfirm),
    gender: normalizeGender(raw.gender),
    garmentType: cleanVal(raw.garmentType) || 'Outfit',
    primaryColor: cleanVal(raw.primaryColor) || 'Black',
    secondaryColor: cleanVal(raw.secondaryColor) || '',
    colorHex: /^#[0-9a-f]{6}$/i.test(raw.colorHex || '') ? raw.colorHex : '#8C5E58',
    dominantColors,
    silhouette: cleanVal(raw.silhouette) || 'Unknown',
    neckline: cleanVal(raw.neckline) || 'Unknown',
    sleeveStyle: cleanVal(raw.sleeveStyle) || 'Unknown',
    length: cleanVal(raw.length) || 'Unknown',
    pattern: cleanVal(raw.pattern) || 'Solid',
    fabric: cleanVal(raw.fabric) || 'Unknown',
    occasion: cleanVal(raw.occasion) || 'Unknown',
    styleTags: tags,
    shortDescription: String(raw.shortDescription || '').trim(),
    searchQuery: String(raw.searchQuery || '').trim(),
    alternativeQueries: altQueries,
    webMatches: Array.isArray(raw.webMatches) ? raw.webMatches : [],
    analyzedAt: Date.now(),
  };
}
