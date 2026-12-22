"""Optional metadata-only search history router (requires PostgreSQL DATABASE_URL)."""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from ..db.database import SearchHistoryRecord, get_db_session
from ..schemas import HistoryEntryCreate, HistoryEntryOut

router = APIRouter(prefix="/api/v1/history", tags=["Optional History"])


@router.get("", response_model=list[HistoryEntryOut])
def list_history(db: Optional[Session] = Depends(get_db_session)) -> list[HistoryEntryOut]:
    if db is None:
        return []
    rows = db.scalars(select(SearchHistoryRecord).order_by(desc(SearchHistoryRecord.created_at)).limit(30)).all()
    return [
        HistoryEntryOut(
            id=r.id,
            title=r.title,
            query=r.query,
            gender=r.gender,
            category=r.category,
            primary_color=r.primary_color,
            source_site=r.source_site,
            top_product_url=r.top_product_url,
            created_at=r.created_at.isoformat(),
        )
        for r in rows
    ]


@router.post("", response_model=HistoryEntryOut, status_code=201)
def create_history(
    entry: HistoryEntryCreate,
    db: Optional[Session] = Depends(get_db_session),
) -> HistoryEntryOut:
    if db is None:
        raise HTTPException(
            status_code=503,
            detail="PostgreSQL DATABASE_URL is not configured. History persistence is optional and disabled by default.",
        )
    row = SearchHistoryRecord(
        title=entry.title,
        query=entry.query,
        gender=entry.gender,
        category=entry.category,
        primary_color=entry.primary_color,
        source_site=entry.source_site,
        top_product_url=entry.top_product_url,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return HistoryEntryOut(
        id=row.id,
        title=row.title,
        query=row.query,
        gender=row.gender,
        category=row.category,
        primary_color=row.primary_color,
        source_site=row.source_site,
        top_product_url=row.top_product_url,
        created_at=row.created_at.isoformat(),
    )
