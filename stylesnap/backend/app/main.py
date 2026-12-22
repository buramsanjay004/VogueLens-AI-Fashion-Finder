"""StyleSnap FastAPI application entrypoint."""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .db.database import init_db
from .routers import fashion, history
from .schemas import HealthResponse
from .services.search_service import STORE_META


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    init_db(settings)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="StyleSnap — AI Visual Fashion Finder API",
        version="1.0.0",
        description=(
            "In-memory visual fashion analysis and multi-marketplace product search API "
            "for Amazon, Myntra, Flipkart, Ajio, and Meesho. Screenshots are never persisted."
        ),
        lifespan=lifespan,
    )

    # Allow Chrome extension origins and localhost development safely
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o for o in settings.cors_origin_list if "*" not in o],
        allow_origin_regex=r"^chrome-extension://[a-z]{32}$",
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    app.include_router(fashion.router)
    app.include_router(history.router)

    @app.get("/api/v1/health", response_model=HealthResponse, tags=["System"])
    def health() -> HealthResponse:
        return HealthResponse(
            vision_providers={
                "gemini": settings.has_gemini,
                "cloud_vision": settings.has_cloud_vision,
                "local": True,
            },
            search_providers={
                "serpapi_shopping": settings.has_serpapi,
                "serpapi_lens": settings.has_serpapi and settings.has_imgbb,
                "gemini_grounded": settings.has_gemini,
                "smart_links": True,
            },
            database_enabled=settings.has_database,
            stores_supported=list(STORE_META.keys()),
        )

    return app


app = create_app()
