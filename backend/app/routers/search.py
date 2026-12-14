from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from backend.app.database import get_db
from backend.app.repositories import search as search_repository
from backend.app.schemas.search import SearchResponse, SearchResult

router = APIRouter(tags=["search"])


@router.get("/search", response_model=SearchResponse)
def search_pages(
    q: Annotated[str, Query(min_length=1, max_length=100)],
    subject_id: Annotated[int | None, Query(gt=0)] = None,
    page: Annotated[int, Query(ge=1, le=2**31 - 1)] = 1,
    offset: Annotated[int | None, Query(ge=0, le=2**63 - 1)] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
    db: Session = Depends(get_db),
) -> SearchResponse:
    query = q.strip()
    if not query:
        raise HTTPException(status_code=422, detail="q must not be blank")
    if "\x00" in query:
        raise HTTPException(status_code=422, detail="q must not contain NUL characters")
    if offset is not None and page != 1:
        raise HTTPException(status_code=422, detail="offset cannot be combined with page > 1")
    start = offset if offset is not None else (page - 1) * limit
    hits, total = search_repository.search_pages(
        db, query, subject_id=subject_id, limit=limit, offset=start, group_documents=offset is not None
    )
    return SearchResponse(
        items=[SearchResult.model_validate(hit) for hit in hits],
        page=page if offset is None else None,
        total=total,
        has_next=start + len(hits) < total,
    )