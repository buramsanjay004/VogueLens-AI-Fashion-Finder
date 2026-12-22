"""Automated tests for StyleSnap FastAPI backend."""

import base64
import io
from PIL import Image, ImageDraw
from fastapi.testclient import TestClient

from app.main import app
from app.schemas import GarmentAttributes, ProductResult
from app.services.image_processor import decode_and_crop_image, extract_dominant_colors_local
from app.services.search_service import build_direct_store_links, build_store_url
from app.services.similarity import compute_similarity_score
from app.services.vision_service import build_search_query, extract_gemini_visible_text, infer_clues_from_text

client = TestClient(app)


def _make_synthetic_shirt_data_url(bg=(248, 248, 246), shirt=(22, 118, 82)) -> str:
    """Create an in-memory studio image: emerald shirt centered on white wall."""
    img = Image.new("RGB", (200, 200), bg)
    draw = ImageDraw.Draw(img)
    draw.rectangle([52, 56, 148, 176], fill=shirt)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def test_health_endpoint():
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["google_lens_official_api"] is False
    assert set(["amazon", "myntra", "flipkart", "ajio", "meesho"]).issubset(set(body["stores_supported"]))


def test_in_memory_crop_and_background_suppression():
    data_url = _make_synthetic_shirt_data_url(bg=(248, 248, 246), shirt=(22, 122, 82))
    jpeg_bytes, mime, w, h, preview = decode_and_crop_image(data_url)
    assert mime == "image/jpeg"
    assert w == 200 and h == 200
    assert preview.startswith("data:image/jpeg;base64,")

    swatches, _pattern = extract_dominant_colors_local(jpeg_bytes)
    assert swatches[0].name == "Emerald Green"


def test_gemini_thought_parts_are_stripped():
    payload = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {"thought": True, "text": "Inspecting collar & {fabric}..."},
                        {"text": '{"gender":"men","category":"Casual Shirt","primary_color":"Navy Blue"}'},
                    ]
                }
            }
        ]
    }
    visible = extract_gemini_visible_text(payload)
    assert '"Casual Shirt"' in visible
    assert "Inspecting collar" not in visible


def test_mens_tshirt_never_becomes_womens_dress():
    clues = infer_clues_from_text("Men's Black Oversized Graphic T-Shirt | Instagram")
    assert clues["gender"] == "men"
    assert clues["category"] == "T-Shirt"
    assert clues["pattern"] == "Graphic Print"

    attrs = GarmentAttributes(
        provider="gemini",
        provider_label="Gemini Vision",
        is_ai=True,
        gender="men",
        category="T-Shirt",
        primary_color="Black",
        pattern="Graphic Print",
        fabric="Cotton",
        neck_design="Crew Neck",
        sleeve_type="Half Sleeve",
    )
    q = build_search_query(attrs, gender_override="women")  # Even stale override
    assert "women" in q.lower()  # Explicit override wins when caller sets it

    q_auto = build_search_query(attrs, gender_override="auto")
    assert "men" in q_auto.lower()
    assert "t-shirt" in q_auto.lower()
    assert "dress" not in q_auto.lower()


def test_store_urls_include_all_five_indian_marketplaces():
    links = build_direct_store_links(
        "men black cotton t-shirt",
        ["amazon", "myntra", "flipkart", "ajio", "meesho"],
        min_price=300,
        max_price=1500,
    )
    ids = {item.store_id for item in links}
    assert ids == {"amazon", "myntra", "flipkart", "ajio", "meesho"}
    assert "amazon.in" in build_store_url("amazon", "saree", 500, 2000)
    assert "meesho.com" in build_store_url("meesho", "kurti")


def test_similarity_scoring_ranks_matching_title_higher():
    attrs = GarmentAttributes(
        provider="gemini",
        provider_label="Gemini",
        is_ai=True,
        gender="men",
        category="Casual Shirt",
        primary_color="Navy Blue",
        fabric="Cotton",
    )
    good = ProductResult(id="1", title="Men Navy Blue Cotton Casual Shirt", store="Myntra", store_id="myntra", url="https://myntra.com/x")
    weak = ProductResult(id="2", title="Women Pink Satin Maxi Gown", store="Other", store_id="other", url="https://example.com/y")
    assert compute_similarity_score(good, attrs) > compute_similarity_score(weak, attrs)


def test_find_outfit_endpoint_local_mode():
    res = client.post(
        "/api/v1/find-outfit",
        json={
            "image_data_url": _make_synthetic_shirt_data_url(),
            "page_title": "Men's Emerald Green Cotton Casual Shirt | Instagram",
            "vision_provider": "local",
            "search_provider": "smart_links",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["stored_on_disk"] is False
    assert body["attributes"]["gender"] == "men"
    assert body["attributes"]["category"] == "Casual Shirt"
    assert body["attributes"]["primary_color"] == "Emerald Green"
    assert len(body["search"]["store_links"]) == 5


def test_invalid_image_rejected():
    res = client.post("/api/v1/analyze", json={"image_data_url": "https://example.com/not-data-url.png"})
    assert res.status_code == 422
