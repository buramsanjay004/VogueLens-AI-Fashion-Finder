# VogueLens — AI Visual Fashion Finder (Chrome Extension, MV3)

A zero-build-step Manifest V3 Chrome Extension that captures the currently visible viewport **strictly in memory** (RAM), isolates dresses on Instagram, Facebook, and Pinterest, identifies garment features, and finds visually similar products on **Amazon.in, Myntra, Flipkart, and AJIO**.

## Official API Research Findings (2026)

- **Google Lens API:** Google does **not** offer an official public API for third-party developers. Lens remains a consumer feature inside Chrome/Google apps.
- **Bing Visual Search API:** Deprecated/retired by Microsoft.
- **Officially Supported Routes Used Here:**
  1. **Gemini Multimodal Vision API** (`generativelanguage.googleapis.com`, default model `gemini-3.5-flash`) — extracts garment type, colors, silhouette, neckline, sleeves, length, pattern, fabric, occasion, style tags, and shopping queries.
  2. **Google Cloud Vision API** (`vision.googleapis.com`) — optional official route using `LABEL_DETECTION`, `IMAGE_PROPERTIES`, and `WEB_DETECTION`.
  3. **Gemini + Google Search Grounding** — official Google route for discovering live product listings across Amazon.in, Myntra, Flipkart, and AJIO.
- **Optional Third-Party Visual Search Route:**
  - **SerpApi Google Shopping** (`engine=google_shopping`, `gl=in`) returns structured live product cards with thumbnails and INR prices.
  - **SerpApi Google Lens** (`engine=google_lens`) runs reverse visual matching via an ephemeral temporary image URL (requires user-supplied ImgBB key; uploads with `expiration=600` seconds).
- **Zero-Key Fallback (Works Out of the Box):**
  - Built-in local canvas color & texture estimator + instant deep-linked search cards for Amazon.in, Myntra, Flipkart, and AJIO.

## Phased Architecture

| Phase | Files | Capabilities |
| :--- | :--- | :--- |
| **Phase 1: Capture & Preview** | `manifest.json`, `background.js`, `lib/storage.js`, `lib/image-utils.js`, `sidepanel/*` | One-click capture (`activeTab` + scoped IG/FB/Pinterest host permissions), synchronous `chrome.sidePanel.open()` preserving MV3 user gesture, RAM-only `chrome.storage.session` storage, HiDPI interactive drag-to-crop canvas, Instagram post/Reel preset, `Alt+Shift+F` shortcut, right-click context menu, Clear RAM button. |
| **Phase 2: Dress Features** | `lib/feature-extractor.js`, `lib/image-utils.js` | Pluggable Gemini Vision, Google Cloud Vision, and local color/shape estimator. Editable attribute chips (`Garment`, `Color`, `Silhouette`, `Neckline`, `Sleeves`, `Length`, `Pattern`, `Fabric`, `Occasion`), color swatches, style tags, live editable query. |
| **Phase 3: Product Search** | `lib/product-search.js`, `lib/constants.js` | Budget filter presets (`Under ₹1,000` to `₹5,000+`), store filters (`Amazon`, `Myntra`, `Flipkart`, `AJIO`), live product cards via SerpApi / Gemini Grounding, zero-key direct store search cards, one-click "Open all", Save Look bookmarks (metadata only, no screenshots saved on disk). |

## Loading Unpacked in Chrome

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this project folder:
   `c:\Users\Dell\Desktop\Project AI-Powered Visual Fashion Finder`
4. Pin **VogueLens** to your Chrome toolbar.
5. Open **Instagram**, **Facebook**, or **Pinterest**, scroll to a dress you like, and click the VogueLens icon (or press `Alt+Shift+F`).

## Running Automated Validation

```powershell
node tests/validate.mjs
```
