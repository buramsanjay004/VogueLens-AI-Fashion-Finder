# StyleSnap – System Architecture & Technical Design

## 1. End-to-End Architecture

```mermaid
flowchart LR
  U["User on Instagram / Facebook / Pinterest / YouTube"] -->|"Clicks StyleSnap Icon + Find This Outfit"| P["Chrome Extension Popup (MV3)"]
  P -->|"Optional: Drag Crop Box"| CS["chrome.scripting Overlay (content/selector.js)"]
  P -->|"chrome.tabs.captureVisibleTab (RAM only)"| BG["Service Worker (background.js)"]
  BG -->|"Base64 JPEG/PNG (never saved to disk)"| API["Python FastAPI Backend (127.0.0.1:8000)"]
  API --> IMG["image_processor.py (Pillow in-memory crop + BG-suppressed palette)"]
  IMG --> VIS["vision_service.py (Gemini Vision / Cloud Vision / Local Fallback)"]
  VIS --> SRC["search_service.py (SerpApi Shopping / Lens / Gemini Grounding / Direct Store URLs)"]
  SRC --> SIM["similarity.py (Color + Attribute + Store Relevance Scoring)"]
  SIM -->|"JSON: attributes + products + prices + links"| P
  API -.->|"Optional metadata only (no images)"| DB[("PostgreSQL (Optional)")]
```

## 2. Google Lens Official API Investigation

- **Does Google Lens offer an official public third-party API?** **No.** Google Lens remains a consumer product feature inside Google apps and Chrome, with no official developer REST API.
- **Bing Visual Search API status:** Microsoft deprecated and retired the Bing Search / Visual Search APIs.
- **What StyleSnap implements instead (honest, supported routes only):**
  1. **Gemini Multimodal Vision API** (official Google AI REST API) — analyzes the in-memory cropped garment image to detect gender, category (shirt vs. t-shirt vs. polo vs. saree vs. kurti vs. jeans vs. dress), color, pattern, fabric appearance, design/style, neck design, sleeve type, and approximate INR price category.
  2. **Google Cloud Vision API** (optional official Google Cloud route) — `OBJECT_LOCALIZATION`, `LABEL_DETECTION`, `IMAGE_PROPERTIES`, and `WEB_DETECTION`.
  3. **SerpApi Google Shopping (`engine=google_shopping`)** (optional third-party structured product search) — returns real product thumbnails, titles, INR prices, ratings, and direct retailer URLs.
  4. **SerpApi Google Lens (`engine=google_lens`)** (optional third-party visual match) — only runs if the user explicitly configures **both** `SERPAPI_KEY` and an ephemeral `IMGBB_API_KEY` (10-minute auto-expiry, since Lens requires a publicly reachable image URL). Clearly discloses external image transfer before use.
  5. **Gemini + Google Search Grounding** (official Google AI tool) — discovers real live product URLs on Amazon.in, Myntra, Flipkart, Ajio, and Meesho using `google_search` grounding metadata.
  6. **Zero-Key Direct Store Links** (always available fallback) — constructs filtered, real search URLs for **Amazon.in, Myntra, Flipkart, Ajio, and Meesho** so users can never hit a dead end even before configuring paid/free API keys.

## 3. Obtaining API Keys

| Key | Where to Get It | Required? | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) (free tier available for Flash vision input) | Recommended | Automatic AI outfit recognition + grounded live shopping links |
| `GOOGLE_CLOUD_VISION_API_KEY` | Google Cloud Console → Enable Vision API → Credentials | Optional | Official alternative vision recognition & web entity matching |
| `SERPAPI_KEY` | [serpapi.com](https://serpapi.com/) | Optional | Live structured Google Shopping cards with prices & thumbnails (and optional Lens matching) |
| `IMGBB_API_KEY` | [api.imgbb.com](https://api.imgbb.com/) | Optional | Ephemeral 10-minute URL upload used **only** when `search_provider=serpapi_lens` |
| `DATABASE_URL` | Any PostgreSQL instance (e.g., local Postgres / Supabase / Neon) | Optional | Metadata-only search history & user preferences (never stores images) |

## 4. Privacy & Security Design

1. **Explicit user gesture only:** Capture happens exclusively when the user clicks **"Find This Outfit"** or **"Select Item on Page"** inside the popup.
2. **No continuous monitoring:** Zero background content scripts, zero automatic DOM scraping, zero tab-history tracking.
3. **In-memory image handling:** `chrome.tabs.captureVisibleTab` returns a data URL kept solely in memory (`chrome.storage.session` / JS heap). The FastAPI backend processes bytes via `io.BytesIO` + Pillow and **never writes images to disk or PostgreSQL**.
4. **Minimal Chrome permissions:** Only `activeTab`, `scripting`, and `storage`, plus scoped host access strictly for the configured backend (`http://127.0.0.1:8000/*`, `http://localhost:8000/*`).
5. **External transfer transparency:** Both the popup UI and `/api/v1/health` disclose which AI/search provider will receive the image before any network call is sent.
6. **Zero credentials collected:** Never reads Instagram/Facebook/Pinterest/YouTube cookies, passwords, or private DOM tokens.
7. **Input hardening:** Strict Pydantic payload validation, image byte-size cap (8 MB), safe MIME verification, normalized crop bounds clamped to `[0, 1]`, and strict CORS policy.

## 5. Testing Checklist

- **Backend unit & API tests:** `pytest` inside `stylesnap/backend` (tests `/api/v1/health`, `/api/v1/analyze` local mode, `/api/v1/search` store builders for Amazon/Myntra/Flipkart/Ajio/Meesho, `/api/v1/find-outfit` end-to-end with in-memory synthetic shirt image, crop clamping, similarity scoring, invalid image rejection, and Gemini `thought: true` filtering).
- **Extension validation:** `node tests/validate.mjs` inside `stylesnap/extension` (validates MV3 manifest, permissions, PNG headers, icons, HTML/CSS references, and JS module helpers).
- **Manual browser tests:**
  1. Instagram post & Reel (multiple items → test **Select Item on Page**).
  2. Facebook feed photo.
  3. Pinterest pin (vertical image).
  4. YouTube paused video frame.
  5. Men's t-shirt vs. shirt vs. saree vs. kurti vs. dress (verify category & gender accuracy with `GEMINI_API_KEY` set).
  6. Chrome internal page (`chrome://extensions`) → verify graceful error message.
  7. Backend stopped → verify clear connection error message with start command hint.
