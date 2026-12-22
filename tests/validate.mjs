import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

async function main() {
  console.log('1) Checking manifest.json and required files...');
  const manifestPath = path.join(ROOT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3, 'Must be Manifest V3');
  assert.ok(manifest.permissions.includes('activeTab'), 'Missing activeTab');
  assert.ok(manifest.permissions.includes('sidePanel'), 'Missing sidePanel');
  assert.ok(manifest.permissions.includes('storage'), 'Missing storage');
  assert.equal(manifest.action?.default_popup, undefined, 'Must omit default_popup so action.onClicked fires');

  const requiredFiles = [
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    ...Object.values(manifest.icons),
    'sidepanel/sidepanel.css',
    'sidepanel/sidepanel.js',
    'lib/constants.js',
    'lib/storage.js',
    'lib/image-utils.js',
    'lib/feature-extractor.js',
    'lib/product-search.js',
  ];

  for (const rel of requiredFiles) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing required file: ${rel}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 0, `File is empty: ${rel}`);
  }

  // Verify PNG magic bytes on icons
  for (const [size, rel] of Object.entries(manifest.icons)) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assert.equal(buf[0], 0x89, `Icon ${size} invalid PNG header`);
    assert.equal(buf[1], 0x50, `Icon ${size} invalid PNG header`);
    assert.equal(buf[2], 0x4e, `Icon ${size} invalid PNG header`);
    assert.equal(buf[3], 0x47, `Icon ${size} invalid PNG header`);
  }

  console.log('2) Importing and testing core modules...');
  const constants = await import(pathToFileURL(path.join(ROOT, 'lib/constants.js')).href);
  const imageUtils = await import(pathToFileURL(path.join(ROOT, 'lib/image-utils.js')).href);
  const extractor = await import(pathToFileURL(path.join(ROOT, 'lib/feature-extractor.js')).href);
  const search = await import(pathToFileURL(path.join(ROOT, 'lib/product-search.js')).href);

  // Platform detection
  assert.equal(constants.detectPlatform('https://www.instagram.com/p/ABC123/').id, 'instagram');
  assert.equal(constants.detectPlatform('https://www.instagram.com/reels/XYZ/').cropHint, 'instagram');
  assert.equal(constants.detectPlatform('https://www.facebook.com/watch').id, 'facebook');
  assert.equal(constants.detectPlatform('https://in.pinterest.com/pin/12345/').id, 'pinterest');
  assert.equal(constants.detectPlatform('https://example.com/shop').isPrimary, false);

  // Capturable URL guard
  assert.equal(constants.isCapturableUrl('https://www.instagram.com/'), true);
  assert.equal(constants.isCapturableUrl('chrome://extensions/'), false);
  assert.equal(constants.isCapturableUrl('https://chromewebstore.google.com/detail/x'), false);

  // Fashion color naming
  assert.equal(imageUtils.rgbToFashionColor(20, 120, 80).name, 'Emerald Green');
  assert.equal(imageUtils.rgbToFashionColor(24, 24, 26).name, 'Black');
  assert.equal(imageUtils.rgbToFashionColor(194, 128, 134).name, 'Dusty Rose');

  // Crop presets stay within normalized bounds [0, 1]
  for (const hint of ['instagram', 'center', 'full']) {
    const rect = imageUtils.getPresetCropRect(hint, 1440, 900);
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.w > 0 && rect.h > 0);
    assert.ok(rect.x + rect.w <= 1.0001 && rect.y + rect.h <= 1.0001);
  }

  // JSON parsing tolerance
  const parsedFence = extractor.parseJsonFromText('```json\n{"garmentType":"Midi Dress"}\n```');
  assert.equal(parsedFence.garmentType, 'Midi Dress');

  // REGRESSION: Filter out Gemini thinking parts (`thought: true`) before JSON parse
  const visibleGeminiText = extractor.extractGeminiTextParts({
    candidates: [
      {
        content: {
          parts: [
            { thought: true, text: 'Let me inspect the shirt collar and {color}...' },
            { text: '{"gender":"men","garmentType":"Casual Shirt","primaryColor":"Navy Blue"}' },
          ],
        },
      },
    ],
  });
  const parsedThinking = extractor.parseJsonFromText(visibleGeminiText);
  assert.equal(parsedThinking.gender, 'men');
  assert.equal(parsedThinking.garmentType, 'Casual Shirt');
  assert.equal(parsedThinking.primaryColor, 'Navy Blue');

  // Background RGB similarity helper for local color suppression
  assert.equal(imageUtils.isCloseRgb([245, 245, 245], [250, 248, 244], 36), true);
  assert.equal(imageUtils.isCloseRgb([24, 28, 34], [250, 248, 244], 36), false);

  // Search query builder deduplicates overlapping tokens
  const dressQuery = extractor.buildSearchQuery(
    {
      gender: 'women',
      garmentType: 'Midi Dress',
      primaryColor: 'Emerald Green',
      pattern: 'Solid',
      fabric: 'Satin',
      silhouette: 'A-Line',
      length: 'Midi',
      neckline: 'V-Neck',
      sleeveStyle: 'Sleeveless',
    },
    { gender: 'auto' }
  );
  assert.equal(dressQuery, 'women Emerald Green Satin A-Line V-Neck Sleeveless Midi Dress');

  // REGRESSION: Men's T-Shirt MUST search for men's t-shirt, NEVER women or dress!
  const mensTeeQuery = extractor.buildSearchQuery(
    {
      gender: 'men',
      garmentType: 'Oversized T-Shirt',
      primaryColor: 'Black',
      pattern: 'Graphic Print',
      fabric: 'Cotton',
      silhouette: 'Oversized',
      length: 'Regular',
      neckline: 'Crew Neck',
      sleeveStyle: 'Drop Shoulder',
    },
    { gender: 'women' } // Even if stale setting said 'women', detected feature gender MUST win
  );
  assert.equal(mensTeeQuery, 'men Black Graphic Print Cotton Crew Neck Drop Shoulder Oversized T-Shirt');
  assert.ok(!/women|dress/i.test(mensTeeQuery), 'Men tee query must never contain women or dress');

  // REGRESSION: Neutral/auto unknown item MUST NOT default to women or dress
  const neutralQuery = extractor.buildSearchQuery(
    {
      gender: 'auto',
      garmentType: 'Outfit',
      primaryColor: 'Navy Blue',
      pattern: 'Solid',
    },
    { gender: 'auto' }
  );
  assert.equal(neutralQuery, 'Navy Blue apparel');
  assert.ok(!/women|dress/i.test(neutralQuery), 'Neutral query must never inject women or dress');

  // REGRESSION: Clue inference detects men's t-shirt from page/label text
  const teeClues = extractor.inferGarmentCluesFromText("Men's Black Oversized Graphic T-Shirt | Instagram");
  assert.equal(teeClues.gender, 'men');
  assert.equal(teeClues.garmentType, 'T-Shirt');
  assert.equal(teeClues.pattern, 'Graphic Print');
  assert.equal(teeClues.silhouette, 'Oversized');

  // REGRESSION: Cloud Vision mapper handles men's t-shirt accurately
  const visionMapped = extractor.mapCloudVisionResponse(
    {
      localizedObjectAnnotations: [{ name: 'Top' }],
      labelAnnotations: [
        { description: 'T-shirt' },
        { description: 'Clothing' },
        { description: 'Man' },
        { description: 'Cotton' },
        { description: 'Sleeve' },
      ],
      imagePropertiesAnnotation: {
        dominantColors: {
          colors: [{ color: { red: 25, green: 25, blue: 28 }, pixelFraction: 0.72 }],
        },
      },
      webDetection: { webEntities: [{ description: 'Crew neck' }] },
    },
    { gender: 'auto' }
  );
  assert.equal(visionMapped.gender, 'men');
  assert.equal(visionMapped.garmentType, 'T-Shirt');
  assert.equal(visionMapped.fabric, 'Cotton');
  assert.ok(visionMapped.searchQuery.toLowerCase().includes('men'));
  assert.ok(visionMapped.searchQuery.toLowerCase().includes('t-shirt'));
  assert.ok(!/women|dress/i.test(visionMapped.searchQuery));

  // Verify Stage 1 quick scan function is exported
  assert.equal(typeof extractor.quickScanOutfitStage1, 'function');
  assert.equal(typeof extractor.testGeminiApiKey, 'function');

  // Verify DEFAULT_SETTINGS is gender-neutral
  assert.equal(constants.DEFAULT_SETTINGS.gender, 'auto');
  assert.ok(constants.FASHION_TAXONOMY.garmentType.includes('T-Shirt'));
  assert.ok(constants.QUICK_GARMENT_CHIPS.includes('T-Shirt'));

  // Provider resolution
  assert.equal(extractor.resolveAnalysisProvider({}), 'local');
  assert.equal(extractor.resolveAnalysisProvider({ geminiApiKey: 'AIzaTest' }), 'gemini');
  assert.equal(extractor.resolveAnalysisProvider({ cloudVisionApiKey: 'AIzaVision' }), 'cloud_vision');

  assert.equal(search.resolveSearchProvider({}), 'smart_links');
  assert.equal(search.resolveSearchProvider({ geminiApiKey: 'AIzaTest' }), 'gemini_grounded');
  assert.equal(search.resolveSearchProvider({ serpApiKey: 'serp123', geminiApiKey: 'AIzaTest' }), 'serpapi_shopping');

  // Store URL classification & builder
  assert.equal(search.classifyStoreFromUrl('https://www.myntra.com/dresses/abc').id, 'myntra');
  assert.equal(search.classifyStoreFromUrl('https://www.amazon.in/dp/B0123').id, 'amazon');
  assert.equal(search.classifyStoreFromUrl('https://www.flipkart.com/item').id, 'flipkart');
  assert.equal(search.classifyStoreFromUrl('https://www.ajio.com/p/123').id, 'ajio');

  const cards = search.buildStoreCards('women emerald satin midi dress', '1000-2500', {
    primaryColor: 'Emerald Green',
    fabric: 'Satin',
  });
  assert.equal(cards.length, 4);
  assert.ok(cards.find((c) => c.storeId === 'amazon').url.includes('amazon.in'));
  assert.ok(cards.find((c) => c.storeId === 'amazon').url.includes('low-price=1000'));
  assert.ok(cards.find((c) => c.storeId === 'myntra').url.includes('myntra.com'));
  assert.ok(cards.find((c) => c.storeId === 'flipkart').url.includes('flipkart.com'));
  assert.ok(cards.find((c) => c.storeId === 'ajio').url.includes('ajio.com'));

  console.log('3) Checking HTML/CSS references...');
  const html = fs.readFileSync(path.join(ROOT, 'sidepanel/sidepanel.html'), 'utf8');
  assert.ok(html.includes('sidepanel.css'), 'HTML missing stylesheet reference');
  assert.ok(html.includes('sidepanel.js'), 'HTML missing script reference');

  console.log('ALL CHECKS PASSED.');
}

main().catch((err) => {
  console.error('VALIDATION FAILED:', err);
  process.exit(1);
});
