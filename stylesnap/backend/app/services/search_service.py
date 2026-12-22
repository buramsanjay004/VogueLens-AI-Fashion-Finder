"""Visual & E-Commerce Product Search Service.

Supported marketplaces:
  - Amazon (amazon.in)
  - Myntra (myntra.com)
  - Flipkart (flipkart.com)
  - Ajio (ajio.com)
  - Meesho (meesho.com)

Official API note:
  Google Lens does NOT provide an official public third-party API, and Bing Visual Search
  was deprecated. StyleSnap uses:
    1. SerpApi Google Shopping (optional live product cards + INR prices + thumbnails)
    2. SerpApi Google Lens (optional visual matching via 10-min auto-expiring ImgBB URL)
    3. Gemini + Google Search Grounding (official Google AI live URL discovery)
    4. Real direct store search URLs (always available, zero API key required)
"""

import base64
import re
from typing import Any, Callable, Optional
from urllib.parse import quote, urlencode
import httpx

from ..config import Settings
from ..schemas import GarmentAttributes, ProductResult, SearchResponse
from .similarity import rank_products
from .vision_service import extract_gemini_visible_text, parse_json_from_text

STORE_META: dict[str, dict[str, Any]] = {
    "amazon": {
        "name": "Amazon",
        "domain": "amazon.in",
        "badge_bg": "#FFF4E5",
        "badge_text": "#8A4F04",
    },
    "myntra": {
        "name": "Myntra",
        "domain": "myntra.com",
        "badge_bg": "#FDECF2",
        "badge_text": "#9E1B47",
    },
    "flipkart": {
        "name": "Flipkart",
        "domain": "flipkart.com",
        "badge_bg": "#EBF2FD",
        "badge_text": "#15448F",
    },
    "ajio": {
        "name": "Ajio",
        "domain": "ajio.com",
        "badge_bg": "#ECF1F3",
        "badge_text": "#23353E",
    },
    "meesho": {
        "name": "Meesho",
        "domain": "meesho.com",
        "badge_bg": "#F5EAF8",
        "badge_text": "#6B1D7B",
    },
}


def build_store_url(store_id: str, query: str, min_price: Optional[int] = None, max_price: Optional[int] = None) -> str:
    clean_q = (query or "fashion apparel").strip()
    if store_id == "amazon":
        params: dict[str, str] = {"k": clean_q, "i": "apparel"}
        if min_price is not None:
            params["low-price"] = str(min_price)
        if max_price is not None:
            params["high-price"] = str(max_price)
        return f"https://www.amazon.in/s?{urlencode(params)}"

    if store_id == "myntra":
        slug = re.sub(r"[^a-z0-9\s-]", " ", clean_q.lower()).strip()
        slug = re.sub(r"\s+", "-", slug) or "apparel"
        base = f"https://www.myntra.com/{quote(slug)}"
        if min_price is not None or max_price is not None:
            low = min_price if min_price is not None else 0
            high = max_price if max_price is not None else 50000
            return f"{base}?{urlencode({'f': f'Price:{low}.0 TO {high}.0'})}"
        return base

    if store_id == "flipkart":
        params_list: list[tuple[str, str]] = [("q", clean_q)]
        if min_price is not None:
            params_list.append(("p[]", f"facets.price_range.from={min_price}"))
        if max_price is not None:
            params_list.append(("p[]", f"facets.price_range.to={max_price}"))
        return f"https://www.flipkart.com/search?{urlencode(params_list)}"

    if store_id == "ajio":
        params_ajio: dict[str, str] = {"text": clean_q}
        if min_price is not None or max_price is not None:
            low = min_price if min_price is not None else 0
            high = max_price if max_price is not None else 50000
            params_ajio["query"] = f":relevance:pricerange:{low}-{high}"
        return f"https://www.ajio.com/search/?{urlencode(params_ajio)}"

    if store_id == "meesho":
        return f"https://www.meesho.com/search?{urlencode({'q': clean_q})}"

    return f"https://www.google.com/search?{urlencode({'q': f'{clean_q} buy online india'})}"


def classify_store(url: str, source_name: str = "") -> tuple[str, dict[str, Any]]:
    haystack = f"{url} {source_name}".lower()
    for sid, meta in STORE_META.items():
        if sid in haystack:
            return sid, meta
    return "other", {
        "name": source_name or "Online Store",
        "domain": "",
        "badge_bg": "#F1ECE6",
        "badge_text": "#5A4A42",
    }


def build_direct_store_links(
    query: str,
    stores: list[str],
    min_price: Optional[int] = None,
    max_price: Optional[int] = None,
) -> list[ProductResult]:
    selected = [s for s in stores if s in STORE_META] or list(STORE_META.keys())
    price_label = (
        f"₹{min_price or 0} – ₹{max_price}" if max_price else (f"₹{min_price}+" if min_price else "Live pricing on site")
    )
    return [
        ProductResult(
            id=f"direct_{sid}",
            title=f"Search {STORE_META[sid]['name']} for \"{query}\"",
            store=STORE_META[sid]["name"],
            store_id=sid,
            price=price_label,
            url=build_store_url(sid, query, min_price, max_price),
            is_direct_link=True,
            similarity_basis="direct_search",
            badge_bg=STORE_META[sid]["badge_bg"],
            badge_text=STORE_META[sid]["badge_text"],
        )
        for sid in selected
    ]


async def _search_serpapi_shopping(
    query: str,
    settings: Settings,
    min_price: Optional[int],
    max_price: Optional[int],
    region: str,
) -> list[ProductResult]:
    params: dict[str, Any] = {
        "engine": "google_shopping",
        "q": query,
        "gl": region or settings.default_region,
        "hl": "en",
        "api_key": settings.serpapi_key.strip(),
    }
    if min_price is not None:
        params["min_price"] = min_price
    if max_price is not None:
        params["max_price"] = max_price

    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.get("https://serpapi.com/search.json", params=params)
        if res.status_code != 200:
            raise RuntimeError(f"HTTP {res.status_code}")
        data = res.json()
        if data.get("error"):
            raise RuntimeError(data["error"])

    items: list[ProductResult] = []
    for idx, raw in enumerate((data.get("shopping_results") or [])[:20]):
        url = raw.get("product_link") or raw.get("link") or ""
        if not url:
            continue
        sid, meta = classify_store(url, raw.get("source") or "")
        extracted = raw.get("extracted_price")
        items.append(
            ProductResult(
                id=f"serp_shop_{idx}",
                title=raw.get("title") or "Similar Product",
                store=meta["name"],
                store_id=sid,
                price=raw.get("price") or (f"₹{extracted}" if extracted else ""),
                price_value=float(extracted) if isinstance(extracted, (int, float)) else None,
                currency=settings.default_currency,
                url=url,
                thumbnail=raw.get("thumbnail") or "",
                rating=float(raw["rating"]) if isinstance(raw.get("rating"), (int, float)) else None,
                reviews=int(raw["reviews"]) if isinstance(raw.get("reviews"), int) else None,
                badge_bg=meta["badge_bg"],
                badge_text=meta["badge_text"],
            )
        )
    return items


async def _search_serpapi_lens(image_bytes: bytes, settings: Settings, region: str) -> list[ProductResult]:
    if not settings.has_imgbb:
        raise RuntimeError("IMGBB_API_KEY is required for ephemeral image URL upload when using serpapi_lens.")

    b64_img = base64.b64encode(image_bytes).decode("ascii")
    async with httpx.AsyncClient(timeout=25.0) as client:
        up = await client.post(
            "https://api.imgbb.com/1/upload",
            params={"key": settings.imgbb_api_key.strip(), "expiration": "600"},
            data={"image": b64_img},
        )
        if up.status_code != 200:
            raise RuntimeError(f"Temporary image upload failed (HTTP {up.status_code})")
        public_url = ((up.json().get("data")) or {}).get("url")
        if not public_url:
            raise RuntimeError("Temporary upload returned no public URL.")

        lens_res = await client.get(
            "https://serpapi.com/search.json",
            params={
                "engine": "google_lens",
                "url": public_url,
                "country": region or settings.default_region,
                "hl": "en",
                "api_key": settings.serpapi_key.strip(),
            },
        )
        if lens_res.status_code != 200:
            raise RuntimeError(f"SerpApi Lens HTTP {lens_res.status_code}")
        data = lens_res.json()
        if data.get("error"):
            raise RuntimeError(data["error"])

    items: list[ProductResult] = []
    matches = data.get("visual_matches") or []
    total = max(1, len(matches))
    for idx, raw in enumerate(matches[:20]):
        url = raw.get("link") or ""
        if not url:
            continue
        sid, meta = classify_store(url, raw.get("source") or "")
        price_obj = raw.get("price") or {}
        items.append(
            ProductResult(
                id=f"serp_lens_{idx}",
                title=raw.get("title") or "Visual Match",
                store=meta["name"],
                store_id=sid,
                price=price_obj.get("value") or "",
                price_value=float(price_obj["extracted_value"]) if isinstance(price_obj.get("extracted_value"), (int, float)) else None,
                currency=settings.default_currency,
                url=url,
                thumbnail=raw.get("thumbnail") or "",
                similarity_score=round(max(0.50, 0.96 - (idx / total) * 0.40), 2),
                similarity_basis="visual_lens_rank",
                badge_bg=meta["badge_bg"],
                badge_text=meta["badge_text"],
            )
        )
    return items


async def _search_gemini_grounded(
    query: str,
    settings: Settings,
    min_price: Optional[int],
    max_price: Optional[int],
) -> list[ProductResult]:
    budget_note = f"Target price: ₹{min_price or 0} to ₹{max_price}." if max_price else ""
    prompt = f"""Find live online shopping products matching: "{query}". {budget_note}
Prioritize amazon.in, myntra.com, flipkart.com, ajio.com, and meesho.com.
Never invent URLs — return ONLY real URLs from search results as JSON:
{{"products":[{{"title":"Product title","store":"Amazon|Myntra|Flipkart|Ajio|Meesho|Other","price":"₹1,299 or empty","url":"https://..."}}]}}"""

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.gemini_model.strip()}:generateContent"
    async with httpx.AsyncClient(timeout=25.0) as client:
        res = await client.post(
            url,
            params={"key": settings.gemini_api_key.strip()},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "tools": [{"google_search": {}}],
                "generationConfig": {"temperature": 0.2},
            },
        )
        if res.status_code != 200:
            if res.status_code == 429:
                raise RuntimeError("HTTP 429: Free-tier Gemini Search Grounding quota exceeded")
            raise RuntimeError(f"HTTP {res.status_code}: {res.text[:140]}")
        body = res.json()

    items: list[ProductResult] = []
    seen_urls: set[str] = set()
    try:
        parsed = parse_json_from_text(extract_gemini_visible_text(body))
        for idx, p in enumerate(parsed.get("products") or []):
            p_url = str(p.get("url") or "")
            if not p_url.startswith("http") or p_url in seen_urls:
                continue
            seen_urls.add(p_url)
            sid, meta = classify_store(p_url, str(p.get("store") or ""))
            items.append(
                ProductResult(
                    id=f"gem_prod_{idx}",
                    title=str(p.get("title") or "Matched Item"),
                    store=meta["name"],
                    store_id=sid,
                    price=str(p.get("price") or ""),
                    url=p_url,
                    badge_bg=meta["badge_bg"],
                    badge_text=meta["badge_text"],
                )
            )
    except Exception:
        pass

    chunks = (((body.get("candidates") or [{}])[0].get("groundingMetadata") or {}).get("groundingChunks")) or []
    for idx, ch in enumerate(chunks):
        web = ch.get("web") or {}
        w_url = web.get("uri") or ""
        if not w_url.startswith("http") or w_url in seen_urls:
            continue
        seen_urls.add(w_url)
        sid, meta = classify_store(w_url, web.get("title") or "")
        items.append(
            ProductResult(
                id=f"gem_chunk_{idx}",
                title=web.get("title") or "Shopping Match",
                store=meta["name"],
                store_id=sid,
                url=w_url,
                badge_bg=meta["badge_bg"],
                badge_text=meta["badge_text"],
            )
        )
    return items[:16]


async def search_similar_products(
    query: str,
    settings: Settings,
    attributes: Optional[GarmentAttributes] = None,
    image_bytes: Optional[bytes] = None,
    search_provider: Optional[str] = None,
    stores: Optional[list[str]] = None,
    min_price: Optional[int] = None,
    max_price: Optional[int] = None,
    region: str = "in",
) -> SearchResponse:
    selected_stores = stores or list(STORE_META.keys())
    direct_links = build_direct_store_links(query, selected_stores, min_price, max_price)
    pref = search_provider or settings.default_search_provider or "auto"

    if pref == "auto":
        if settings.has_serpapi:
            chosen = "serpapi_shopping"
        elif settings.has_gemini:
            chosen = "gemini_grounded"
        else:
            chosen = "smart_links"
    else:
        chosen = pref

    live_products: list[ProductResult] = []
    notice: Optional[str] = None
    transfer_notice = ""
    label = "Direct Store Links (Zero Key)"

    if chosen == "serpapi_shopping":
        if not settings.has_serpapi:
            notice = "SERPAPI_KEY not set in backend/.env. Showing direct links for Amazon, Myntra, Flipkart, Ajio, and Meesho."
        else:
            try:
                live_products = await _search_serpapi_shopping(query, settings, min_price, max_price, region)
                label = "SerpApi Google Shopping (Live)"
                transfer_notice = "Search query (text only) sent to SerpApi Google Shopping."
            except Exception as exc:
                notice = f"SerpApi Shopping unavailable ({exc}). Showing direct store links."

    elif chosen == "serpapi_lens":
        if not settings.has_serpapi or image_bytes is None:
            notice = "SERPAPI_KEY (and cropped image) required for SerpApi Lens. Showing direct store links."
        else:
            try:
                live_products = await _search_serpapi_lens(image_bytes, settings, region)
                label = "SerpApi Google Lens (Visual Match)"
                transfer_notice = (
                    "Cropped image was temporarily uploaded to ImgBB (10-minute auto-expiry) "
                    "and queried via SerpApi Google Lens."
                )
            except Exception as exc:
                notice = f"SerpApi Lens unavailable ({exc}). Showing direct store links."

    elif chosen == "gemini_grounded":
        if not settings.has_gemini:
            notice = "GEMINI_API_KEY not set in backend/.env. Showing direct store links."
        else:
            try:
                live_products = await _search_gemini_grounded(query, settings, min_price, max_price)
                label = "Gemini + Google Search Grounding"
                transfer_notice = "Search query (text only) sent to Gemini Google Search Grounding."
            except Exception as exc:
                msg = str(exc)
                if "429" in msg or "quota" in msg.lower():
                    notice = (
                        "Gemini Google Search Grounding hit your free-tier quota limit (HTTP 429). "
                        "Your AI vision key still works for outfit detection — use the direct links for "
                        "Amazon, Myntra, Flipkart, Ajio & Meesho below, enable billing in Google AI Studio "
                        "for Search Grounding, or add SERPAPI_KEY for live price cards."
                    )
                    label = "Direct Store Links (Search quota reached)"
                else:
                    notice = f"Gemini live search unavailable ({msg}). Showing direct store links."

    else:
        notice = (
            "No live shopping API key configured. Direct store links below open real results on "
            "Amazon, Myntra, Flipkart, Ajio, and Meesho. Add GEMINI_API_KEY or SERPAPI_KEY in backend/.env for in-popup live product cards."
        )

    ranked = rank_products(live_products, attributes)
    return SearchResponse(
        provider=chosen,
        provider_label=label,
        query=query,
        products=ranked,
        store_links=direct_links,
        notice=notice,
        external_transfer_notice=transfer_notice,
    )
