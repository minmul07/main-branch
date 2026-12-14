from typing import Literal

from pydantic import BaseModel, ConfigDict


class SearchResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    document_id: int
    source: Literal["pdf", "ocr", "note"]
    page_id: int | None
    note_id: int | None
    page_number: int
    filename: str
    subject_id: int
    subject_name: str
    week_number: int
    snippet: str


class SearchResponse(BaseModel):
    items: list[SearchResult]
    page: int | None
    total: int
    has_next: bool