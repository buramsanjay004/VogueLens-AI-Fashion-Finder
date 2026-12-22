"""Optional PostgreSQL persistence layer (metadata only — NEVER stores images)."""

from datetime import datetime, timezone
from typing import Generator, Optional
from sqlalchemy import DateTime, Integer, String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from ..config import Settings


class Base(DeclarativeBase):
    pass


class SearchHistoryRecord(Base):
    __tablename__ = "search_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    query: Mapped[str] = mapped_column(String(240), nullable=False)
    gender: Mapped[str] = mapped_column(String(24), default="auto")
    category: Mapped[str] = mapped_column(String(80), default="Outfit")
    primary_color: Mapped[str] = mapped_column(String(60), default="Unknown")
    source_site: Mapped[str] = mapped_column(String(120), default="")
    top_product_url: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )


_engine = None
_SessionLocal = None


def init_db(settings: Settings) -> bool:
    """Initialize SQLAlchemy engine only when DATABASE_URL is explicitly configured."""
    global _engine, _SessionLocal
    if not settings.has_database:
        return False
    _engine = create_engine(settings.database_url, pool_pre_ping=True)
    _SessionLocal = sessionmaker(bind=_engine, autocommit=False, autoflush=False)
    Base.metadata.create_all(bind=_engine)
    return True


def get_db_session() -> Generator[Optional[Session], None, None]:
    if _SessionLocal is None:
        yield None
        return
    session = _SessionLocal()
    try:
        yield session
    finally:
        session.close()
