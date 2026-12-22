# AI-Powered Visual Fashion Finder

Two Chrome Extension (Manifest V3) projects for capturing outfits in memory while browsing **Instagram, Facebook, Pinterest, and YouTube**, identifying garment features with AI vision, and finding similar products across **Amazon.in, Myntra, Flipkart, Ajio, and Meesho**.

> **API note:** Google Lens does not offer an official public third-party API, and Microsoft deprecated Bing Visual Search. Both projects use officially supported routes (**Gemini Multimodal Vision**, optional **Google Cloud Vision**, optional **SerpApi Google Shopping / Lens**, and zero-key direct store links).

## Projects Included

### 1. VogueLens (`/` — Root, `v1.3.1`)
Standalone zero-build-step Chrome Side Panel extension (no backend required):
- One-click in-memory tab capture (`chrome.tabs.captureVisibleTab` + `chrome.storage.session`)
- Interactive HiDPI drag-to-crop canvas with Instagram post/Reel presets
- Stage 1 Gemini AI Quick Detect (gender, outfit type, fabric colour)
- Phase 2 editable garment features (menswear, womenswear, and unisex)
- Phase 3 budget/store filters & direct links for **Amazon.in, Myntra, Flipkart, and AJIO** (plus optional SerpApi live cards)
- Docs: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

### 2. StyleSnap (`stylesnap/` — Full-Stack, `v1.0.0`)
Full-stack Chrome Extension Popup + Python FastAPI backend:
- **`stylesnap/extension/`** — MV3 Popup (`Find This Outfit`), on-demand page region selector (`chrome.scripting`), responsive product grid
- **`stylesnap/backend/`** — Python FastAPI REST API (`POST /api/v1/find-outfit`, `/analyze`, `/search`, `/health`), Pillow in-memory cropping & background-suppressed color palette, optional PostgreSQL metadata history
- Docs: [stylesnap/README.md](stylesnap/README.md) · [stylesnap/docs/ARCHITECTURE.md](stylesnap/docs/ARCHITECTURE.md)

## Quick Start

### Load VogueLens (Standalone)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the repository root folder.
3. *(Optional)* Click the gear icon → paste your free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) → **Test Key** → **Save Settings**.

### Run StyleSnap (Full-Stack)
```powershell
cd stylesnap/backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Optional: add GEMINI_API_KEY and/or SERPAPI_KEY to .env
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
Then load `stylesnap/extension` via `chrome://extensions` → **Developer mode** → **Load unpacked**.

## Privacy & Security
- Screenshots are captured **only** on explicit user click and processed strictly in memory.
- Real API keys are never committed (`.env` files are excluded by `.gitignore`).
