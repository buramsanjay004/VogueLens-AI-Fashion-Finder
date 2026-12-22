"""Pydantic request and response schemas for StyleSnap API."""

from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


class CropRect(BaseModel):
    """Normalized crop box in [0.0, 1.0] coordinates."""

    x: float = Field(0.0, ge=0.0, le=1.0)
    y: float = Field(0.0, ge=0.0, le=1.0)
    w: float = Field(1.0, gt=0.0, le=1.0)
    h: float = Field(1.0, gt=0.0, le=1.0)


class ColorSwatch(BaseModel):
    name: str
    hex: str
    percent: Optional[int] = None


class GarmentAttributes(BaseModel):
    provider: str
    provider_label: str
    is_ai: bool = False
    gender: Literal["auto", "men", "women", "unisex", "kids"] = "auto"
    category: str = "Outfit"
    primary_color: str = "Unknown"
    secondary_color: str = ""
    color_hex: str = "#6B5B53"
    dominant_colors: list[ColorSwatch] = Field(default_factory=list)
    pattern: str = "Unknown"
    fabric: str = "Unknown"
    design: str = "Unknown"
    style: str = "Unknown"
    neck_design: str = "Unknown"
    sleeve_type: str = "Unknown"
    fit: str = "Unknown"
    price_category: str = "Unknown"
    style_tags: list[str] = Field(default_factory=list)
    summary: str = ""
    search_query: str = ""
    confidence: float = Field(0.5, ge=0.0, le=1.0)
    warning: Optional[str] = None
    external_transfer_notice: str = ""


class AnalyzeRequest(BaseModel):
    image_data_url: str = Field(..., min_length=32, description="Base64 data URL (PNG/JPEG/WebP)")
    crop: Optional[CropRect] = None
    page_title: str = Field("", max_length=250)
    page_url: str = Field("", max_length=500)
    vision_provider: Optional[Literal["auto", "gemini", "cloud_vision", "local"]] = None
    gender_override: Optional[Literal["auto", "men", "women", "unisex", "kids"]] = None

    @field_validator("image_data_url")
    @classmethod
    def must_be_image_data_url(cls, v: str) -> str:
        if not v.startswith("data:image/"):
            raise ValueError("image_data_url must be a valid data:image/* base64 URL.")
        return v


class ProductResult(BaseModel):
    id: str
    title: str
    store: str
    store_id: str
    price: str = ""
    price_value: Optional[float] = None
    currency: str = "INR"
    url: str
    thumbnail: str = ""
    rating: Optional[float] = None
    reviews: Optional[int] = None
    similarity_score: Optional[float] = Field(
        None, ge=0.0, le=1.0, description="Normalized 0-1 match score when available"
    )
    similarity_basis: str = "attribute_match"
    is_direct_link: bool = False
    badge_bg: str = "#F5EFE7"
    badge_text: str = "#3E342E"


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=240)
    attributes: Optional[GarmentAttributes] = None
    image_data_url: Optional[str] = None
    crop: Optional[CropRect] = None
    search_provider: Optional[
        Literal["auto", "serpapi_shopping", "serpapi_lens", "gemini_grounded", "smart_links"]
    ] = None
    stores: list[str] = Field(
        default_factory=lambda: ["amazon", "myntra", "flipkart", "ajio", "meesho"]
    )
    min_price: Optional[int] = Field(None, ge=0)
    max_price: Optional[int] = Field(None, ge=0)
    region: str = "in"


class SearchResponse(BaseModel):
    provider: str
    provider_label: str
    query: str
    products: list[ProductResult] = Field(default_factory=list)
    store_links: list[ProductResult] = Field(default_factory=list)
    notice: Optional[str] = None
    external_transfer_notice: str = ""


class FindOutfitRequest(BaseModel):
    """Combined one-click endpoint: crop in memory -> identify -> visual search."""

    image_data_url: str = Field(..., min_length=32)
    crop: Optional[CropRect] = None
    page_title: str = Field("", max_length=250)
    page_url: str = Field("", max_length=500)
    vision_provider: Optional[Literal["auto", "gemini", "cloud_vision", "local"]] = None
    search_provider: Optional[
        Literal["auto", "serpapi_shopping", "serpapi_lens", "gemini_grounded", "smart_links"]
    ] = None
    gender_override: Optional[Literal["auto", "men", "women", "unisex", "kids"]] = None
    stores: list[str] = Field(
        default_factory=lambda: ["amazon", "myntra", "flipkart", "ajio", "meesho"]
    )
    min_price: Optional[int] = Field(None, ge=0)
    max_price: Optional[int] = Field(None, ge=0)
    region: str = "in"

    @field_validator("image_data_url")
    @classmethod
    def must_be_image_data_url(cls, v: str) -> str:
        if not v.startswith("data:image/"):
            raise ValueError("image_data_url must be a valid data:image/* base64 URL.")
        return v


class FindOutfitResponse(BaseModel):
    preview_data_url: str
    image_width: int
    image_height: int
    attributes: GarmentAttributes
    search: SearchResponse
    processing_ms: int
    stored_on_disk: bool = False


class HealthResponse(BaseModel):
    status: str = "ok"
    service: str = "StyleSnap API"
    version: str = "1.0.0"
    vision_providers: dict[str, bool]
    search_providers: dict[str, bool]
    google_lens_official_api: bool = False
    google_lens_note: str = (
        "Google Lens does not offer an official public third-party API. "
        "StyleSnap uses Gemini Vision, optional Google Cloud Vision, SerpApi Shopping/Lens, "
        "and direct store links for Amazon, Myntra, Flipkart, Ajio, and Meesho."
    )
    database_enabled: bool = False
    stores_supported: list[str]


class HistoryEntryCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    query: str = Field(..., min_length=1, max_length=240)
    gender: str = "auto"
    category: str = "Outfit"
    primary_color: str = "Unknown"
    source_site: str = ""
    top_product_url: str = ""


class HistoryEntryOut(HistoryEntryCreate):
    id: int
    created_at: str
