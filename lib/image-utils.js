// Pure browser/canvas image utilities for cropping, resizing, and fashion color analysis.

/**
 * Fashion-calibrated reference color palette for accurate garment color naming.
 */
export const FASHION_COLORS = [
  { name: 'Black', rgb: [22, 22, 25] },
  { name: 'Charcoal', rgb: [58, 60, 66] },
  { name: 'Slate Grey', rgb: [112, 118, 126] },
  { name: 'Silver Grey', rgb: [176, 180, 186] },
  { name: 'Ivory', rgb: [243, 239, 228] },
  { name: 'White', rgb: [248, 248, 246] },
  { name: 'Cream', rgb: [232, 217, 194] },
  { name: 'Beige', rgb: [210, 186, 156] },
  { name: 'Champagne', rgb: [224, 200, 166] },
  { name: 'Camel', rgb: [188, 146, 102] },
  { name: 'Chocolate Brown', rgb: [86, 52, 36] },
  { name: 'Rust', rgb: [168, 72, 42] },
  { name: 'Terracotta', rgb: [189, 100, 74] },
  { name: 'Burgundy', rgb: [108, 26, 46] },
  { name: 'Wine', rgb: [88, 20, 42] },
  { name: 'Crimson Red', rgb: [178, 28, 38] },
  { name: 'Scarlet Red', rgb: [214, 46, 48] },
  { name: 'Coral', rgb: [230, 110, 92] },
  { name: 'Blush Pink', rgb: [236, 194, 194] },
  { name: 'Dusty Rose', rgb: [194, 128, 134] },
  { name: 'Rose Pink', rgb: [218, 112, 138] },
  { name: 'Hot Pink', rgb: [222, 48, 126] },
  { name: 'Magenta', rgb: [178, 36, 116] },
  { name: 'Lavender', rgb: [188, 168, 214] },
  { name: 'Lilac', rgb: [204, 180, 218] },
  { name: 'Plum', rgb: [102, 48, 92] },
  { name: 'Purple', rgb: [120, 62, 152] },
  { name: 'Navy Blue', rgb: [26, 42, 78] },
  { name: 'Royal Blue', rgb: [38, 78, 174] },
  { name: 'Cobalt Blue', rgb: [30, 96, 204] },
  { name: 'Denim Blue', rgb: [78, 112, 152] },
  { name: 'Sky Blue', rgb: [142, 192, 226] },
  { name: 'Powder Blue', rgb: [178, 206, 226] },
  { name: 'Teal', rgb: [28, 114, 124] },
  { name: 'Turquoise', rgb: [56, 172, 172] },
  { name: 'Mint Green', rgb: [164, 218, 194] },
  { name: 'Sage Green', rgb: [144, 164, 138] },
  { name: 'Olive Green', rgb: [106, 114, 62] },
  { name: 'Emerald Green', rgb: [22, 122, 82] },
  { name: 'Forest Green', rgb: [34, 78, 50] },
  { name: 'Mustard Yellow', rgb: [198, 150, 38] },
  { name: 'Gold', rgb: [204, 170, 78] },
  { name: 'Butter Yellow', rgb: [238, 220, 148] },
  { name: 'Yellow', rgb: [232, 196, 56] },
  { name: 'Peach', rgb: [240, 178, 146] },
  { name: 'Burnt Orange', rgb: [204, 96, 36] },
  { name: 'Orange', rgb: [228, 120, 44] },
];

/**
 * Load a data URL into an HTMLImageElement.
 * @param {string} dataUrl
 * @returns {Promise<HTMLImageElement>}
 */
export function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode captured image.'));
    img.src = dataUrl;
  });
}

/**
 * Convert an RGB triplet to the nearest named fashion color.
 * Pure helper (also usable in Node unit tests).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 */
export function rgbToFashionColor(r, g, b) {
  let best = FASHION_COLORS[0];
  let minDist = Infinity;

  for (const color of FASHION_COLORS) {
    // Weighted Euclidean distance tuned for human perception
    const dr = r - color.rgb[0];
    const dg = g - color.rgb[1];
    const db = b - color.rgb[2];
    const rMean = (r + color.rgb[0]) / 2;
    const dist =
      (2 + rMean / 256) * dr * dr +
      4 * dg * dg +
      (2 + (255 - rMean) / 256) * db * db;
    if (dist < minDist) {
      minDist = dist;
      best = color;
    }
  }

  return {
    name: best.name,
    hex: rgbToHex(r, g, b),
    referenceHex: rgbToHex(best.rgb[0], best.rgb[1], best.rgb[2]),
  };
}

export function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Compute default normalized crop rectangle tailored to the source platform.
 * Instagram feed/reel frames have side navigation and caption bars, so centering
 * tightly around the media area isolates the dress on the very first click.
 * @param {'instagram' | 'center' | 'full'} hint
 * @param {number} width
 * @param {number} height
 */
export function getPresetCropRect(hint, width, height) {
  const aspect = width / Math.max(1, height);

  if (hint === 'full') {
    return { x: 0, y: 0, w: 1, h: 1 };
  }

  if (hint === 'instagram') {
    // Typical desktop Instagram post/reel sits centered with nav on the left and comments/space on the right
    if (aspect > 1.35) {
      return { x: 0.24, y: 0.08, w: 0.42, h: 0.84 };
    }
    return { x: 0.14, y: 0.1, w: 0.72, h: 0.78 };
  }

  // Balanced center crop for Facebook / Pinterest / general web pages
  if (aspect > 1.35) {
    return { x: 0.28, y: 0.08, w: 0.44, h: 0.84 };
  }
  return { x: 0.15, y: 0.1, w: 0.7, h: 0.8 };
}

/**
 * Crop and optionally downscale a captured image using normalized coordinates (0..1).
 * Returns a base64 data URL (JPEG for compact API transfer, PNG optional).
 */
export async function cropDataUrl(
  sourceDataUrl,
  normRect,
  { maxDimension = 1024, format = 'image/jpeg', quality = 0.9 } = {}
) {
  const img = await loadImage(sourceDataUrl);
  const sx = Math.max(0, Math.round(normRect.x * img.naturalWidth));
  const sy = Math.max(0, Math.round(normRect.y * img.naturalHeight));
  const sw = Math.max(1, Math.min(img.naturalWidth - sx, Math.round(normRect.w * img.naturalWidth)));
  const sh = Math.max(1, Math.min(img.naturalHeight - sy, Math.round(normRect.h * img.naturalHeight)));

  const scale = Math.min(1, maxDimension / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

  return {
    dataUrl: canvas.toDataURL(format, quality),
    width: dw,
    height: dh,
    sourceWidth: sw,
    sourceHeight: sh,
  };
}

/**
 * Strip data URL prefix, returning `{ mimeType, base64 }`.
 * @param {string} dataUrl
 */
export function splitDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) {
    throw new Error('Invalid image data URL.');
  }
  return { mimeType: match[1], base64: match[2] };
}

/**
 * Check whether an RGB pixel closely matches a background reference sample.
 * Pure helper (also unit tested).
 */
export function isCloseRgb(a, b, threshold = 42) {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db <= threshold * threshold;
}

/**
 * Extract dominant garment colors from the cropped region:
 *  - Samples outer border ring to detect studio/feed background colors and down-weight them.
 *  - Weights the torso/garment center (lower-middle box) higher than face/edges.
 *  - Uses 16-step quantization to separate dark shades (Black vs Navy vs Charcoal vs Forest Green).
 */
export async function analyzeImageLocally(dataUrl) {
  const img = await loadImage(dataUrl);
  const sampleSize = 96;
  const canvas = document.createElement('canvas');
  canvas.width = sampleSize;
  canvas.height = sampleSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, sampleSize, sampleSize);

  const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

  // 1) Collect background reference colors from the outer border ring
  const borderBuckets = new Map();
  for (let y = 0; y < sampleSize; y++) {
    for (let x = 0; x < sampleSize; x++) {
      const isBorder = x < 6 || x >= sampleSize - 6 || y < 6 || y >= sampleSize - 6;
      if (!isBorder) continue;
      const idx = (y * sampleSize + x) * 4;
      if (data[idx + 3] < 200) continue;
      const qr = Math.round(data[idx] / 24) * 24;
      const qg = Math.round(data[idx + 1] / 24) * 24;
      const qb = Math.round(data[idx + 2] / 24) * 24;
      const key = `${qr},${qg},${qb}`;
      const b = borderBuckets.get(key) || { rSum: 0, gSum: 0, bSum: 0, count: 0 };
      b.rSum += data[idx];
      b.gSum += data[idx + 1];
      b.bSum += data[idx + 2];
      b.count++;
      borderBuckets.set(key, b);
    }
  }
  const bgRefs = Array.from(borderBuckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((b) => [b.rSum / b.count, b.gSum / b.count, b.bSum / b.count]);

  // 2) Tally foreground garment color buckets with background suppression
  const buckets = new Map();
  let edgeEnergy = 0;
  let edgeSamples = 0;
  let totalLum = 0;
  let lumCount = 0;

  for (let y = 0; y < sampleSize; y++) {
    for (let x = 0; x < sampleSize; x++) {
      const idx = (y * sampleSize + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a < 200) continue;

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      totalLum += lum;
      lumCount++;

      const nx = x / sampleSize;
      const ny = y / sampleSize;
      // Ignore extreme outer margins (Instagram white/dark chrome)
      if (nx < 0.08 || nx > 0.92 || ny < 0.06 || ny > 0.94) continue;

      // Focus extra weight on the torso/garment area (avoiding head/sky at top)
      const isTorso = nx > 0.22 && nx < 0.78 && ny > 0.26 && ny < 0.86;
      const matchesBg = bgRefs.some((bg) => isCloseRgb([r, g, b], bg, 36));
      let weight = isTorso ? 4 : 1;
      if (matchesBg) weight *= 0.2;

      // Quantize color bins (16-step) to keep Black / Navy / Charcoal / Emerald distinct
      const qr = Math.round(r / 16) * 16;
      const qg = Math.round(g / 16) * 16;
      const qb = Math.round(b / 16) * 16;
      const key = `${qr},${qg},${qb}`;
      const existing = buckets.get(key) || { rSum: 0, gSum: 0, bSum: 0, count: 0 };
      existing.rSum += r * weight;
      existing.gSum += g * weight;
      existing.bSum += b * weight;
      existing.count += weight;
      buckets.set(key, existing);

      // Estimate visual texture/edge density in the torso region for pattern clue
      if (isTorso && x > 0 && y > 0) {
        const leftIdx = idx - 4;
        const upIdx = idx - sampleSize * 4;
        const diff =
          Math.abs(r - data[leftIdx]) +
          Math.abs(g - data[leftIdx + 1]) +
          Math.abs(b - data[leftIdx + 2]) +
          Math.abs(r - data[upIdx]) +
          Math.abs(g - data[upIdx + 1]) +
          Math.abs(b - data[upIdx + 2]);
        edgeEnergy += diff / 6;
        edgeSamples++;
      }
    }
  }

  // Merge quantized buckets that map to the same named fashion color
  const colorScores = new Map();
  for (const bucket of buckets.values()) {
    const avgR = bucket.rSum / bucket.count;
    const avgG = bucket.gSum / bucket.count;
    const avgB = bucket.bSum / bucket.count;
    const named = rgbToFashionColor(avgR, avgG, avgB);
    const prev = colorScores.get(named.name) || { ...named, score: 0, rSum: 0, gSum: 0, bSum: 0 };
    prev.score += bucket.count;
    prev.rSum += avgR * bucket.count;
    prev.gSum += avgG * bucket.count;
    prev.bSum += avgB * bucket.count;
    colorScores.set(named.name, prev);
  }

  const rankedColors = Array.from(colorScores.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((item) => ({
      name: item.name,
      hex: rgbToHex(item.rSum / item.score, item.gSum / item.score, item.bSum / item.score),
      share: item.score,
    }));

  const totalScore = rankedColors.reduce((sum, c) => sum + c.share, 0) || 1;
  const normalizedColors = rankedColors.map((c) => ({
    name: c.name,
    hex: c.hex,
    percent: Math.round((c.share / totalScore) * 100),
  }));

  // Avoid defaulting to pure studio background White/Ivory if a clear garment color follows
  let primary = normalizedColors[0] || { name: 'Black', hex: '#222222', percent: 100 };
  if (
    ['White', 'Ivory', 'Silver Grey'].includes(primary.name) &&
    normalizedColors[1] &&
    normalizedColors[1].percent >= 18
  ) {
    primary = normalizedColors[1];
  }

  const avgEdge = edgeSamples > 0 ? edgeEnergy / edgeSamples : 0;
  const patternHint = avgEdge > 22 ? 'Printed' : avgEdge > 13 ? 'Textured' : 'Solid';
  const aspectRatio = img.naturalHeight / Math.max(1, img.naturalWidth);
  const lengthHint = aspectRatio > 1.35 ? 'Maxi' : aspectRatio > 1.05 ? 'Midi' : 'Mini';
  const avgLum = lumCount > 0 ? totalLum / lumCount : 128;

  return {
    dominantColors: normalizedColors,
    primaryColor: primary,
    patternHint,
    lengthHint,
    aspectRatio: Number(aspectRatio.toFixed(2)),
    brightness: avgLum > 165 ? 'bright' : avgLum < 90 ? 'dark' : 'balanced',
    edgeComplexity: Number(avgEdge.toFixed(1)),
  };
}
