"""AI Clothing Recognition Service.

Providers (official-first):
  1. Official Gemini Multimodal Vision API (primary — detects gender, category, color, pattern, fabric, design, style, neck, sleeve, price range)
  2. Official Google Cloud Vision API (optional — OBJECT_LOCALIZATION + LABEL_DETECTION + IMAGE_PROPERTIES + WEB_DETECTION)
  3. Local Pillow Color & Clue Estimator (zero API key fallback — never assumes women/dress)
"""

import base64
import json
import re
from typing import Any, Optional
import httpx

from ..config import Settings
from ..schemas import ColorSwatch, GarmentAttributes
from .image_processor import extract_dominant_colors_local, rgb_to_fashion_color, rgb_to_hex

GEMINI_MODEL_CANDIDATES = [
    "gemini-3.5-flash",
    "gemini-2.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-2.0-flash",
]


def _clean(val: Any) -> str:
    if not isinstance(val, str):
        return ""
    text = val.strip()
    if text.lower() in {"unknown", "n/a", "none", "null", "not visible", "auto", "any"}:
        return ""
    return text


def normalize_gender(raw: Any) -> str:
    val = str(raw or "").strip().lower()
    if val in {"men", "man", "male", "mens", "men's", "menswear"}:
        return "men"
    if val in {"women", "woman", "female", "womens", "women's", "womenswear", "ladies"}:
        return "women"
    if val in {"unisex", "gender-neutral", "neutral"}:
        return "unisex"
    if val in {"kids", "kid", "boy", "boys", "girl", "girls", "children"}:
        return "kids"
    return "auto"


def parse_json_from_text(text: str) -> dict[str, Any]:
    trimmed = (text or "").strip()
    try:
        return json.loads(trimmed)
    except json.JSONDecodeError:
        fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.IGNORECASE)
        if fenced:
            return json.loads(fenced.group(1).strip())
        start = trimmed.find("{")
        end = trimmed.rfind("}")
        if start != -1 and end > start:
            return json.loads(trimmed[start : end + 1])
        raise ValueError("Model response did not contain valid JSON.")


def extract_gemini_visible_text(payload: dict[str, Any]) -> str:
    """Ignore Gemini 2.5/3.x thinking parts (`thought: true`) so JSON parsing succeeds cleanly."""
    parts = (((payload.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
    visible = [p["text"] for p in parts if isinstance(p, dict) and not p.get("thought") and isinstance(p.get("text"), str)]
    if visible:
        return "\n".join(visible).strip()
    return "\n".join(str(p.get("text", "")) for p in parts if isinstance(p, dict)).strip()


def infer_clues_from_text(raw_text: str) -> dict[str, str]:
    text = f" {(raw_text or '').lower()} "
    has_men = bool(re.search(r"\b(men|mens|men's|menswear|male|man|gents|groom)\b", text)) and not bool(
        re.search(r"\b(women|womens|women's|womenswear)\b", text)
    )
    has_women = bool(re.search(r"\b(women|womens|women's|womenswear|female|woman|ladies|bridal)\b", text))
    has_kids = bool(re.search(r"\b(kids|children|boyswear|girlswear|toddler)\b", text))
    has_unisex = bool(re.search(r"\bunisex\b", text))

    gender = "unisex" if has_unisex else ("kids" if has_kids else ("men" if has_men and not has_women else ("women" if has_women and not has_men else "auto")))

    category_pairs = [
        ("oversized t-shirt", "Oversized T-Shirt"),
        ("polo t-shirt", "Polo T-Shirt"),
        ("polo shirt", "Polo T-Shirt"),
        ("t-shirt", "T-Shirt"),
        ("tshirt", "T-Shirt"),
        (" tee ", "T-Shirt"),
        ("sweatshirt", "Sweatshirt"),
        ("hoodie", "Hoodie"),
        ("denim jacket", "Denim Jacket"),
        ("jacket", "Jacket"),
        ("blazer", "Blazer"),
        ("formal shirt", "Formal Shirt"),
        ("casual shirt", "Casual Shirt"),
        ("shirt", "Shirt"),
        ("kurta set", "Kurta Set"),
        ("kurti", "Kurti"),
        ("kurta", "Kurta"),
        ("saree", "Saree"),
        ("sari", "Saree"),
        ("lehenga", "Lehenga"),
        ("anarkali", "Anarkali"),
        ("cargo pants", "Cargo Pants"),
        ("chinos", "Chinos"),
        ("joggers", "Joggers"),
        ("trousers", "Trousers"),
        ("jeans", "Jeans"),
        ("shorts", "Shorts"),
        ("maxi dress", "Maxi Dress"),
        ("midi dress", "Midi Dress"),
        ("mini dress", "Mini Dress"),
        ("dress", "Dress"),
        ("jumpsuit", "Jumpsuit"),
        ("top", "Top"),
    ]
    category = next((label for needle, label in category_pairs if needle in text), "")

    pattern_pairs = [
        ("graphic print", "Graphic Print"),
        ("graphic", "Graphic Print"),
        ("typography", "Typography"),
        ("colorblock", "Colorblock"),
        ("striped", "Striped"),
        ("checkered", "Checkered"),
        ("checked", "Checkered"),
        ("plaid", "Checkered"),
        ("floral", "Floral"),
        ("polka", "Polka Dot"),
        ("embroidered", "Embroidered"),
        ("printed", "Printed"),
    ]
    pattern = next((label for needle, label in pattern_pairs if needle in text), "")

    fabric_pairs = [
        ("cotton", "Cotton"),
        ("linen", "Linen"),
        ("denim", "Denim"),
        ("silk", "Silk"),
        ("satin", "Satin"),
        ("chiffon", "Chiffon"),
        ("georgette", "Georgette"),
        ("fleece", "Fleece"),
        ("polyester", "Polyester"),
        ("velvet", "Velvet"),
        ("knit", "Knit"),
    ]
    fabric = next((label for needle, label in fabric_pairs if needle in text), "")

    return {"gender": gender, "category": category, "pattern": pattern, "fabric": fabric}


def build_search_query(attrs: GarmentAttributes, gender_override: Optional[str] = None) -> str:
    parts: list[str] = []
    override = normalize_gender(gender_override)
    resolved_gender = override if override != "auto" else normalize_gender(attrs.gender)
    if resolved_gender in {"men", "women", "kids", "unisex"}:
        parts.append(resolved_gender)

    for value in (
        attrs.primary_color,
        "" if attrs.pattern.lower() == "solid" else attrs.pattern,
        attrs.fabric,
        attrs.fit,
        attrs.neck_design,
        attrs.sleeve_type,
    ):
        cleaned = _clean(value)
        if cleaned and cleaned.lower() not in (attrs.category or "").lower():
            parts.append(cleaned)

    cat = _clean(attrs.category)
    parts.append(cat if cat and cat.lower() != "outfit" else "apparel")

    seen: set[str] = set()
    unique: list[str] = []
    for token in " ".join(parts).split():
        low = token.lower()
        if low in seen:
            continue
        seen.add(low)
        unique.append(token)
    return " ".join(unique)


async def _discover_gemini_flash_models(api_key: str) -> list[str]:
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            res = await client.get(
                "https://generativelanguage.googleapis.com/v1beta/models",
                params={"key": api_key},
            )
            if res.status_code != 200:
                return []
            models = res.json().get("models") or []
            return [
                m["name"].removeprefix("models/")
                for m in models
                if "generateContent" in (m.get("supportedGenerationMethods") or [])
                and "flash" in (m.get("name") or "").lower()
                and not re.search(r"image-generation|tts|audio|live|embedding", m.get("name", ""), re.I)
            ]
    except Exception:
        return []


async def _analyze_with_gemini(
    image_bytes: bytes,
    mime_type: str,
    settings: Settings,
    page_title: str,
    gender_override: Optional[str],
) -> GarmentAttributes:
    api_key = settings.gemini_api_key.strip()
    b64_data = base64.b64encode(image_bytes).decode("ascii")
    candidates = [settings.gemini_model.strip(), *[m for m in GEMINI_MODEL_CANDIDATES if m != settings.gemini_model.strip()]]
    page_hint = f"\nPage context clue (optional): {page_title[:140]}" if page_title else ""

    prompt = f"""You are a senior fashion AI stylist covering menswear, womenswear, unisex streetwear, Indian ethnic wear (saree, kurti, kurta, lehenga), outerwear, tops, shirts, t-shirts, bottoms, and dresses.
Carefully inspect the main clothing item in this image and IGNORE background walls and skin tone.
Distinguish accurately:
- Shirt (structured collar + full button placket) vs T-Shirt (soft crew/V-neck, no buttons) vs Polo T-Shirt (collar + 2-3 buttons) vs Kurti vs Saree vs Hoodie vs Jacket vs Jeans vs Dress.
Do NOT assume women's wear or dress.{page_hint}
Return STRICT JSON:
{{
  "gender": "men" | "women" | "unisex" | "kids" | "auto",
  "category": "exact garment type e.g. T-Shirt, Casual Shirt, Formal Shirt, Polo T-Shirt, Saree, Kurti, Kurta Set, Jeans, Hoodie, Midi Dress",
  "primary_color": "exact garment fabric color name",
  "secondary_color": "secondary/accent color or empty string",
  "color_hex": "#RRGGBB",
  "pattern": "e.g. Solid, Graphic Print, Floral, Striped, Checkered, Embroidered, Printed",
  "fabric": "best visual estimate e.g. Cotton, Linen, Silk, Georgette, Chiffon, Denim, Satin, Fleece",
  "design": "key visual design details e.g. button-down front, zari border, chest pocket, side slit, pleated",
  "style": "e.g. Casual, Streetwear, Formal, Ethnic, Festive, Minimalist, Party",
  "neck_design": "e.g. Crew Neck, V-Neck, Spread Collar, Mandarin Collar, Polo Collar, Round Neck, Sweetheart",
  "sleeve_type": "e.g. Half Sleeve, Short Sleeve, Full Sleeve, Drop Shoulder, Sleeveless, 3/4 Sleeve",
  "fit": "e.g. Regular Fit, Slim Fit, Oversized, Relaxed Fit, A-Line, Bodycon",
  "price_category": "Budget (Under ₹800) | Mid-Range (₹800–₹2,500) | Premium (₹2,500–₹6,000) | Luxury (₹6,000+)",
  "style_tags": ["3 to 5 short tags"],
  "summary": "One crisp neutral sentence describing the clothing item.",
  "search_query": "8-12 keyword query ideal for Amazon.in, Myntra, Flipkart, Ajio, and Meesho",
  "confidence": 0.9
}}"""

    async with httpx.AsyncClient(timeout=28.0) as client:
        data: Optional[dict[str, Any]] = None
        used_model = candidates[0]
        last_err = "Gemini request failed."

        async def try_list(model_list: list[str]) -> bool:
            nonlocal data, used_model, last_err
            for model in model_list:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                for use_json_mime in (True, False):
                    gen_cfg: dict[str, Any] = {"temperature": 0.15}
                    if use_json_mime:
                        gen_cfg["responseMimeType"] = "application/json"
                    res = await client.post(
                        url,
                        params={"key": api_key},
                        json={
                            "contents": [
                                {
                                    "parts": [
                                        {"text": prompt},
                                        {"inline_data": {"mime_type": mime_type, "data": b64_data}},
                                    ]
                                }
                            ],
                            "generationConfig": gen_cfg,
                        },
                    )
                    if res.status_code == 200:
                        data = res.json()
                        used_model = model
                        return True
                    last_err = f"HTTP {res.status_code}: {res.text[:160]}"
                    if res.status_code in {401, 403}:
                        raise RuntimeError(last_err)
                    if res.status_code == 400 and use_json_mime and "mime" in res.text.lower():
                        continue
                    break
            return False

        ok = await try_list(candidates)
        if not ok:
            discovered = [m for m in await _discover_gemini_flash_models(api_key) if m not in candidates]
            if discovered:
                await try_list(discovered)

        if not data:
            raise RuntimeError(last_err)

    parsed = parse_json_from_text(extract_gemini_visible_text(data))
    color_hex = parsed.get("color_hex") if re.match(r"^#[0-9a-f]{6}$", str(parsed.get("color_hex") or ""), re.I) else "#6B5B53"
    primary_color = _clean(parsed.get("primary_color")) or "Unknown"

    attrs = GarmentAttributes(
        provider="gemini",
        provider_label=f"Gemini Vision ({used_model})",
        is_ai=True,
        gender=normalize_gender(gender_override) if normalize_gender(gender_override) != "auto" else normalize_gender(parsed.get("gender")),
        category=_clean(parsed.get("category")) or "Outfit",
        primary_color=primary_color,
        secondary_color=_clean(parsed.get("secondary_color")),
        color_hex=color_hex,
        dominant_colors=[ColorSwatch(name=primary_color, hex=color_hex, percent=100)] if primary_color != "Unknown" else [],
        pattern=_clean(parsed.get("pattern")) or "Solid",
        fabric=_clean(parsed.get("fabric")) or "Unknown",
        design=_clean(parsed.get("design")) or "Unknown",
        style=_clean(parsed.get("style")) or "Unknown",
        neck_design=_clean(parsed.get("neck_design")) or "Unknown",
        sleeve_type=_clean(parsed.get("sleeve_type")) or "Unknown",
        fit=_clean(parsed.get("fit")) or "Unknown",
        price_category=_clean(parsed.get("price_category")) or "Mid-Range (₹800–₹2,500)",
        style_tags=[str(t).strip() for t in (parsed.get("style_tags") or []) if str(t).strip()][:6],
        summary=str(parsed.get("summary") or "").strip(),
        search_query=str(parsed.get("search_query") or "").strip(),
        confidence=float(parsed.get("confidence") or 0.88),
        external_transfer_notice="Cropped image was sent in memory to Google Gemini Vision API for attribute extraction (not stored).",
    )
    if not attrs.search_query:
        attrs.search_query = build_search_query(attrs, gender_override)
    return attrs


async def _analyze_with_cloud_vision(
    image_bytes: bytes,
    settings: Settings,
    page_title: str,
    gender_override: Optional[str],
) -> GarmentAttributes:
    api_key = settings.google_cloud_vision_api_key.strip()
    b64_data = base64.b64encode(image_bytes).decode("ascii")

    async with httpx.AsyncClient(timeout=20.0) as client:
        res = await client.post(
            "https://vision.googleapis.com/v1/images:annotate",
            params={"key": api_key},
            json={
                "requests": [
                    {
                        "image": {"content": b64_data},
                        "features": [
                            {"type": "OBJECT_LOCALIZATION", "maxResults": 10},
                            {"type": "LABEL_DETECTION", "maxResults": 15},
                            {"type": "IMAGE_PROPERTIES", "maxResults": 5},
                            {"type": "WEB_DETECTION", "maxResults": 10},
                        ],
                    }
                ]
            },
        )
        if res.status_code != 200:
            raise RuntimeError(f"HTTP {res.status_code}: {res.text[:160]}")
        body = (res.json().get("responses") or [{}])[0]
        if body.get("error"):
            raise RuntimeError(body["error"].get("message", "Cloud Vision error"))

    labels = [x.get("description", "") for x in body.get("labelAnnotations") or []]
    objects = [x.get("name", "") for x in body.get("localizedObjectAnnotations") or []]
    entities = [x.get("description", "") for x in ((body.get("webDetection") or {}).get("webEntities") or []) if x.get("description")]
    clues = infer_clues_from_text(" ".join([*objects, *labels, *entities, page_title]))

    dom_raw = ((body.get("imagePropertiesAnnotation") or {}).get("dominantColors") or {}).get("colors") or []
    swatches: list[ColorSwatch] = []
    for entry in dom_raw[:4]:
        c = entry.get("color") or {}
        r, g, b = c.get("red", 0), c.get("green", 0), c.get("blue", 0)
        swatches.append(
            ColorSwatch(
                name=rgb_to_fashion_color(r, g, b),
                hex=rgb_to_hex(r, g, b),
                percent=round(float(entry.get("pixelFraction", 0)) * 100),
            )
        )
    primary = swatches[0] if swatches else ColorSwatch(name="Unknown", hex="#6B5B53", percent=100)
    resolved_gender = normalize_gender(gender_override) if normalize_gender(gender_override) != "auto" else clues["gender"]

    attrs = GarmentAttributes(
        provider="cloud_vision",
        provider_label="Google Cloud Vision API",
        is_ai=True,
        gender=resolved_gender,
        category=clues["category"] or "Outfit",
        primary_color=primary.name,
        secondary_color=swatches[1].name if len(swatches) > 1 else "",
        color_hex=primary.hex,
        dominant_colors=swatches,
        pattern=clues["pattern"] or "Solid",
        fabric=clues["fabric"] or "Unknown",
        style_tags=entities[:5],
        summary=f"Detected {primary.name.lower()} {(clues['category'] or 'outfit').lower()} via Google Cloud Vision.",
        confidence=0.78,
        external_transfer_notice="Cropped image was sent in memory to Google Cloud Vision API (not stored).",
    )
    attrs.search_query = build_search_query(attrs, gender_override)
    return attrs


def _analyze_local(
    image_bytes: bytes,
    page_title: str,
    gender_override: Optional[str],
    warning: Optional[str] = None,
) -> GarmentAttributes:
    swatches, pattern_hint = extract_dominant_colors_local(image_bytes)
    clues = infer_clues_from_text(page_title)
    primary = swatches[0]
    secondary = next((s.name for s in swatches[1:] if s.name != primary.name and (s.percent or 0) >= 15), "")
    resolved_gender = normalize_gender(gender_override) if normalize_gender(gender_override) != "auto" else clues["gender"]

    attrs = GarmentAttributes(
        provider="local",
        provider_label="Local Color Analyzer (No AI Key)",
        is_ai=False,
        gender=resolved_gender,
        category=clues["category"] or "Outfit",
        primary_color=primary.name,
        secondary_color=secondary,
        color_hex=primary.hex,
        dominant_colors=swatches,
        pattern=clues["pattern"] or ("Printed" if pattern_hint == "Printed" else "Solid"),
        fabric=clues["fabric"] or "Unknown",
        design="Unknown",
        style="Casual",
        price_category="Set budget filter",
        style_tags=[f"{pattern_hint} texture"],
        summary=(
            f"Local mode extracted dominant color {primary.name} ({pattern_hint.lower()} texture) "
            "without leaving your machine. Set GEMINI_API_KEY in backend/.env for automatic Shirt/T-Shirt/Saree/Dress & gender recognition."
        ),
        confidence=0.55 if clues["category"] else 0.35,
        warning=warning,
        external_transfer_notice="Image processed locally in backend memory only — nothing left your computer.",
    )
    attrs.search_query = build_search_query(attrs, gender_override)
    return attrs


async def analyze_clothing(
    image_bytes: bytes,
    mime_type: str,
    settings: Settings,
    page_title: str = "",
    vision_provider: Optional[str] = None,
    gender_override: Optional[str] = None,
) -> GarmentAttributes:
    """Resolve and run the best available vision recognition provider."""
    pref = vision_provider or settings.default_vision_provider or "auto"

    if pref == "local":
        return _analyze_local(image_bytes, page_title, gender_override)

    if pref == "gemini" or (pref == "auto" and settings.has_gemini):
        if settings.has_gemini:
            try:
                return await _analyze_with_gemini(image_bytes, mime_type, settings, page_title, gender_override)
            except Exception as exc:
                return _analyze_local(
                    image_bytes,
                    page_title,
                    gender_override,
                    warning=f"Gemini Vision unavailable ({exc}). Using local color estimate.",
                )
        if pref == "gemini":
            return _analyze_local(
                image_bytes,
                page_title,
                gender_override,
                warning="GEMINI_API_KEY is not configured in backend/.env. Using local color estimate.",
            )

    if pref == "cloud_vision" or (pref == "auto" and settings.has_cloud_vision):
        if settings.has_cloud_vision:
            try:
                return await _analyze_with_cloud_vision(image_bytes, settings, page_title, gender_override)
            except Exception as exc:
                return _analyze_local(
                    image_bytes,
                    page_title,
                    gender_override,
                    warning=f"Google Cloud Vision unavailable ({exc}). Using local color estimate.",
                )
        if pref == "cloud_vision":
            return _analyze_local(
                image_bytes,
                page_title,
                gender_override,
                warning="GOOGLE_CLOUD_VISION_API_KEY is not configured in backend/.env.",
            )

    return _analyze_local(image_bytes, page_title, gender_override)
