"""In-memory image decoding, validation, cropping, resizing, and background-suppressed color extraction.

Privacy guarantee: No image bytes are ever written to disk.
"""

import base64
import io
import re
from typing import Optional
from PIL import Image, ImageOps

from ..schemas import ColorSwatch, CropRect

DATA_URL_RE = re.compile(r"^data:(image/(?:png|jpeg|jpg|webp));base64,(.+)$", re.DOTALL | re.IGNORECASE)

FASHION_COLORS: list[tuple[str, tuple[int, int, int]]] = [
    ("Black", (22, 22, 25)),
    ("Charcoal", (58, 60, 66)),
    ("Slate Grey", (112, 118, 126)),
    ("Silver Grey", (176, 180, 186)),
    ("White", (248, 248, 246)),
    ("Ivory", (243, 239, 228)),
    ("Cream", (232, 217, 194)),
    ("Beige", (210, 186, 156)),
    ("Camel", (188, 146, 102)),
    ("Chocolate Brown", (86, 52, 36)),
    ("Rust", (168, 72, 42)),
    ("Terracotta", (189, 100, 74)),
    ("Burgundy", (108, 26, 46)),
    ("Wine", (88, 20, 42)),
    ("Crimson Red", (178, 28, 38)),
    ("Red", (212, 44, 48)),
    ("Coral", (230, 110, 92)),
    ("Blush Pink", (236, 194, 194)),
    ("Dusty Rose", (194, 128, 134)),
    ("Pink", (222, 92, 138)),
    ("Hot Pink", (222, 48, 126)),
    ("Magenta", (178, 36, 116)),
    ("Lavender", (188, 168, 214)),
    ("Purple", (118, 62, 150)),
    ("Navy Blue", (26, 42, 78)),
    ("Royal Blue", (38, 78, 174)),
    ("Cobalt Blue", (30, 96, 204)),
    ("Denim Blue", (78, 112, 152)),
    ("Sky Blue", (142, 192, 226)),
    ("Teal", (28, 114, 124)),
    ("Turquoise", (56, 172, 172)),
    ("Mint Green", (164, 218, 194)),
    ("Sage Green", (144, 164, 138)),
    ("Olive Green", (106, 114, 62)),
    ("Emerald Green", (22, 122, 82)),
    ("Forest Green", (34, 78, 50)),
    ("Mustard Yellow", (198, 150, 38)),
    ("Gold", (204, 170, 78)),
    ("Yellow", (232, 196, 56)),
    ("Peach", (240, 178, 146)),
    ("Orange", (224, 112, 40)),
]


def rgb_to_hex(r: float, g: float, b: float) -> str:
    return f"#{max(0, min(255, round(r))):02x}{max(0, min(255, round(g))):02x}{max(0, min(255, round(b))):02x}"


def rgb_to_fashion_color(r: float, g: float, b: float) -> str:
    best_name = "Black"
    best_dist = float("inf")
    for name, (cr, cg, cb) in FASHION_COLORS:
        dr, dg, db = r - cr, g - cg, b - cb
        r_mean = (r + cr) / 2.0
        dist = (2.0 + r_mean / 256.0) * dr * dr + 4.0 * dg * dg + (2.0 + (255.0 - r_mean) / 256.0) * db * db
        if dist < best_dist:
            best_dist = dist
            best_name = name
    return best_name


def is_close_rgb(a: tuple[float, float, float], b: tuple[float, float, float], threshold: float = 36.0) -> bool:
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 <= threshold * threshold


def decode_and_crop_image(
    data_url: str,
    crop: Optional[CropRect] = None,
    max_bytes: int = 8 * 1024 * 1024,
    max_dim: int = 1024,
) -> tuple[bytes, str, int, int, str]:
    """Decode base64 data URL strictly in memory, apply normalized crop, and return JPEG bytes.

    Returns: `(jpeg_bytes, mime_type, width, height, preview_data_url)`
    """
    match = DATA_URL_RE.match(data_url.strip())
    if not match:
        raise ValueError("Unsupported image format. Send PNG, JPEG, or WebP as a data URL.")

    raw_b64 = match.group(2)
    try:
        raw_bytes = base64.b64decode(raw_b64, validate=False)
    except Exception as exc:
        raise ValueError("Invalid base64 image payload.") from exc

    if len(raw_bytes) > max_bytes:
        raise ValueError(f"Image exceeds max allowed size ({max_bytes // (1024 * 1024)} MB).")

    with Image.open(io.BytesIO(raw_bytes)) as img:
        img = ImageOps.exif_transpose(img).convert("RGB")
        w, h = img.size

        if crop is not None:
            left = max(0, min(w - 1, int(round(crop.x * w))))
            top = max(0, min(h - 1, int(round(crop.y * h))))
            right = max(left + 1, min(w, int(round((crop.x + crop.w) * w))))
            bottom = max(top + 1, min(h, int(round((crop.y + crop.h) * h))))
            img = img.crop((left, top, right, bottom))

        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        out_w, out_h = img.size

        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=90, optimize=True)
        out_bytes = buf.getvalue()

    preview_b64 = base64.b64encode(out_bytes).decode("ascii")
    return out_bytes, "image/jpeg", out_w, out_h, f"data:image/jpeg;base64,{preview_b64}"


def extract_dominant_colors_local(image_bytes: bytes) -> tuple[list[ColorSwatch], str]:
    """Extract foreground garment color swatches with outer-border background suppression."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        small = img.convert("RGB").resize((84, 84), Image.Resampling.BILINEAR)
        pixels = small.load()
        sw, sh = small.size

        # 1) Sample border ring to approximate studio/feed background
        border_bins: dict[tuple[int, int, int], list[float]] = {}
        for y in range(sh):
            for x in range(sw):
                if x >= 6 and x < sw - 6 and y >= 6 and y < sh - 6:
                    continue
                r, g, b = pixels[x, y]
                key = (round(r / 24) * 24, round(g / 24) * 24, round(b / 24) * 24)
                acc = border_bins.setdefault(key, [0.0, 0.0, 0.0, 0.0])
                acc[0] += r
                acc[1] += g
                acc[2] += b
                acc[3] += 1.0

        bg_refs = [
            (acc[0] / acc[3], acc[1] / acc[3], acc[2] / acc[3])
            for acc in sorted(border_bins.values(), key=lambda a: a[3], reverse=True)[:3]
        ]

        # 2) Weighted torso-focused foreground buckets + edge complexity for pattern estimate
        fg_bins: dict[tuple[int, int, int], list[float]] = {}
        edge_energy = 0.0
        edge_count = 0

        for y in range(sh):
            ny = y / sh
            if ny < 0.06 or ny > 0.94:
                continue
            for x in range(sw):
                nx = x / sw
                if nx < 0.08 or nx > 0.92:
                    continue
                r, g, b = pixels[x, y]
                is_torso = 0.22 < nx < 0.78 and 0.26 < ny < 0.86
                weight = 4.0 if is_torso else 1.0
                if any(is_close_rgb((r, g, b), bg, 36.0) for bg in bg_refs):
                    weight *= 0.2

                key = (round(r / 16) * 16, round(g / 16) * 16, round(b / 16) * 16)
                acc = fg_bins.setdefault(key, [0.0, 0.0, 0.0, 0.0])
                acc[0] += r * weight
                acc[1] += g * weight
                acc[2] += b * weight
                acc[3] += weight

                if is_torso and x > 0 and y > 0:
                    lr, lg, lb = pixels[x - 1, y]
                    ur, ug, ub = pixels[x, y - 1]
                    edge_energy += (abs(r - lr) + abs(g - lg) + abs(b - lb) + abs(r - ur) + abs(g - ug) + abs(b - ub)) / 6.0
                    edge_count += 1

    merged: dict[str, list[float]] = {}
    for acc in fg_bins.values():
        w_sum = acc[3]
        avg_r, avg_g, avg_b = acc[0] / w_sum, acc[1] / w_sum, acc[2] / w_sum
        name = rgb_to_fashion_color(avg_r, avg_g, avg_b)
        m = merged.setdefault(name, [0.0, 0.0, 0.0, 0.0])
        m[0] += avg_r * w_sum
        m[1] += avg_g * w_sum
        m[2] += avg_b * w_sum
        m[3] += w_sum

    ranked = sorted(merged.items(), key=lambda item: item[1][3], reverse=True)[:4]
    total_w = sum(item[1][3] for item in ranked) or 1.0
    swatches = [
        ColorSwatch(
            name=name,
            hex=rgb_to_hex(m[0] / m[3], m[1] / m[3], m[2] / m[3]),
            percent=round((m[3] / total_w) * 100),
        )
        for name, m in ranked
    ]

    if not swatches:
        swatches = [ColorSwatch(name="Black", hex="#1b1b1d", percent=100)]

    # Prefer non-studio color if bright neutral barely edges out real garment color
    if (
        swatches[0].name in {"White", "Ivory", "Silver Grey"}
        and len(swatches) > 1
        and (swatches[1].percent or 0) >= 18
    ):
        swatches = [swatches[1], swatches[0], *swatches[2:]]

    avg_edge = edge_energy / max(1, edge_count)
    pattern_hint = "Printed" if avg_edge > 22 else ("Textured" if avg_edge > 13 else "Solid")
    return swatches, pattern_hint
