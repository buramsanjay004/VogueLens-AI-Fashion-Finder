"""Transparent similarity scoring for ranking e-commerce fashion matches."""

import re
from typing import Optional
from ..schemas import GarmentAttributes, ProductResult

PREFERRED_STORES = {"amazon", "myntra", "flipkart", "ajio", "meesho"}


def _tokenize(text: str) -> set[str]:
    return {tok for tok in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(tok) >= 2}


def compute_similarity_score(product: ProductResult, attributes: Optional[GarmentAttributes]) -> float:
    """Estimate a normalized [0.15, 0.99] attribute-match score when a provider does not supply one.

    Clearly tagged with `similarity_basis='attribute_overlap'` so users know whether the score
    came from visual-lens ranking or attribute/title overlap.
    """
    if not attributes:
        return 0.5

    title_tokens = _tokenize(product.title)
    score = 0.25

    # Category match carries the strongest signal
    cat_tokens = _tokenize(attributes.category)
    if cat_tokens:
        overlap = len(cat_tokens & title_tokens) / len(cat_tokens)
        score += 0.30 * overlap

    # Color match
    color_tokens = _tokenize(attributes.primary_color)
    if color_tokens and (color_tokens & title_tokens):
        score += 0.20

    # Gender match
    if attributes.gender in {"men", "women", "kids", "unisex"}:
        gender_map = {
            "men": {"men", "mens", "man", "male"},
            "women": {"women", "womens", "woman", "female", "ladies"},
            "kids": {"kids", "boys", "girls", "children"},
            "unisex": {"unisex"},
        }
        if title_tokens & gender_map[attributes.gender]:
            score += 0.12

    # Fine-grained attributes (pattern, fabric, neck, sleeve, fit, style)
    detail_fields = [
        attributes.pattern,
        attributes.fabric,
        attributes.neck_design,
        attributes.sleeve_type,
        attributes.fit,
        attributes.style,
    ]
    detail_hits = 0
    detail_total = 0
    for val in detail_fields:
        if not val or val.lower() in {"unknown", "none", "n/a", "regular"}:
            continue
        detail_total += 1
        if _tokenize(val) & title_tokens:
            detail_hits += 1
    if detail_total > 0:
        score += 0.10 * (detail_hits / detail_total)

    if product.store_id in PREFERRED_STORES:
        score += 0.02

    return round(max(0.15, min(0.99, score)), 2)


def rank_products(products: list[ProductResult], attributes: Optional[GarmentAttributes]) -> list[ProductResult]:
    """Attach similarity scores where missing and sort best matches first."""
    scored: list[ProductResult] = []
    for p in products:
        if p.similarity_score is None:
            p.similarity_score = compute_similarity_score(p, attributes)
            p.similarity_basis = "attribute_overlap"
        scored.append(p)

    return sorted(
        scored,
        key=lambda item: (
            1 if item.store_id in PREFERRED_STORES else 0,
            item.similarity_score or 0.0,
            1 if item.thumbnail else 0,
        ),
        reverse=True,
    )
