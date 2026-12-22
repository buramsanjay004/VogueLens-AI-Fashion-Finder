# StyleSnap – AI Visual Fashion Finder

Full-stack **Chrome Extension (Manifest V3) + Python FastAPI Backend** that captures the currently visible browser tab strictly in memory on user click, lets you isolate a specific clothing item, identifies its exact fashion attributes via AI vision, and searches visually similar products across **Amazon, Myntra, Flipkart, Ajio, and Meesho**.

> Built cleanly in `stylesnap/` so it sits alongside the earlier standalone `VogueLens` extension without modifying it.

## Folder Structure

```text
stylesnap/
├── README.md
├── docs/
│   └── ARCHITECTURE.md             # System design, API research, privacy model & testing guide
├── backend/
│   ├── requirements.txt            # FastAPI, Uvicorn, Pillow, httpx, Pydantic, optional SQLAlchemy/psycopg
│   ├── .env.example                # Safe environment variable template (no real keys committed)
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py                 # FastAPI app, CORS, health check, error handlers
│   │   ├── config.py               # Environment config loader (Pydantic Settings)
│   │   ├── schemas.py              # Request/Response models for analyze, search, health, history
│   │   ├── routers/
│   │   │   ├── __init__.py
│   │   │   ├── fashion.py          # POST /api/v1/analyze, /api/v1/search, /api/v1/find-outfit
│   │   │   └── history.py          # Optional PostgreSQL preferences & metadata-only search history
│   │   ├── services/
│   │   │   ├── __init__.py
│   │   │   ├── image_processor.py  # In-memory decode, validate, crop, resize, local palette (Pillow)
│   │   │   ├── vision_service.py   # Gemini Vision API (primary) + Google Cloud Vision (optional) + local fallback
│   │   │   ├── search_service.py   # SerpApi Shopping/Lens + Gemini Google Search Grounding + Meesho/Amazon/Myntra/Flipkart/Ajio builders
│   │   │   └── similarity.py       # Feature-overlap & color-aware similarity scoring (transparent heuristic when provider lacks scores)
│   │   └── db/
│   │       ├── __init__.py
│   │       └── database.py         # Optional PostgreSQL SQLAlchemy wiring (disabled by default; metadata only, never images)
│   └── tests/
│       └── test_api.py             # Automated pytest / TestClient suite covering endpoints, cropping, schemas & store links
└── extension/
    ├── manifest.json               # Manifest V3 (activeTab, scripting, storage; minimal permissions)
    ├── background.js               # Service worker: capture coordination, session RAM cache, message router
    ├── content/
    │   └── selector.js             # Injected on demand via chrome.scripting for dragging a box around a specific clothing item
    ├── icons/
    │   ├── icon-16.png
    │   ├── icon-32.png
    │   ├── icon-48.png
    │   └── icon-128.png
    ├── lib/
    │   ├── config.js               # Backend URL default, supported stores (Amazon, Myntra, Flipkart, Ajio, Meesho)
    │   ├── api-client.js           # Secure REST client communicating with FastAPI backend
    │   └── image-utils.js          # In-memory crop & color utilities
    ├── popup/
    │   ├── popup.html              # Responsive luxury fashion popup ("Find This Outfit")
    │   ├── popup.css               # Editorial ivory/charcoal/rose UI with loading shimmer & responsive grid
    │   └── popup.js                # Full workflow: Capture → Select Item → Identify → Search → Compare → Shop
    └── tests/
        └── validate.mjs            # Node.js MV3 manifest, icon header & module unit tests
```

## Quick Start

### 1. Start the Python FastAPI Backend

```powershell
cd "c:\Users\Dell\Desktop\Project AI-Powered Visual Fashion Finder\stylesnap\backend"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env and add your GEMINI_API_KEY (free tier works for vision) and optional SERPAPI_KEY / GOOGLE_CLOUD_VISION_API_KEY
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

### 2. Load the Chrome Extension

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked**.
3. Select `c:\Users\Dell\Desktop\Project AI-Powered Visual Fashion Finder\stylesnap\extension`.
4. Pin **StyleSnap** to your toolbar.

### 3. Test on Instagram / Facebook / Pinterest / YouTube

1. Open an Instagram post/Reel, Facebook video, Pinterest pin, or YouTube video with a visible outfit.
2. Click the **StyleSnap** toolbar icon.
3. Click **Find This Outfit** (or **Select Item on Page** to drag a box directly around one garment if multiple clothes appear).
4. Review the captured preview, identified attributes (`Category`, `Gender`, `Color`, `Pattern`, `Fabric`, `Style`, `Neckline`, `Sleeves`, `Price Range`), and similar product cards from **Amazon, Myntra, Flipkart, Ajio, and Meesho**.
5. Click any product card to open the original shopping site in a new tab.
