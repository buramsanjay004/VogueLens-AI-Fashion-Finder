"""Core StyleSnap REST endpoints: /analyze, /search, /find-outfit."""

import time
from fastapi import APIRouter, Depends, HTTPException

from ..config import Settings, get_settings
from ..schemas import (
    AnalyzeRequest,
    FindOutfitRequest,
    FindOutfitResponse,
    GarmentAttributes,
    SearchRequest,
    SearchResponse,
)
from ..services.image_processor import decode_and_crop_image
from ..services.search_service import search_similar_products
from ..services.vision_service import analyze_clothing

router = APIRouter(prefix="/api/v1", tags=["Fashion Finder"])


@router.post("/analyze", response_model=GarmentAttributes)
async def analyze_endpoint(
    payload: AnalyzeRequest,
    settings: Settings = Depends(get_settings),
) -> GarmentAttributes:
    try:
        jpeg_bytes, mime_type, _w, _h, _preview = decode_and_crop_image(
            payload.image_data_url,
            crop=payload.crop,
            max_bytes=settings.max_image_bytes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return await analyze_clothing(
        image_bytes=jpeg_bytes,
        mime_type=mime_type,
        settings=settings,
        page_title=payload.page_title,
        vision_provider=payload.vision_provider,
        gender_override=payload.gender_override,
    )


@router.post("/search", response_model=SearchResponse)
async def search_endpoint(
    payload: SearchRequest,
    settings: Settings = Depends(get_settings),
) -> SearchResponse:
    jpeg_bytes = None
    if payload.image_data_url and (payload.search_provider == "serpapi_lens" or settings.default_search_provider == "serpapi_lens"):
        try:
            jpeg_bytes, _mime, _w, _h, _preview = decode_and_crop_image(
                payload.image_data_url,
                crop=payload.crop,
                max_bytes=settings.max_image_bytes,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    return await search_similar_products(
        query=payload.query,
        settings=settings,
        attributes=payload.attributes,
        image_bytes=jpeg_bytes,
        search_provider=payload.search_provider,
        stores=payload.stores,
        min_price=payload.min_price,
        max_price=payload.max_price,
        region=payload.region,
    )


@router.post("/find-outfit", response_model=FindOutfitResponse)
async def find_outfit_endpoint(
    payload: FindOutfitRequest,
    settings: Settings = Depends(get_settings),
) -> FindOutfitResponse:
    """One-click pipeline: decode & crop in memory -> AI clothing recognition -> product search."""
    start = time.perf_counter()
    try:
        jpeg_bytes, mime_type, out_w, out_h, preview_url = decode_and_crop_image(
            payload.image_data_url,
            crop=payload.crop,
            max_bytes=settings.max_image_bytes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    attributes = await analyze_clothing(
        image_bytes=jpeg_bytes,
        mime_type=mime_type,
        settings=settings,
        page_title=payload.page_title,
        vision_provider=payload.vision_provider,
        gender_override=payload.gender_override,
    )

    search_result = await search_similar_products(
        query=attributes.search_query or f"{attributes.primary_color} {attributes.category}".strip(),
        settings=settings,
        attributes=attributes,
        image_bytes=jpeg_bytes,
        search_provider=payload.search_provider,
        stores=payload.stores,
        min_price=payload.min_price,
        max_price=payload.max_price,
        region=payload.region,
    )

    elapsed_ms = int((time.perf_counter() - start) * 1000)
    return FindOutfitResponse(
        preview_data_url=preview_url,
        image_width=out_w,
        image_height=out_h,
        attributes=attributes,
        search=search_result,
        processing_ms=elapsed_ms,
        stored_on_disk=False,
    )
